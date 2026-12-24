package handlers

import (
	"container/list"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"
	"unbloated-jira/internal/jira"
)

const avatarTTL = 24 * time.Hour
const avatarEntries = 500
const avatarCacheBytes = 32 << 20

type avatarEntry struct {
	key     string
	image   jira.Avatar
	expires time.Time
}
type avatarCache struct {
	mu       sync.Mutex
	items    map[string]*list.Element
	recency  list.List
	bytes    int
	requests singleflight.Group
}

func newAvatarCache() *avatarCache {
	return &avatarCache{items: make(map[string]*list.Element)}
}

func (c *avatarCache) get(key string, fetch func() (jira.Avatar, error)) (jira.Avatar, error) {
	if image, ok := c.lookup(key); ok {
		return image, nil
	}
	result, err, _ := c.requests.Do(key, func() (any, error) {
		if image, ok := c.lookup(key); ok {
			return image, nil
		}
		image, err := fetch()
		if err != nil {
			return nil, err
		}
		c.mu.Lock()
		defer c.mu.Unlock()
		c.items[key] = c.recency.PushFront(avatarEntry{key: key, image: image, expires: time.Now().Add(avatarTTL)})
		c.bytes += len(image.Data)
		for len(c.items) > avatarEntries || c.bytes > avatarCacheBytes {
			c.remove(c.recency.Back())
		}
		return image, nil
	})
	if err != nil {
		return jira.Avatar{}, err
	}
	return result.(jira.Avatar), nil
}

func (c *avatarCache) lookup(key string) (jira.Avatar, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	element := c.items[key]
	if element == nil {
		return jira.Avatar{}, false
	}
	entry := element.Value.(avatarEntry)
	if !time.Now().Before(entry.expires) {
		c.remove(element)
		return jira.Avatar{}, false
	}
	c.recency.MoveToFront(element)
	return entry.image, true
}

func (c *avatarCache) remove(element *list.Element) {
	entry := element.Value.(avatarEntry)
	delete(c.items, entry.key)
	c.bytes -= len(entry.image.Data)
	c.recency.Remove(element)
}
