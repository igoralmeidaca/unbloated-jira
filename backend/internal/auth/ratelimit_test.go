package auth

import (
	"fmt"
	"testing"
	"time"
)

func TestLoginLimiterLockoutExpiryAndReset(t *testing.T) {
	now := time.Date(2026, 4, 1, 12, 0, 0, 0, time.UTC)
	limiter := NewLoginLimiter(5, 5*time.Minute)
	limiter.now = func() time.Time { return now }

	for i := range 4 {
		if ok, _ := limiter.Allow("User@Example.com"); !ok {
			t.Fatalf("attempt %d unexpectedly blocked", i+1)
		}
		if locked, _ := limiter.RecordFailure(" user@example.com "); locked {
			t.Fatalf("attempt %d unexpectedly locked", i+1)
		}
	}

	// 5th failure locks immediately for 5 minutes.
	locked, retryAfter := limiter.RecordFailure("USER@EXAMPLE.COM")
	if !locked || retryAfter != 5*time.Minute {
		t.Fatalf("5th failure: got locked=%v retryAfter=%v", locked, retryAfter)
	}

	// 90 seconds later, still blocked with 3m30s remaining.
	now = now.Add(90 * time.Second)
	ok, remaining := limiter.Allow("user@example.com")
	if ok || remaining != 210*time.Second {
		t.Fatalf("during lockout: got ok=%v remaining=%v", ok, remaining)
	}

	// Another user is unaffected.
	if ok, _ := limiter.Allow("other@example.com"); !ok {
		t.Fatal("other user should not be locked")
	}

	// After lockout expires, user gets a fresh attempt count.
	now = now.Add(210 * time.Second)
	if ok, remaining := limiter.Allow("user@example.com"); !ok || remaining != 0 {
		t.Fatalf("after lockout: got ok=%v remaining=%v", ok, remaining)
	}
	if locked, _ := limiter.RecordFailure("user@example.com"); locked {
		t.Fatal("first failure after expiry should not immediately lock")
	}

	// Reset clears prior attempts.
	limiter.Reset("user@example.com")
	for range 4 {
		if locked, _ := limiter.RecordFailure("user@example.com"); locked {
			t.Fatal("reset did not clear prior attempts")
		}
	}

	// Stale pre-lockout attempts expire after lockout window elapses.
	now = now.Add(5 * time.Minute)
	if locked, _ := limiter.RecordFailure("user@example.com"); locked {
		t.Fatal("stale pre-lockout attempts should have expired before locking")
	}
}

func TestLoginLimiterDefaultsAndCap(t *testing.T) {
	limiter := NewLoginLimiter(0, 0)
	if limiter.maxAttempts != 5 || limiter.lockout != 5*time.Minute {
		t.Fatalf("defaults: maxAttempts=%d lockout=%v", limiter.maxAttempts, limiter.lockout)
	}

	now := time.Date(2026, 4, 1, 12, 0, 0, 0, time.UTC)
	limiter.now = func() time.Time { return now }
	for i := range maxLimiterEntries + 25 {
		now = now.Add(time.Millisecond)
		limiter.RecordFailure(fmt.Sprintf("user-%d@example.test", i))
	}
	if len(limiter.entries) > maxLimiterEntries {
		t.Fatalf("entries grew past cap: %d > %d", len(limiter.entries), maxLimiterEntries)
	}
}
