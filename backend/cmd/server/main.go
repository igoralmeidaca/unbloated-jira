package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"unbloated-jira/internal/config"
	"unbloated-jira/internal/crypto"
	"unbloated-jira/internal/handlers"
	"unbloated-jira/internal/store"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	keys, err := crypto.New(cfg.Secret)
	if err != nil {
		return err
	}
	db, err := store.Open(filepath.Join(cfg.DataDir, "unbloated-jira.db"))
	if err != nil {
		return err
	}
	defer db.Close()
	srv := &http.Server{Addr: ":" + cfg.Port, Handler: handlers.Router(db, keys, cfg), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second, WriteTimeout: 6 * time.Minute}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	done := make(chan error, 1)
	go func() { done <- srv.ListenAndServe() }()
	log.Printf("API listening on %s", srv.Addr)
	select {
	case err := <-done:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
		return nil
	case <-ctx.Done():
		stop()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		defer srv.Close()
		return srv.Shutdown(shutdown)
	}
}
