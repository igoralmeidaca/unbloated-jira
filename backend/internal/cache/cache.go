package cache

import (
	"encoding/json"
	"sync"
	"time"
)

type entry struct {
	value json.RawMessage
	until time.Time
}
type scope struct {
	entries map[string]entry
}
type Cache struct {
	mu    sync.Mutex
	users map[string]*scope
	ttl   time.Duration
}

func New(ttl time.Duration) *Cache { return &Cache{users: make(map[string]*scope), ttl: ttl} }

func (c *Cache) Get(user, key string, load func() (json.RawMessage, error)) (json.RawMessage, error) {
	value, _, err := c.GetWithStatus(user, key, load)
	return value, err
}

func (c *Cache) GetWithStatus(user, key string, load func() (json.RawMessage, error)) (json.RawMessage, bool, error) {
	c.mu.Lock()
	now := time.Now()
	for id, group := range c.users {
		for k, v := range group.entries {
			if !now.Before(v.until) {
				delete(group.entries, k)
			}
		}
		if len(group.entries) == 0 && id != user {
			delete(c.users, id)
		}
	}
	group := c.users[user]
	if group == nil {
		group = &scope{entries: make(map[string]entry)}
		c.users[user] = group
	}
	if v, ok := group.entries[key]; ok {
		c.mu.Unlock()
		return v.value, true, nil
	}
	c.mu.Unlock()
	value, err := load()
	if err == nil {
		c.mu.Lock()
		if c.users[user] == group {
			group.entries[key] = entry{value, time.Now().Add(c.ttl)}
		}
		c.mu.Unlock()
	}
	return value, false, err
}

func (c *Cache) Clear(user string) { c.mu.Lock(); defer c.mu.Unlock(); delete(c.users, user) }
