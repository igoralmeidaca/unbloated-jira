package handlers

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

const maxAttachmentRequest = 25 << 20

func (s server) uploadAttachments(c *gin.Context) {
	key := keyParam(c)
	if key == "" {
		return
	}
	req := c.Request
	req.Body = http.MaxBytesReader(c.Writer, req.Body, maxAttachmentRequest)
	err := req.ParseMultipartForm(4 << 20)
	if req.MultipartForm != nil {
		defer req.MultipartForm.RemoveAll()
	}
	if err != nil {
		var limit *http.MaxBytesError
		if errors.As(err, &limit) {
			problem(c, http.StatusRequestEntityTooLarge, "Attachments must fit in a 25 MB upload")
		} else {
			problem(c, http.StatusBadRequest, "Send attachments as multipart file fields")
		}
		return
	}
	files := req.MultipartForm.File["file"]
	if len(files) == 0 {
		problem(c, http.StatusBadRequest, "Choose a file to attach")
		return
	}
	ctx, cancel := context.WithTimeout(req.Context(), 5*time.Minute)
	defer cancel()
	uploads, err := cloud(c).UploadAttachments(ctx, key, files)
	if err != nil {
		failure(c, err)
		return
	}
	if len(uploads) == 1 {
		c.JSON(http.StatusCreated, uploads[0])
		return
	}
	c.JSON(http.StatusCreated, uploads)
}
