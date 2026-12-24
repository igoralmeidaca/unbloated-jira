package jira

import (
	"context"
	"errors"
	"io"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"strings"
	"time"
)

const maxAvatarBytes = 512 << 10

var avatarHostname = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$`)

type Avatar struct {
	Data        []byte
	ContentType string
}

func (c *Client) AvatarURL(raw string) (*url.URL, error) {
	return validateAvatarURL(raw, c.Credentials.SiteURL)
}

func validateAvatarURL(raw, site string) (*url.URL, error) {
	invalid := &APIError{Status: http.StatusBadRequest, Message: "Invalid Jira avatar URL"}
	if len(raw) > 4096 || strings.Contains(raw, "#") {
		return nil, invalid
	}
	target, err := url.Parse(raw)
	if err != nil || target.Scheme != "https" || target.User != nil || target.Opaque != "" {
		return nil, invalid
	}
	host := strings.ToLower(target.Hostname())
	if !avatarHostname.MatchString(host) || (target.Port() != "" && target.Port() != "443") || strings.HasSuffix(target.Host, ":") {
		return nil, invalid
	}
	origin, err := url.Parse(site)
	if err == nil && strings.EqualFold(host, origin.Hostname()) {
		return target, nil
	}
	for _, suffix := range []string{".atlassian.net", ".atl-paas.net", ".atlassian.com", ".gravatar.com", ".wp.com"} {
		if strings.HasSuffix(host, suffix) {
			return target, nil
		}
	}
	return nil, invalid
}

// Restrict avatar connections to public addresses and dial the address we validated.
var nonPublicIPv4 = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("100.64.0.0/10"),
	netip.MustParsePrefix("192.0.0.0/24"), netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("192.88.99.0/24"), netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("198.51.100.0/24"), netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("240.0.0.0/4"),
}
var globalIPv6 = netip.MustParsePrefix("2000::/3")
var nonPublicIPv6 = []netip.Prefix{
	netip.MustParsePrefix("2001::/23"), netip.MustParsePrefix("2001:db8::/32"),
	netip.MustParsePrefix("2002::/16"), netip.MustParsePrefix("3fff::/20"),
}

func publicAvatarIP(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.Zone() != "" {
		return false
	}
	prohibited := nonPublicIPv4
	if ip.Is6() {
		if !globalIPv6.Contains(ip) {
			return false
		}
		prohibited = nonPublicIPv6
	}
	for _, prefix := range prohibited {
		if prefix.Contains(ip) {
			return false
		}
	}
	return true
}

var avatarTransport = &http.Transport{
	DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
		host, port, err := net.SplitHostPort(addr)
		if err != nil {
			return nil, err
		}
		addresses, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
		if err != nil {
			return nil, err
		}
		for _, ip := range addresses {
			if !publicAvatarIP(ip) {
				return nil, errors.New("avatar resolves to a non-public address")
			}
		}
		dialer := net.Dialer{Timeout: 4 * time.Second}
		last := errors.New("avatar address unavailable")
		for _, ip := range addresses {
			conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
			if err == nil {
				return conn, nil
			}
			last = err
		}
		return nil, last
	},
	TLSHandshakeTimeout: 4 * time.Second,
	MaxIdleConns:        32,
	IdleConnTimeout:     60 * time.Second,
}

func (c *Client) Avatar(ctx context.Context, target *url.URL) (Avatar, error) {
	return c.fetchAvatar(ctx, target, avatarTransport)
}

func (c *Client) fetchAvatar(ctx context.Context, target *url.URL, transport http.RoundTripper) (Avatar, error) {
	validated, err := c.AvatarURL(target.String())
	if err != nil {
		return Avatar{}, err
	}
	site, _ := url.Parse(c.Credentials.SiteURL)
	authorize := func(req *http.Request) {
		req.Header.Del("Authorization")
		if site != nil && strings.EqualFold(req.URL.Hostname(), site.Hostname()) {
			req.SetBasicAuth(c.Credentials.Email, c.Credentials.Token)
		}
	}
	client := http.Client{
		Transport: transport, Timeout: 8 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 5 {
				return http.ErrUseLastResponse
			}
			if _, err := c.AvatarURL(req.URL.String()); err != nil {
				return err
			}
			req.Header.Del("Referer")
			authorize(req)
			return nil
		},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, validated.String(), nil)
	if err != nil {
		return Avatar{}, err
	}
	req.Header.Set("Accept", "image/avif,image/webp,image/png,image/jpeg,image/gif,image/bmp")
	authorize(req)
	res, err := client.Do(req)
	if err != nil {
		return Avatar{}, &APIError{Status: http.StatusBadGateway, Message: "Couldn’t load the Jira avatar"}
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return Avatar{}, &APIError{Status: http.StatusBadGateway, Message: "Couldn’t load the Jira avatar"}
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, maxAvatarBytes+1))
	mimeType, _, _ := mime.ParseMediaType(res.Header.Get("Content-Type"))
	if err != nil || len(data) > maxAvatarBytes || !validAvatarImage(mimeType, data) {
		return Avatar{}, &APIError{Status: http.StatusBadGateway, Message: "Invalid Jira avatar image"}
	}
	return Avatar{Data: data, ContentType: mimeType}, nil
}

func validAvatarImage(kind string, data []byte) bool {
	switch kind {
	case "image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp":
		return http.DetectContentType(data) == kind
	case "image/avif":
		return len(data) >= 16 && string(data[4:8]) == "ftyp" && (string(data[8:12]) == "avif" || string(data[8:12]) == "avis")
	}
	return false
}
