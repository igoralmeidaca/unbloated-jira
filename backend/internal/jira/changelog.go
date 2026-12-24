package jira

import (
	"cmp"
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"time"
)

type ChangelogPage struct {
	StartAt    int               `json:"startAt"`
	MaxResults int               `json:"maxResults"`
	Total      int               `json:"total"`
	IsLast     bool              `json:"isLast"`
	Values     []json.RawMessage `json:"values"`
}

type changelogEntry struct {
	id      uint64
	created time.Time
	raw     json.RawMessage
}

func (c *Client) Changelog(ctx context.Context, key string, start, size int) (ChangelogPage, error) {
	start = max(0, start)
	size = max(1, min(100, size))
	out := ChangelogPage{StartAt: start, MaxResults: size, Values: []json.RawMessage{}}
	read := func(offset, limit int) (ChangelogPage, error) {
		params := url.Values{"startAt": {strconv.Itoa(offset)}, "maxResults": {strconv.Itoa(limit)}}
		var page ChangelogPage
		err := c.Do(ctx, http.MethodGet, IssuePath(key)+"/changelog?"+params.Encode(), nil, &page)
		return page, err
	}
	first, err := read(0, size)
	if err != nil {
		return out, err
	}
	out.Total = max(first.Total, len(first.Values))
	if start >= out.Total {
		out.IsLast = true
		return out, nil
	}
	firstEntries, err := readChangelogEntries(first.Values)
	if err != nil {
		return out, err
	}
	count := min(size, out.Total-start)
	entries := firstEntries
	if len(firstEntries) >= out.Total {
		sortChangelog(entries)
		entries = entries[start : start+count]
	} else {
		ascending := true // Jira normally returns older entries first.
		if len(firstEntries) > 0 {
			headTime := firstEntries[0].created
			endTime := firstEntries[len(firstEntries)-1].created
			if headTime.Equal(endTime) {
				tail, err := read(out.Total-1, 1)
				if err != nil {
					return out, err
				}
				last, err := readChangelogEntries(tail.Values)
				if err != nil {
					return out, err
				}
				if len(last) > 0 {
					endTime = last[0].created
				}
			}
			ascending = !headTime.After(endTime)
		}
		from := start
		if ascending {
			from = out.Total - start - count
		}
		readRange := func(offset, limit int) ([]changelogEntry, error) {
			var result []changelogEntry
			if offset+limit <= len(firstEntries) {
				return slices.Clone(firstEntries[offset : offset+limit]), nil
			}
			for len(result) < limit {
				page, err := read(offset+len(result), limit-len(result))
				if err != nil {
					return nil, err
				}
				values, err := readChangelogEntries(page.Values)
				if err != nil {
					return nil, err
				}
				if len(values) == 0 {
					break
				}
				result = append(result, values[:min(limit-len(result), len(values))]...)
			}
			return result, nil
		}
		entries, err = readRange(from, count)
		if err != nil {
			return out, err
		}
		if len(entries) == count {
			// Include any timestamp tie crossing a page boundary before applying the ID order.
			left, err := adjacentChangelogTies(readRange, out.Total, from-1, -1, entries[0].created)
			if err != nil {
				return out, err
			}
			right, err := adjacentChangelogTies(readRange, out.Total, from+count, 1, entries[count-1].created)
			if err != nil {
				return out, err
			}
			skip := len(left)
			if ascending {
				skip = len(right)
			}
			entries = append(entries, left...)
			entries = append(entries, right...)
			sortChangelog(entries)
			entries = entries[skip : skip+count]
		} else {
			sortChangelog(entries)
		}
	}
	for _, entry := range entries {
		out.Values = append(out.Values, entry.raw)
	}
	out.IsLast = start+len(out.Values) >= out.Total || len(out.Values) < count
	return out, nil
}

func sortChangelog(entries []changelogEntry) {
	slices.SortStableFunc(entries, func(a, b changelogEntry) int { return compareChangelog(b, a) })
}

func adjacentChangelogTies(read func(int, int) ([]changelogEntry, error), total, index, step int, boundary time.Time) ([]changelogEntry, error) {
	var ties []changelogEntry
	if boundary.IsZero() {
		return ties, nil
	}
	limit := 1
	for index >= 0 && index < total {
		start := index
		count := min(limit, total-index)
		if step < 0 {
			count = min(limit, index+1)
			start = index - count + 1
		}
		entries, err := read(start, count)
		if err != nil {
			return nil, err
		}
		if len(entries) != count {
			break
		}
		if step < 0 {
			slices.Reverse(entries)
		}
		for _, entry := range entries {
			if !entry.created.Equal(boundary) {
				return ties, nil
			}
			ties = append(ties, entry)
		}
		index += step * count
		limit = 32
	}
	return ties, nil
}

func compareChangelog(a, b changelogEntry) int {
	if order := a.created.Compare(b.created); order != 0 {
		return order
	}
	return cmp.Compare(a.id, b.id)
}

func readChangelogEntries(values []json.RawMessage) ([]changelogEntry, error) {
	entries := make([]changelogEntry, 0, len(values))
	for _, value := range values {
		var item struct{ ID, Created string }
		if err := json.Unmarshal(value, &item); err != nil {
			return nil, err
		}
		date, err := time.Parse(time.RFC3339Nano, item.Created)
		if err != nil {
			date, _ = time.Parse("2006-01-02T15:04:05.999999999-0700", item.Created)
		}
		id, _ := strconv.ParseUint(item.ID, 10, 64)
		entries = append(entries, changelogEntry{id: id, created: date, raw: value})
	}
	return entries, nil
}
