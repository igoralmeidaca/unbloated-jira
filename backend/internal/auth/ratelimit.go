package auth

import (
	"strings"
	"sync"
	"time"
)

const (
	defaultLoginMaxAttempts = 5
	defaultLoginLockout     = 5 * time.Minute
	maxLimiterEntries       = 10000
)

type loginEntry struct {
	attempts    int
	lastAttempt time.Time
	lockedUntil time.Time
}

type LoginLimiter struct {
	mu          sync.Mutex
	maxAttempts int
	lockout     time.Duration
	now         func() time.Time
	entries     map[string]*loginEntry
}

func NewLoginLimiter(maxAttempts int, lockout time.Duration) *LoginLimiter {
	if maxAttempts <= 0 {
		maxAttempts = defaultLoginMaxAttempts
	}
	if lockout <= 0 {
		lockout = defaultLoginLockout
	}
	return &LoginLimiter{
		maxAttempts: maxAttempts,
		lockout:     lockout,
		now:         time.Now,
		entries:     make(map[string]*loginEntry),
	}
}

func normalizeKey(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}

func (l *LoginLimiter) Allow(email string) (bool, time.Duration) {
	key := normalizeKey(email)
	if key == "" {
		return true, 0
	}
	l.mu.Lock()
	defer l.mu.Unlock()

	entry, ok := l.entries[key]
	if !ok {
		return true, 0
	}
	now := l.now()
	if !entry.lockedUntil.IsZero() {
		if now.Before(entry.lockedUntil) {
			return false, entry.lockedUntil.Sub(now)
		}
		delete(l.entries, key)
	}
	return true, 0
}

func (l *LoginLimiter) RecordFailure(email string) (bool, time.Duration) {
	key := normalizeKey(email)
	if key == "" {
		return false, 0
	}
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	entry, ok := l.entries[key]
	if ok && !entry.lockedUntil.IsZero() {
		if now.Before(entry.lockedUntil) {
			return true, entry.lockedUntil.Sub(now)
		}
		delete(l.entries, key)
		ok = false
	} else if ok && now.Sub(entry.lastAttempt) >= l.lockout {
		delete(l.entries, key)
		ok = false
	}
	if !ok {
		if len(l.entries) >= maxLimiterEntries {
			l.evictLocked(now)
		}
		entry = &loginEntry{}
		l.entries[key] = entry
	}
	entry.attempts++
	entry.lastAttempt = now
	if entry.attempts >= l.maxAttempts {
		entry.lockedUntil = now.Add(l.lockout)
		return true, l.lockout
	}
	return false, 0
}

func (l *LoginLimiter) Reset(email string) {
	key := normalizeKey(email)
	if key == "" {
		return
	}
	l.mu.Lock()
	delete(l.entries, key)
	l.mu.Unlock()
}

func (l *LoginLimiter) evictLocked(now time.Time) {
	for k, e := range l.entries {
		if (!e.lockedUntil.IsZero() && !now.Before(e.lockedUntil)) ||
			(e.lockedUntil.IsZero() && now.Sub(e.lastAttempt) >= l.lockout) {
			delete(l.entries, k)
		}
	}
	if len(l.entries) < maxLimiterEntries {
		return
	}
	var oldestKey string
	var oldestTime time.Time
	for k, e := range l.entries {
		if oldestKey == "" || e.lastAttempt.Before(oldestTime) {
			oldestKey = k
			oldestTime = e.lastAttempt
		}
	}
	if oldestKey != "" {
		delete(l.entries, oldestKey)
	}
}
