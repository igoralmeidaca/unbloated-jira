package crypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"strings"
)

type Keys struct {
	aead    cipher.AEAD
	signing []byte
}

func New(secret []byte) (*Keys, error) {
	if len(secret) < 32 {
		return nil, errors.New("application secret must contain at least 32 bytes")
	}
	derive := func(label string) []byte {
		mac := hmac.New(sha256.New, secret)
		mac.Write([]byte(label))
		return mac.Sum(nil)
	}
	block, err := aes.NewCipher(derive("jira credentials"))
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return &Keys{aead: aead, signing: derive("local sessions")}, nil
}

func (k *Keys) Encrypt(data []byte, owner string) ([]byte, error) {
	nonce := make([]byte, k.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return k.aead.Seal(nonce, nonce, data, []byte(owner)), nil
}

func (k *Keys) Decrypt(sealed []byte, owner string) ([]byte, error) {
	n := k.aead.NonceSize()
	if len(sealed) < n {
		return nil, errors.New("invalid encrypted value")
	}
	return k.aead.Open(nil, sealed[:n], sealed[n:], []byte(owner))
}

func (k *Keys) Sign(value string) string {
	mac := hmac.New(sha256.New, k.signing)
	mac.Write([]byte(value))
	return value + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func (k *Keys) Verify(token string) (string, bool) {
	value, _, ok := strings.Cut(token, ".")
	return value, ok && hmac.Equal([]byte(token), []byte(k.Sign(value)))
}
