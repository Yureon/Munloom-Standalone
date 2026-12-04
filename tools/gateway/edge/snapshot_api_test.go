package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

type apiFixture struct {
	a       *snapshotAPI
	h       http.Handler
	revoked atomic.Bool
	body    atomic.Value
	calls   atomic.Int32
	clock   time.Time
}

func setupAPI(t *testing.T) *apiFixture {
	t.Helper()
	f := &apiFixture{clock: time.Now()}
	f.body.Store("abcd")
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.calls.Add(1)
		u, p, ok := r.BasicAuth()
		if !ok || p != "pw" || (u != "alice" && u != "bob" && u != "charlie") || f.revoked.Load() {
			w.WriteHeader(401)
			return
		}
		if r.URL.Path == "/" && r.Method == "OPTIONS" {
			w.WriteHeader(200)
			return
		}
		if r.URL.Path != "/한글 #%.txt" {
			w.WriteHeader(404)
			return
		}
		if r.Method == "OPTIONS" {
			w.WriteHeader(200)
			return
		}
		if r.Method != "GET" || r.Header.Get("If-Match") != metaTag {
			w.WriteHeader(412)
			return
		}
		w.Header().Set("ETag", metaTag)
		w.Header().Set("Content-Length", "4")
		io.WriteString(w, f.body.Load().(string))
	}))
	t.Cleanup(backend.Close)
	u, _ := url.Parse(backend.URL)
	a, e := newSnapshotAPI(testPool(t, 8, 12, 3), u, time.Minute)
	if e != nil {
		t.Fatal(e)
	}
	a.now = func() time.Time { return f.clock }
	f.a = a
	t.Cleanup(func() {
		a.mu.Lock()
		defer a.mu.Unlock()
		for _, l := range a.leases {
			a.removeLocked(l)
		}
	})
	f.h = newHandlerWithSnapshots(origin, u, a)
	return f
}
func (f *apiFixture) request(method, path, user, pass, body, tag, rng string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Origin", origin)
	if user != "" {
		r.SetBasicAuth(user, pass)
	}
	r.Header.Set("Content-Type", "application/json")
	if tag != "" {
		r.Header.Set("If-Match", tag)
	}
	if rng != "" {
		r.Header.Set("Range", rng)
	}
	w := httptest.NewRecorder()
	f.h.ServeHTTP(w, r)
	return w
}

const inputJSON = `{"path":"한글 #%.txt","size":4,"etag":"\"same-size-mtime\""}`

func (f *apiFixture) create(t *testing.T, user string) (string, string) {
	t.Helper()
	w := f.request("POST", snapshotEndpoint, user, "pw", inputJSON, "", "")
	if w.Code != 201 {
		t.Fatalf("create: %d %s", w.Code, w.Body)
	}
	var d struct{ ID, ETag string }
	if e := json.Unmarshal(w.Body.Bytes(), &d); e != nil || !leaseID.MatchString(d.ID) || !strings.HasPrefix(d.ETag, `"sha256-`) {
		t.Fatalf("invalid lease: %v %+v", e, d)
	}
	if w.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatal("cacheable lease")
	}
	return snapshotEndpoint + "/" + d.ID, d.ETag
}
func TestSnapshotAPIAuthAndIsolation(t *testing.T) {
	f := setupAPI(t)
	for _, u := range []string{"", "alice"} {
		w := f.request("POST", snapshotEndpoint, u, "bad", inputJSON, "", "")
		if w.Code != 401 {
			t.Fatal(w.Code)
		}
	}
	path, tag := f.create(t, "alice")
	if f.request("GET", path, "", "", "", tag, "bytes=0-1").Code != 401 {
		t.Fatal("anonymous")
	}
	for _, u := range []string{"bob", "alice"} {
		p := "pw"
		if u == "alice" {
			p = "wrong"
		}
		if f.request("GET", path, u, p, "", tag, "bytes=0-1").Code != 404 || f.request("DELETE", path, u, p, "", "", "").Code != 404 {
			t.Fatal("credential isolation failed")
		}
	}
	f.body.Store("zbcd")
	w := f.request("GET", path, "alice", "pw", "", tag, "bytes=0-1")
	if w.Code != 206 || w.Body.String() != "ab" || w.Header().Get("ETag") != tag {
		t.Fatal(w.Code, w.Body)
	}
	if f.request("GET", path, "alice", "pw", "", metaTag, "bytes=0-1").Code != 412 {
		t.Fatal("weak tag allowed")
	}
	f.revoked.Store(true)
	if f.request("GET", path, "alice", "pw", "", tag, "bytes=0-1").Code != 401 || f.a.pool.used != 0 {
		t.Fatal("revoked session not removed")
	}
	f.revoked.Store(false)
	if f.request("GET", path, "alice", "pw", "", tag, "bytes=0-1").Code != 404 {
		t.Fatal("revoked lease resurrected")
	}
}
func TestSnapshotAPIExpiryAndLimits(t *testing.T) {
	f := setupAPI(t)
	p1, t1 := f.create(t, "alice")
	if f.request("POST", snapshotEndpoint, "alice", "pw", inputJSON, "", "").Code != 429 {
		t.Fatal("rate limit")
	}
	f.clock = f.clock.Add(3 * time.Second)
	p2, _ := f.create(t, "alice")
	f.clock = f.clock.Add(3 * time.Second)
	if f.request("POST", snapshotEndpoint, "alice", "pw", inputJSON, "", "").Code != 429 {
		t.Fatal("principal cap")
	}
	p3, _ := f.create(t, "bob")
	if f.request("POST", snapshotEndpoint, "charlie", "pw", inputJSON, "", "").Code != 507 {
		t.Fatal("global capacity not enforced")
	}
	if f.a.pool.used != 12 {
		t.Fatal(f.a.pool.used)
	}
	if f.request("DELETE", p2, "alice", "pw", "", "", "").Code != 204 || f.a.pool.used != 8 {
		t.Fatal("delete not reclaimed")
	}
	f.clock = f.clock.Add(time.Minute)
	f.a.mu.Lock()
	f.a.sweepLocked(f.clock)
	f.a.mu.Unlock()
	if f.a.pool.used != 0 || len(f.a.leases) != 0 || len(f.a.active) != 0 {
		t.Fatal("expiry not reclaimed")
	}
	for _, p := range []string{p1, p3} {
		if f.request("GET", p, "alice", "pw", "", t1, "bytes=0-1").Code != 404 {
			t.Fatal("expired lease accepted")
		}
	}
}
func TestSnapshotAPIRoutesAndPaths(t *testing.T) {
	f := setupAPI(t)
	for _, p := range []string{"../x", "a/../x", "/x", "a//x", "a\\x", "a/%2e%2e/x", ".munloom-snapshot/v1/leases", "a\u0000x"} {
		b, _ := json.Marshal(map[string]any{"path": p, "size": 4, "etag": metaTag})
		if f.request("POST", snapshotEndpoint, "alice", "pw", string(b), "", "").Code != 400 {
			t.Fatal(p)
		}
	}
	for _, target := range []string{snapshotEndpoint + "?foo=bar", snapshotNamespace + "/v1/%6ceases"} {
		if f.request("POST", target, "alice", "pw", inputJSON, "", "").Code != 400 {
			t.Fatal(target)
		}
	}
	if f.request("POST", "/normal.txt", "alice", "pw", inputJSON, "", "").Code != 405 || f.calls.Load() != 0 {
		t.Fatal("mutation or path escape")
	}
	for _, tc := range []struct {
		path, method string
		code         int
	}{{snapshotEndpoint, "POST", 204}, {snapshotEndpoint, "DELETE", 403}, {snapshotEndpoint + "/" + strings.Repeat("a", 48), "GET", 204}, {snapshotEndpoint + "/" + strings.Repeat("a", 48), "DELETE", 204}, {"/normal.txt", "POST", 403}} {
		r := httptest.NewRequest("OPTIONS", tc.path, nil)
		r.Header.Set("Origin", origin)
		r.Header.Set("Access-Control-Request-Method", tc.method)
		r.Header.Set("Access-Control-Request-Headers", "authorization,content-type,if-match,range")
		w := httptest.NewRecorder()
		f.h.ServeHTTP(w, r)
		if w.Code != tc.code {
			t.Fatal(tc, w.Code)
		}
	}
	if f.calls.Load() != 0 {
		t.Fatal("preflight reached backend")
	}
}
func TestSnapshotConcurrentExpiry(t *testing.T) {
	f := setupAPI(t)
	path, _ := f.create(t, "alice")
	id := strings.TrimPrefix(path, snapshotEndpoint+"/")
	l := f.a.acquire(id, f.a.fingerprint("credential", "alice", "pw"))
	if l == nil {
		t.Fatal("acquire")
	}
	f.clock = f.clock.Add(time.Minute)
	f.a.mu.Lock()
	f.a.sweepLocked(f.clock)
	f.a.mu.Unlock()
	if f.a.pool.used != 4 || f.a.acquire(id, l.owner) != nil {
		t.Fatal("expired active lease state")
	}
	f.a.release(l)
	if f.a.pool.used != 0 {
		t.Fatal("active read leaked")
	}
}
func TestSnapshotDiskLock(t *testing.T) {
	dir := t.TempDir()
	os.Chmod(dir, 0700)
	l, e := lockSnapshotDisk(dir)
	if e != nil {
		t.Fatal(e)
	}
	defer l.Close()
	if second, e := lockSnapshotDisk(dir); e == nil {
		second.Close()
		t.Fatal("duplicate lock")
	}
	l.Close()
	l2, e := lockSnapshotDisk(dir)
	if e != nil {
		t.Fatal(e)
	}
	l2.Close()
	os.Chmod(dir, 0755)
	if l3, e := lockSnapshotDisk(dir); e == nil {
		l3.Close()
		t.Fatal("public mount")
	}
}
func TestSnapshotAPIConcurrentRead(t *testing.T) {
	f := setupAPI(t)
	path, tag := f.create(t, "alice")
	var wg sync.WaitGroup
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if w := f.request("GET", path, "alice", "pw", "", tag, "bytes=1-2"); w.Code != 206 || w.Body.String() != "bc" {
				t.Errorf("read: %d %s", w.Code, w.Body)
			}
		}()
	}
	wg.Wait()
}

func TestSnapshotUnavailableFailsClosed(t *testing.T) {
	f := setupAPI(t)
	path, tag := f.create(t, "alice")
	f.a.client.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) { return nil, io.ErrUnexpectedEOF })
	if w := f.request("GET", path, "alice", "pw", "", tag, "bytes=0-1"); w.Code != 503 {
		t.Fatal("authentication outage permitted access", w.Code)
	}
	if f.a.pool.used != 4 {
		t.Fatal("transient outage deleted snapshot")
	}
	if w := f.request("DELETE", path, "alice", "pw", "", "", ""); w.Code != 503 {
		t.Fatal("unauthenticated release", w.Code)
	}
	f.clock = f.clock.Add(time.Minute)
	f.a.mu.Lock()
	f.a.sweepLocked(f.clock)
	f.a.mu.Unlock()
	if f.a.pool.used != 0 {
		t.Fatal("outage prevented cleanup")
	}
}
func TestSnapshotDiskGuard(t *testing.T) {
	p := testPool(t, 8, 8, 1)
	p.diskGuard = true
	p.minFree = 1 << 62
	if s, e := p.capture(context.Background(), snapshotResponse("abcd", 4), 4, metaTag); s != nil || !errors.Is(e, errSnapshotCapacity) || p.used != 0 {
		t.Fatal("disk headroom not enforced")
	}
}

func TestSnapshotAPILiveHTTPAndReaper(t *testing.T) {
	f := setupAPI(t)
	f.a.now = time.Now
	f.a.ttl = 250 * time.Millisecond
	server := httptest.NewServer(f.h)
	defer server.Close()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { defer close(done); f.a.reapEvery(ctx, 10*time.Millisecond) }()
	defer func() { cancel(); <-done }()
	call := func(method, path, body, tag, rng string) (int, []byte) {
		r, e := http.NewRequest(method, server.URL+path, strings.NewReader(body))
		if e != nil {
			t.Fatal(e)
		}
		r.SetBasicAuth("alice", "pw")
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Origin", origin)
		if tag != "" {
			r.Header.Set("If-Match", tag)
		}
		if rng != "" {
			r.Header.Set("Range", rng)
		}
		resp, e := server.Client().Do(r)
		if e != nil {
			t.Fatal(e)
		}
		defer resp.Body.Close()
		b, e := io.ReadAll(resp.Body)
		if e != nil {
			t.Fatal(e)
		}
		return resp.StatusCode, b
	}
	status, b := call("POST", snapshotEndpoint, inputJSON, "", "")
	if status != 201 {
		t.Fatal(status, string(b))
	}
	var d struct{ ID, ETag string }
	if e := json.Unmarshal(b, &d); e != nil {
		t.Fatal(e)
	}
	target := snapshotEndpoint + "/" + d.ID
	status, b = call("GET", target, "", d.ETag, "bytes=1-2")
	if status != 206 || string(b) != "bc" {
		t.Fatal(status, string(b))
	}
	deadline := time.Now().Add(3 * time.Second)
	for {
		f.a.pool.mu.Lock()
		used := f.a.pool.used
		f.a.pool.mu.Unlock()
		if used == 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("background reaper did not release bytes")
		}
		time.Sleep(10 * time.Millisecond)
	}
	status, _ = call("GET", target, "", d.ETag, "bytes=1-2")
	if status != 404 {
		t.Fatal(status)
	}
}

func TestSnapshotRenewalAndHardExpiry(t *testing.T) {
	f := setupAPI(t)
	path, tag := f.create(t, "alice")
	id := strings.TrimPrefix(path, snapshotEndpoint+"/")
	l := f.a.leases[id]
	first := l.expires
	f.clock = f.clock.Add(40 * time.Second)
	if w := f.request("GET", path, "alice", "pw", "", metaTag, "bytes=0-1"); w.Code != 412 || !l.expires.Equal(first) || w.Header().Get(snapshotExpiryHeader) != "" {
		t.Fatal("bad tag renewed")
	}
	if w := f.request("GET", path, "alice", "pw", "", tag, "bytes=0-9"); w.Code != 416 || !l.expires.Equal(first) {
		t.Fatal("invalid range renewed")
	}
	if w := f.request("GET", path, "bob", "pw", "", tag, "bytes=0-1"); w.Code != 404 || !l.expires.Equal(first) {
		t.Fatal("other account renewed")
	}
	w := f.request("GET", path, "alice", "pw", "", tag, "bytes=0-1")
	if w.Code != 206 || !l.expires.Equal(f.clock.Add(time.Minute)) || w.Header().Get(snapshotExpiryHeader) != l.expires.UTC().Format(time.RFC3339Nano) {
		t.Fatal("valid range did not renew", w.Code, w.Header())
	}
	// Repeated activity cannot carry the lease beyond its absolute lifetime.
	for f.clock.Add(40 * time.Second).Before(l.hardExpires) {
		f.clock = f.clock.Add(40 * time.Second)
		w = f.request("GET", path, "alice", "pw", "", tag, "bytes=0-1")
		if w.Code != 206 || l.expires.After(l.hardExpires) {
			t.Fatal("bad hard cap", w.Code)
		}
	}
	f.clock = l.hardExpires
	if w = f.request("GET", path, "alice", "pw", "", tag, "bytes=0-1"); w.Code != 404 || f.a.pool.used != 0 {
		t.Fatal("hard expiry did not reclaim", w.Code)
	}
}
func TestSnapshotStatusIsolation(t *testing.T) {
	f := setupAPI(t)
	p, _ := f.create(t, "alice")
	f.create(t, "bob")
	for _, user := range []string{"alice", "bob", "charlie"} {
		w := f.request("GET", snapshotStatusEndpoint, user, "pw", "", "", "")
		var v struct {
			Active int
			Bytes  int64
		}
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &v) != nil {
			t.Fatal(w.Code, w.Body)
		}
		want := 1
		if user == "charlie" {
			want = 0
		}
		if v.Active != want || v.Bytes != int64(want*4) || strings.Contains(w.Body.String(), p) {
			t.Fatal("status leak", w.Body)
		}
	}
	if w := f.request("GET", snapshotStatusEndpoint, "alice", "wrong", "", "", ""); w.Code != 401 {
		t.Fatal(w.Code)
	}
	if w := f.request("POST", snapshotStatusEndpoint, "alice", "pw", "", "", ""); w.Code != 405 {
		t.Fatal(w.Code)
	}
	f.revoked.Store(true)
	if w := f.request("GET", snapshotStatusEndpoint, "alice", "pw", "", "", ""); w.Code != 401 {
		t.Fatal(w.Code)
	}
}
