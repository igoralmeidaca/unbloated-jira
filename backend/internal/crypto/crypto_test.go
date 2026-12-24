package crypto

import (
	"bytes"
	"testing"
)

func TestCredentialsAndSessionIntegrity(t *testing.T) {
	keys, err := New(bytes.Repeat([]byte{7}, 32))
	if err != nil {
		t.Fatal(err)
	}
	plain := []byte("jira login data")
	sealed, err := keys.Encrypt(plain, "user-1")
	if err != nil {
		t.Fatal(err)
	}
	other, err := keys.Encrypt(plain, "user-1")
	if err != nil || bytes.Equal(sealed, other) {
		t.Fatalf("expected a fresh nonce, err=%v", err)
	}
	decoded, err := keys.Decrypt(sealed, "user-1")
	if err != nil || !bytes.Equal(decoded, plain) {
		t.Fatalf("round trip: %q, %v", decoded, err)
	}
	if _, err = keys.Decrypt(sealed, "user-2"); err == nil {
		t.Fatal("wrong owner accepted")
	}
	sealed[len(sealed)-1] ^= 1
	if _, err = keys.Decrypt(sealed, "user-1"); err == nil {
		t.Fatal("modified ciphertext accepted")
	}
	if _, err = keys.Decrypt(nil, "user-1"); err == nil {
		t.Fatal("short ciphertext accepted")
	}
	signed := keys.Sign("session-id")
	if id, ok := keys.Verify(signed); !ok || id != "session-id" {
		t.Fatal("valid session rejected")
	}
	if _, ok := keys.Verify("x" + signed); ok {
		t.Fatal("modified session accepted")
	}
}
