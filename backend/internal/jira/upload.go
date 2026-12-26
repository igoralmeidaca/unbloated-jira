package jira

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"strings"
	"sync"
)

type UploadedAttachment struct {
	ID       string `json:"id"`
	Filename string `json:"filename"`
	MIMEType string `json:"mimeType"`
	Size     int64  `json:"size"`
	MediaID  string `json:"mediaId"`
}

func (c *Client) UploadAttachments(ctx context.Context, key string, files []*multipart.FileHeader) ([]UploadedAttachment, error) {
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	for _, file := range files {
		if err := writeAttachmentPart(writer, file); err != nil {
			return nil, err
		}
	}
	if err := writer.Close(); err != nil {
		return nil, err
	}

	req, err := c.request(ctx, http.MethodPost, IssuePath(key)+"/attachments", nil)
	if err != nil {
		return nil, err
	}
	req.Body = io.NopCloser(&body)
	req.ContentLength = int64(body.Len())
	req.Header.Set("Content-Type", writer.FormDataContentType())
	req.Header.Set("X-Atlassian-Token", "no-check")
	client := *c.HTTP
	client.Timeout = 0
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, jiraError(res)
	}
	var uploads []UploadedAttachment
	if err := json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(&uploads); err != nil {
		return nil, err
	}
	if len(uploads) != len(files) {
		return nil, fmt.Errorf("Jira returned %d attachments for %d files", len(uploads), len(files))
	}
	var lookups sync.WaitGroup
	slots := make(chan struct{}, 6)
	for i := range uploads {
		if !numericID.MatchString(uploads[i].ID) {
			continue
		}
		slots <- struct{}{}
		lookups.Go(func() {
			defer func() { <-slots }()
			uploads[i].MediaID = c.mediaFileID(ctx, uploads[i].ID)
		})
	}
	lookups.Wait()
	return uploads, nil
}

func writeAttachmentPart(writer *multipart.Writer, file *multipart.FileHeader) error {
	source, err := file.Open()
	if err != nil {
		return err
	}
	defer source.Close()
	filename := strings.NewReplacer("\r", "_", "\n", "_").Replace(file.Filename)
	disposition := multipart.FileContentDisposition("file", filename)
	contentType, params, err := mime.ParseMediaType(file.Header.Get("Content-Type"))
	if err != nil {
		contentType = "application/octet-stream"
	} else {
		contentType = mime.FormatMediaType(contentType, params)
	}
	part, err := writer.CreatePart(textproto.MIMEHeader{
		"Content-Disposition": {disposition},
		"Content-Type":        {contentType},
	})
	if err != nil {
		return err
	}
	_, err = io.Copy(part, source)
	return err
}
