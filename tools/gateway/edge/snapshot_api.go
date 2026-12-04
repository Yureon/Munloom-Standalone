package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

const snapshotNamespace = "/.munloom-snapshot"
const snapshotEndpoint = snapshotNamespace + "/v1/leases"
const snapshotStatusEndpoint = snapshotNamespace + "/v1/status"
const snapshotMaxLifetime = 8 * time.Hour
const snapshotExpiryHeader = "X-Munloom-Snapshot-Expires"

var leaseID = regexp.MustCompile(`^[a-f0-9]{48}$`)
var escapedSequence = regexp.MustCompile(`%[0-9a-fA-F]{2}`)

type snapshotLease struct {
	id, principal string
	owner         [32]byte
	path          string
	expires       time.Time
	hardExpires   time.Time
	snapshot      *byteSnapshot
	refs          int
	removed       bool
}
type snapshotAPI struct {
	pool     *snapshotPool
	upstream *url.URL
	client   *http.Client
	ttl      time.Duration
	now      func() time.Time
	key      [32]byte
	mu       sync.Mutex
	leases   map[string]*snapshotLease
	active   map[string]int // includes in-flight captures and retired active reads
	last     map[string]time.Time
	slots    chan struct{}
	captures chan struct{}
}

func newSnapshotAPI(pool *snapshotPool, upstream *url.URL, ttl time.Duration) (*snapshotAPI, error) {
	if ttl <= 0 {
		return nil, errors.New("invalid snapshot TTL")
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	transport.DisableCompression = true
	transport.ResponseHeaderTimeout = 30 * time.Second
	a := &snapshotAPI{pool: pool, upstream: upstream, client: &http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}, ttl: ttl, now: time.Now, leases: make(map[string]*snapshotLease), active: make(map[string]int), last: make(map[string]time.Time), slots: make(chan struct{}, 8), captures: make(chan struct{}, 2)}
	if _, err := rand.Read(a.key[:]); err != nil {
		return nil, err
	}
	return a, nil
}
func (a *snapshotAPI) fingerprint(parts ...string) [32]byte {
	h := hmac.New(sha256.New, a.key[:])
	for _, p := range parts {
		fmt.Fprintf(h, "%d:", len(p))
		io.WriteString(h, p)
	}
	var out [32]byte
	copy(out[:], h.Sum(nil))
	return out
}
func snapshotPath(path string) bool {
	if path == "" || len(path) > 4096 || !utf8.ValidString(path) || strings.Contains(path, "\\") || escapedSequence.MatchString(path) {
		return false
	}
	for _, s := range strings.Split(path, "/") {
		if s == "" || s == "." || s == ".." {
			return false
		}
		for _, c := range s {
			if unicode.IsControl(c) {
				return false
			}
		}
	}
	return path != strings.TrimPrefix(snapshotNamespace, "/") && !strings.HasPrefix(path, strings.TrimPrefix(snapshotNamespace, "/")+"/")
}
func (a *snapshotAPI) upstreamRequest(ctx context.Context, method, path, auth, etag string) (*http.Response, error) {
	u := *a.upstream
	u.Path = "/" + path
	u.RawPath = ""
	u.RawQuery = ""
	u.Fragment = ""
	u.ForceQuery = false
	r, err := http.NewRequestWithContext(ctx, method, u.String(), nil)
	if err != nil {
		return nil, err
	}
	r.Header.Set("Authorization", auth)
	r.Header.Set("Accept-Encoding", "identity")
	if etag != "" {
		r.Header.Set("If-Match", etag)
	}
	return a.client.Do(r)
}

// OPTIONS is the authenticated rclone endpoint, never the edge preflight.
// Require 2xx on every operation; no offline authentication fallback.
func (a *snapshotAPI) authorize(ctx context.Context, path, auth string) int {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	resp, err := a.upstreamRequest(ctx, "OPTIONS", path, auth, "")
	if err != nil {
		return 503
	}
	defer resp.Body.Close()
	if resp.StatusCode == 401 || resp.StatusCode == 403 {
		return 401
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return 503
	}
	return 0
}
func snapshotError(w http.ResponseWriter, status int) {
	if status == 401 {
		w.Header().Set("WWW-Authenticate", `Basic realm="Munloom Gateway"`)
	}
	http.Error(w, http.StatusText(status), status)
}
func (a *snapshotAPI) finishLocked(l *snapshotLease) {
	if l.refs == 0 && l.removed {
		l.snapshot.close()
		a.active[l.principal]--
		if a.active[l.principal] == 0 {
			delete(a.active, l.principal)
		}
	}
}
func (a *snapshotAPI) removeLocked(l *snapshotLease) {
	if l.removed {
		return
	}
	delete(a.leases, l.id)
	l.removed = true
	a.finishLocked(l)
}
func (a *snapshotAPI) sweepLocked(now time.Time) {
	for _, l := range a.leases {
		if !now.Before(l.expires) {
			a.removeLocked(l)
		}
	}
	for p, t := range a.last {
		if now.Sub(t) >= time.Minute {
			delete(a.last, p)
		}
	}
}
func (a *snapshotAPI) reap(ctx context.Context) { a.reapEvery(ctx, 5*time.Second) }
func (a *snapshotAPI) reapEvery(ctx context.Context, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			a.mu.Lock()
			a.sweepLocked(a.now())
			a.mu.Unlock()
		}
	}
}
func (a *snapshotAPI) reservePrincipal(p string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	now := a.now()
	a.sweepLocked(now)
	if a.active[p] >= 2 || (!a.last[p].IsZero() && now.Sub(a.last[p]) < 2*time.Second) || (len(a.last) >= 256 && a.last[p].IsZero()) {
		return false
	}
	a.active[p]++
	a.last[p] = now
	return true
}
func (a *snapshotAPI) releasePrincipal(p string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.active[p]--
	if a.active[p] == 0 {
		delete(a.active, p)
	}
}
func (a *snapshotAPI) acquire(id string, owner [32]byte) *snapshotLease {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.sweepLocked(a.now())
	l := a.leases[id]
	if l == nil || !hmac.Equal(owner[:], l.owner[:]) {
		return nil
	}
	l.refs++
	return l
}
func (a *snapshotAPI) release(l *snapshotLease) {
	a.mu.Lock()
	defer a.mu.Unlock()
	l.refs--
	a.finishLocked(l)
}
func snapshotMethod(path, method string) bool {
	if path == snapshotStatusEndpoint {
		return method == "GET"
	}
	if path == snapshotEndpoint {
		return method == "POST"
	}
	if strings.HasPrefix(path, snapshotEndpoint+"/") && leaseID.MatchString(strings.TrimPrefix(path, snapshotEndpoint+"/")) {
		return method == "GET" || method == "DELETE"
	}
	return false
}
func (a *snapshotAPI) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.URL.RawQuery != "" || r.URL.ForceQuery || r.URL.RawPath != "" || r.URL.Fragment != "" {
		snapshotError(w, 400)
		return
	}
	path := r.URL.Path
	if !snapshotMethod(path, r.Method) {
		if path == snapshotStatusEndpoint {
			w.Header().Set("Allow", "GET")
			snapshotError(w, 405)
		} else if path == snapshotEndpoint {
			w.Header().Set("Allow", "POST")
			snapshotError(w, 405)
		} else if strings.HasPrefix(path, snapshotEndpoint+"/") && leaseID.MatchString(strings.TrimPrefix(path, snapshotEndpoint+"/")) {
			w.Header().Set("Allow", "GET, DELETE")
			snapshotError(w, 405)
		} else {
			snapshotError(w, 404)
		}
		return
	}
	user, pass, ok := r.BasicAuth()
	if !ok || user == "" || pass == "" || len(r.Header.Values("Authorization")) != 1 || len(user) > 256 || len(pass) > 1024 {
		snapshotError(w, 401)
		return
	}
	select {
	case a.slots <- struct{}{}:
		defer func() { <-a.slots }()
	default:
		snapshotError(w, 429)
		return
	}
	principalHash := a.fingerprint("principal", user)
	principal := hex.EncodeToString(principalHash[:])
	owner := a.fingerprint("credential", user, pass)
	auth := r.Header.Get("Authorization")
	if path == snapshotStatusEndpoint {
		a.status(w, r, owner, auth)
		return
	}
	if r.Method == "POST" {
		a.create(w, r, principal, owner, auth)
		return
	}
	l := a.acquire(strings.TrimPrefix(path, snapshotEndpoint+"/"), owner)
	if l == nil {
		snapshotError(w, 404)
		return
	}
	defer a.release(l)
	if status := a.authorize(r.Context(), l.path, auth); status != 0 {
		if status == 401 {
			a.mu.Lock()
			a.removeLocked(l)
			a.mu.Unlock()
		}
		snapshotError(w, status)
		return
	}
	a.mu.Lock()
	now := a.now()
	valid := !l.removed && now.Before(l.expires)
	if !valid {
		a.removeLocked(l)
	}
	if valid && r.Method == "DELETE" {
		a.removeLocked(l)
	}
	// Renew only an authenticated, revision-pinned, valid range request.
	// No extra upstream round trip, no background heartbeat, no resurrection.
	if valid && r.Method == "GET" && r.Context().Err() == nil {
		if _, _, status := l.snapshot.rangeBounds(r); status == 0 {
			if l.expires.Sub(now) <= a.ttl/2 {
				next := now.Add(a.ttl)
				if next.After(l.hardExpires) {
					next = l.hardExpires
				}
				if next.After(l.expires) {
					l.expires = next
				}
			}
			w.Header().Set(snapshotExpiryHeader, l.expires.UTC().Format(time.RFC3339Nano))
		}
	}
	expires := l.expires // protected by a.mu; concurrent reads may renew it
	a.mu.Unlock()
	if !valid {
		snapshotError(w, 404)
		return
	}
	if r.Method == "DELETE" {
		w.WriteHeader(204)
		return
	}
	// No read is admitted after expiry; also bound active writes by the lease deadline.
	remaining := expires.Sub(a.now())
	if remaining > 30*time.Second {
		remaining = 30 * time.Second
	}
	ctx, cancel := context.WithTimeout(r.Context(), remaining)
	defer cancel()
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(remaining))
	if err := l.snapshot.serveRange(w, r.WithContext(ctx)); err != nil {
		panic(http.ErrAbortHandler)
	}
}
func (a *snapshotAPI) create(w http.ResponseWriter, r *http.Request, principal string, owner [32]byte, auth string) {
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		snapshotError(w, 415)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 8192)
	defer r.Body.Close()
	var input struct {
		Path string `json:"path"`
		Size int64  `json:"size"`
		ETag string `json:"etag"`
	}
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err = dec.Decode(&input); err != nil || dec.Decode(new(any)) != io.EOF || !snapshotPath(input.Path) || input.Size <= 0 || !snapshotTag.MatchString(input.ETag) {
		snapshotError(w, 400)
		return
	}
	if input.Size > a.pool.maxFile {
		snapshotError(w, 413)
		return
	}
	if status := a.authorize(r.Context(), input.Path, auth); status != 0 {
		snapshotError(w, status)
		return
	}
	select {
	case a.captures <- struct{}{}:
		defer func() { <-a.captures }()
	default:
		snapshotError(w, 429)
		return
	}
	if !a.reservePrincipal(principal) {
		snapshotError(w, 429)
		return
	}
	published := false
	defer func() {
		if !published {
			a.releasePrincipal(principal)
		}
	}()
	ctx, cancel := context.WithTimeout(r.Context(), 120*time.Second)
	defer cancel()
	resp, err := a.upstreamRequest(ctx, "GET", input.Path, auth, input.ETag)
	if err != nil {
		snapshotError(w, 502)
		return
	}
	if resp.StatusCode != 200 {
		resp.Body.Close()
		switch resp.StatusCode {
		case 401, 403:
			snapshotError(w, 401)
		case 404, 412:
			snapshotError(w, resp.StatusCode)
		default:
			snapshotError(w, 502)
		}
		return
	}
	s, err := a.pool.capture(ctx, resp, input.Size, input.ETag)
	if err != nil {
		if errors.Is(err, errSnapshotCapacity) {
			snapshotError(w, 507)
		} else {
			snapshotError(w, 502)
		}
		return
	}
	defer func() {
		if !published {
			s.close()
		}
	}()
	var idBytes [24]byte
	if _, err = rand.Read(idBytes[:]); err != nil || ctx.Err() != nil {
		snapshotError(w, 503)
		return
	}
	now := a.now()
	l := &snapshotLease{id: hex.EncodeToString(idBytes[:]), principal: principal, owner: owner, path: input.Path, expires: now.Add(a.ttl), hardExpires: now.Add(snapshotMaxLifetime), snapshot: s}
	a.mu.Lock()
	if a.leases[l.id] != nil {
		a.mu.Unlock()
		snapshotError(w, 503)
		return
	}
	a.leases[l.id] = l
	published = true
	a.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(201)
	if err = json.NewEncoder(w).Encode(struct {
		ID        string    `json:"id"`
		Size      int64     `json:"size"`
		ETag      string    `json:"etag"`
		Expires   time.Time `json:"expiresAt"`
		Renewable bool      `json:"renewable"`
	}{l.id, s.size, s.etag, now.Add(a.ttl), true}); err != nil || r.Context().Err() != nil {
		a.mu.Lock()
		a.removeLocked(l)
		a.mu.Unlock()
	}
}

// Only this credential's published, unexpired snapshots are counted. Never
// reveal other accounts' paths, identifiers, usage or actual free space.
func (a *snapshotAPI) status(w http.ResponseWriter, r *http.Request, owner [32]byte, auth string) {
	if status := a.authorize(r.Context(), "", auth); status != 0 {
		snapshotError(w, status)
		return
	}
	a.mu.Lock()
	a.sweepLocked(a.now())
	var count int
	var bytes int64
	for _, l := range a.leases {
		if hmac.Equal(owner[:], l.owner[:]) {
			count++
			bytes += l.snapshot.size
		}
	}
	a.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(struct {
		Active     int   `json:"active"`
		Bytes      int64 `json:"bytes"`
		FileLimit  int64 `json:"fileLimit"`
		TotalLimit int64 `json:"totalLimit"`
		TTLSeconds int64 `json:"ttlSeconds"`
	}{count, bytes, a.pool.maxFile, a.pool.maxTotal, int64(a.ttl / time.Second)})
}
