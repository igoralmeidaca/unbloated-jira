package config

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Port, DataDir    string
	Secret           []byte
	Origins          []string
	SecureCookie     bool
	LoginMaxAttempts int
	LoginLockout     time.Duration
}

func Load() (Config, error) {
	c := Config{
		Port:             os.Getenv("PORT"),
		DataDir:          os.Getenv("DATA_DIR"),
		Origins:          strings.FieldsFunc(os.Getenv("CORS_ORIGINS"), func(r rune) bool { return r == ',' || r == ' ' }),
		SecureCookie:     os.Getenv("COOKIE_SECURE") == "true",
		LoginMaxAttempts: 5,
		LoginLockout:     5 * time.Minute,
	}
	if raw := strings.TrimSpace(os.Getenv("LOGIN_MAX_ATTEMPTS")); raw != "" {
		v, err := strconv.Atoi(raw)
		if err != nil || v <= 0 {
			return c, errors.New("LOGIN_MAX_ATTEMPTS must be a positive integer")
		}
		c.LoginMaxAttempts = v
	}
	if raw := strings.TrimSpace(os.Getenv("LOGIN_LOCKOUT_MINUTES")); raw != "" {
		v, err := strconv.Atoi(raw)
		if err != nil || v <= 0 {
			return c, errors.New("LOGIN_LOCKOUT_MINUTES must be a positive integer")
		}
		c.LoginLockout = time.Duration(v) * time.Minute
	}
	if c.Port == "" {
		c.Port = "8080"
	}
	if c.DataDir == "" {
		c.DataDir = "data"
		if _, err := os.Stat("go.mod"); err == nil {
			c.DataDir = "../data"
		}
	}
	if err := os.MkdirAll(c.DataDir, 0700); err != nil {
		return c, err
	}
	encoded := os.Getenv("APP_SECRET")
	if encoded == "" {
		path := filepath.Join(c.DataDir, ".secret")
		saved, err := os.ReadFile(path)
		if errors.Is(err, os.ErrNotExist) {
			key := make([]byte, 32)
			if _, err = rand.Read(key); err != nil {
				return c, err
			}
			file, err := os.CreateTemp(c.DataDir, ".secret-*")
			if err != nil {
				return c, err
			}
			defer os.Remove(file.Name())
			_, writeErr := file.WriteString(hex.EncodeToString(key))
			closeErr := file.Close()
			if err = errors.Join(writeErr, closeErr); err != nil {
				return c, err
			}
			if err = os.Link(file.Name(), path); err != nil && !errors.Is(err, os.ErrExist) {
				return c, err
			}
			saved, err = os.ReadFile(path)
		}
		if err != nil {
			return c, err
		}
		encoded = strings.TrimSpace(string(saved))
	}
	key, err := hex.DecodeString(encoded)
	if err != nil || len(key) < 32 {
		return c, errors.New("APP_SECRET must be a hex key of at least 32 bytes")
	}
	c.Secret = key
	return c, nil
}
