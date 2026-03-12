package api

import (
	"container/list"
	"context"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/check-cx/check-cx/backend/internal/config"
)

type ttlCacheEntry struct {
	key       string
	value     []byte
	sizeBytes int
	expiresAt time.Time
	element   *list.Element
}

type ttlByteCache struct {
	mu         sync.Mutex
	maxEntries int
	maxBytes   int
	curBytes   int
	entries    map[string]*ttlCacheEntry
	lru        *list.List
}

func newTTLByteCache(maxEntries int, maxBytes int) *ttlByteCache {
	if maxEntries < 0 {
		maxEntries = 0
	}
	if maxBytes < 0 {
		maxBytes = 0
	}
	return &ttlByteCache{
		maxEntries: maxEntries,
		maxBytes:   maxBytes,
		entries:    make(map[string]*ttlCacheEntry),
		lru:        list.New(),
	}
}

func (c *ttlByteCache) purgeExpiredLocked(now time.Time) {
	for element := c.lru.Back(); element != nil; {
		prev := element.Prev()
		entry, ok := element.Value.(*ttlCacheEntry)
		if ok && now.After(entry.expiresAt) {
			delete(c.entries, entry.key)
			c.lru.Remove(element)
			c.curBytes -= entry.sizeBytes
		}
		element = prev
	}
	if c.curBytes < 0 {
		c.curBytes = 0
	}
}

func (c *ttlByteCache) evictLocked() {
	if c.maxEntries <= 0 && c.maxBytes <= 0 {
		return
	}

	for {
		overEntries := c.maxEntries > 0 && len(c.entries) > c.maxEntries
		overBytes := c.maxBytes > 0 && c.curBytes > c.maxBytes
		if !overEntries && !overBytes {
			return
		}

		oldest := c.lru.Back()
		if oldest == nil {
			return
		}

		entry, _ := oldest.Value.(*ttlCacheEntry)
		if entry != nil {
			delete(c.entries, entry.key)
			c.curBytes -= entry.sizeBytes
		}
		c.lru.Remove(oldest)
	}
}

func (c *ttlByteCache) Get(key string) ([]byte, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()

	now := time.Now()
	if entry, ok := c.entries[key]; ok {
		if now.After(entry.expiresAt) {
			delete(c.entries, key)
			c.lru.Remove(entry.element)
			c.curBytes -= entry.sizeBytes
			return nil, false
		}

		c.lru.MoveToFront(entry.element)
		return entry.value, true
	}

	return nil, false
}

func (c *ttlByteCache) Set(key string, value []byte, ttl time.Duration) {
	if ttl <= 0 || key == "" || value == nil {
		return
	}

	sizeBytes := len(value)
	if c.maxBytes > 0 && sizeBytes > c.maxBytes {
		return
	}

	c.mu.Lock()
	defer c.mu.Unlock()

	now := time.Now()
	expiresAt := now.Add(ttl)

	if existing, ok := c.entries[key]; ok {
		c.curBytes -= existing.sizeBytes
		existing.value = value
		existing.sizeBytes = sizeBytes
		existing.expiresAt = expiresAt
		c.curBytes += sizeBytes
		c.lru.MoveToFront(existing.element)
		c.purgeExpiredLocked(now)
		c.evictLocked()
		return
	}

	entry := &ttlCacheEntry{
		key:       key,
		value:     value,
		sizeBytes: sizeBytes,
		expiresAt: expiresAt,
	}
	entry.element = c.lru.PushFront(entry)
	c.entries[key] = entry
	c.curBytes += sizeBytes

	c.purgeExpiredLocked(now)
	c.evictLocked()
}

func (c *ttlByteCache) PurgeAll() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.entries = make(map[string]*ttlCacheEntry)
	c.lru.Init()
	c.curBytes = 0
}

type historyHTTPCache struct {
	store     *ttlByteCache
	days1TTL  time.Duration
	otherTTL  time.Duration
	headerKey string
}

var historyHTTPCacheInstance *historyHTTPCache

func initHistoryHTTPCache(cfg *config.Config) {
	if cfg == nil || !cfg.HistoryHTTPCache.Enabled {
		historyHTTPCacheInstance = nil
		return
	}

	days1TTL := time.Duration(cfg.HistoryHTTPCache.Days1TTLSeconds) * time.Second
	otherTTL := time.Duration(cfg.HistoryHTTPCache.OtherTTLSeconds) * time.Second
	headerKey := strings.TrimSpace(cfg.HistoryHTTPCache.ResponseHeaderName)
	if headerKey == "" {
		headerKey = "X-Cache"
	}

	historyHTTPCacheInstance = &historyHTTPCache{
		store:     newTTLByteCache(cfg.HistoryHTTPCache.MaxEntries, cfg.HistoryHTTPCache.MaxBytes),
		days1TTL:  days1TTL,
		otherTTL:  otherTTL,
		headerKey: headerKey,
	}
}

func historyCacheHeaderName() string {
	if historyHTTPCacheInstance == nil {
		return ""
	}
	return historyHTTPCacheInstance.headerKey
}

func purgeHistoryHTTPCache() {
	if historyHTTPCacheInstance == nil {
		return
	}
	historyHTTPCacheInstance.store.PurgeAll()
}

func shouldBypassHistoryHTTPCache(r *http.Request) bool {
	if r == nil {
		return false
	}

	fresh := strings.TrimSpace(r.URL.Query().Get("fresh"))
	if fresh != "" {
		switch strings.ToLower(fresh) {
		case "1", "true", "yes", "y", "on":
			return true
		}
	}

	cacheControl := strings.ToLower(r.Header.Get("Cache-Control"))
	if strings.Contains(cacheControl, "no-cache") || strings.Contains(cacheControl, "no-store") || strings.Contains(cacheControl, "max-age=0") {
		return true
	}

	pragma := strings.ToLower(r.Header.Get("Pragma"))
	return strings.Contains(pragma, "no-cache")
}

func historyCachedSingleflightJSON(r *http.Request, key string, days int, fn func(context.Context) (any, error)) ([]byte, string, error) {
	cache := historyHTTPCacheInstance
	if cache == nil || cache.store == nil {
		payload, err := singleflightJSON(r.Context(), key, fn)
		return payload, "disabled", err
	}

	ttl := cache.otherTTL
	if days == 1 {
		ttl = cache.days1TTL
	}

	bypass := shouldBypassHistoryHTTPCache(r)
	if ttl <= 0 {
		payload, err := singleflightJSON(r.Context(), key, fn)
		if bypass {
			return payload, "bypass", err
		}
		return payload, "disabled", err
	}

	if !bypass {
		if payload, ok := cache.store.Get(key); ok {
			return payload, "hit", nil
		}
	}

	payload, err := singleflightJSON(r.Context(), key, fn)
	if err != nil {
		return nil, "error", err
	}

	cache.store.Set(key, payload, ttl)
	if bypass {
		return payload, "bypass", nil
	}
	return payload, "miss", nil
}
