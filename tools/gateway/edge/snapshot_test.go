package main

import (
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
)

const metaTag = `"same-size-mtime"`

func snapshotResponse(body string, n int64) *http.Response {
	return &http.Response{StatusCode: 200, ContentLength: n, Header: http.Header{"Etag": []string{metaTag}}, Body: io.NopCloser(strings.NewReader(body))}
}
func testPool(t *testing.T, max, total int64, count int) *snapshotPool {
	t.Helper()
	dir := t.TempDir()
	if e := os.Chmod(dir, 0700); e != nil {
		t.Fatal(e)
	}
	p, e := newSnapshotPool(dir, max, total, count)
	if e != nil {
		t.Fatal(e)
	}
	return p
}
func capture(t *testing.T, p *snapshotPool, body string) *byteSnapshot {
	t.Helper()
	s, e := p.capture(context.Background(), snapshotResponse(body, int64(len(body))), int64(len(body)), metaTag)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { s.close() })
	return s
}
func readSnapshot(t *testing.T, s *byteSnapshot, method, tag, rng string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, "/internal-test", nil)
	if tag != "" {
		r.Header.Set("If-Match", tag)
	}
	if rng != "" {
		r.Header.Set("Range", rng)
	}
	w := httptest.NewRecorder()
	if e := s.serveRange(w, r); e != nil {
		t.Fatal(e)
	}
	return w
}
func TestSnapshotImmutableBytes(t *testing.T) {
	p := testPool(t, 1024, 2048, 2)
	a := capture(t, p, "abcd")
	b := capture(t, p, "zbcd")
	if a.etag != fmt.Sprintf(`"sha256-%x"`, sha256.Sum256([]byte("abcd"))) || a.etag == b.etag {
		t.Fatal("incorrect content identity")
	}
	for _, x := range []struct {
		s    *byteSnapshot
		want string
	}{{a, "ab"}, {b, "zb"}} {
		w := readSnapshot(t, x.s, "GET", x.s.etag, "bytes=0-1")
		if w.Code != 206 || w.Body.String() != x.want || w.Header().Get("Content-Range") != "bytes 0-1/4" || w.Header().Get("Content-Length") != "2" || w.Header().Get("ETag") != x.s.etag || w.Header().Get("Cache-Control") != "private, no-store" {
			t.Fatalf("wrong range: %v %s", w.Result(), w.Body.String())
		}
	}
	entries, e := os.ReadDir(p.dir)
	if e != nil || len(entries) != 0 {
		t.Fatalf("snapshot filename retained: %v %v", entries, e)
	}
	if readSnapshot(t, a, "GET", b.etag, "bytes=0-1").Code != 412 {
		t.Fatal("stale tag accepted")
	}
}
func TestSnapshotRejectedResponses(t *testing.T) {
	p := testPool(t, 8, 8, 1)
	for _, tc := range []struct {
		name   string
		change func(*http.Response)
	}{
		{"partial", func(r *http.Response) { r.StatusCode = 206 }}, {"unauthorized", func(r *http.Response) { r.StatusCode = 401 }}, {"redirect", func(r *http.Response) { r.StatusCode = 302 }}, {"compressed", func(r *http.Response) { r.Header.Set("Content-Encoding", "gzip") }}, {"uncompressed automatically", func(r *http.Response) { r.Uncompressed = true }}, {"range header", func(r *http.Response) { r.Header.Set("Content-Range", "bytes 0-3/4") }}, {"unknown length", func(r *http.Response) { r.ContentLength = -1 }}, {"mismatched length", func(r *http.Response) { r.ContentLength = 3 }}, {"wrong etag", func(r *http.Response) { r.Header.Set("ETag", `"wrong"`) }}, {"duplicate etag", func(r *http.Response) { r.Header.Add("ETag", metaTag) }}, {"short body", func(r *http.Response) { r.Body = io.NopCloser(strings.NewReader("abc")) }}, {"long body", func(r *http.Response) { r.Body = io.NopCloser(strings.NewReader("abcde")) }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := snapshotResponse("abcd", 4)
			tc.change(r)
			s, e := p.capture(context.Background(), r, 4, metaTag)
			if e == nil || s != nil || p.used != 0 || p.count != 0 {
				t.Fatal("failed capture published or leaked reservation")
			}
		})
	}
	s := capture(t, p, "12345678")
	if s.size != 8 {
		t.Fatal("reservation not restored")
	}
}
func TestSnapshotRangePolicy(t *testing.T) {
	p := testPool(t, 8, 8, 1)
	s := capture(t, p, "abcd")
	for _, tc := range []struct {
		method, tag, rng string
		code             int
	}{{"GET", "", "bytes=0-1", 412}, {"GET", metaTag, "bytes=0-1", 412}, {"PUT", s.etag, "bytes=0-1", 405}, {"GET", s.etag, "", 400}, {"GET", s.etag, "bytes=0-1,2-3", 400}, {"GET", s.etag, "bytes=-1", 400}, {"GET", s.etag, "bytes=0-", 400}, {"GET", s.etag, "bytes=2-1", 416}, {"GET", s.etag, "bytes=0-4", 416}, {"GET", s.etag, "bytes=0-9999999999999999999", 416}, {"GET", s.etag, "bytes=3-3", 206}} {
		if w := readSnapshot(t, s, tc.method, tc.tag, tc.rng); w.Code != tc.code {
			t.Errorf("%+v: %d", tc, w.Code)
		}
	}
	s.close()
	s.close()
	if p.used != 0 || p.count != 0 || readSnapshot(t, s, "GET", s.etag, "bytes=0-1").Code != 410 {
		t.Fatal("close failed")
	}
}
func TestSnapshotQuotaAndParallelRead(t *testing.T) {
	p := testPool(t, 8, 12, 2)
	a := capture(t, p, "12345678")
	b := capture(t, p, "abcd")
	if s, e := p.capture(context.Background(), snapshotResponse("x", 1), 1, metaTag); s != nil || e == nil {
		t.Fatal("quota exceeded")
	}
	var wg sync.WaitGroup
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			w := readSnapshot(t, a, "GET", a.etag, "bytes=2-5")
			if w.Body.String() != "3456" {
				t.Error("concurrent read mismatch")
			}
		}()
	}
	wg.Wait()
	b.close()
	capture(t, p, "efgh")
}

type cancellingBody struct {
	cancel context.CancelFunc
	closed bool
}

func (b *cancellingBody) Read(p []byte) (int, error) { b.cancel(); return copy(p, "abcd"), nil }
func (b *cancellingBody) Close() error               { b.closed = true; return nil }
func TestSnapshotCancellation(t *testing.T) {
	p := testPool(t, 8, 8, 1)
	ctx, cancel := context.WithCancel(context.Background())
	b := &cancellingBody{cancel: cancel}
	r := snapshotResponse("", 4)
	r.Body = b
	if s, e := p.capture(ctx, r, 4, metaTag); s != nil || e == nil || !b.closed || p.used != 0 || p.count != 0 {
		t.Fatal("cancelled snapshot published")
	}
	capture(t, p, "abcd")
}
func TestSnapshotMaxRange(t *testing.T) {
	p := testPool(t, snapshotRangeMax+1, snapshotRangeMax+1, 1)
	s := capture(t, p, strings.Repeat("x", snapshotRangeMax+1))
	w := readSnapshot(t, s, "GET", s.etag, fmt.Sprintf("bytes=0-%d", snapshotRangeMax))
	if w.Code != 416 {
		t.Fatal("oversize range accepted")
	}
	w = readSnapshot(t, s, "GET", s.etag, fmt.Sprintf("bytes=%d-%d", snapshotRangeMax-1, snapshotRangeMax))
	if w.Code != 206 || w.Body.String() != "xx" {
		t.Fatal("tail failed")
	}
}

func TestSnapshotPrivateDirectoryAndLimits(t *testing.T) {
	dir := t.TempDir()
	if e := os.Chmod(dir, 0755); e != nil {
		t.Fatal(e)
	}
	if _, e := newSnapshotPool(dir, 8, 8, 1); e == nil {
		t.Fatal("nonprivate directory accepted")
	}
	if e := os.Chmod(dir, 0700); e != nil {
		t.Fatal(e)
	}
	for _, l := range []struct {
		file, total int64
		count       int
	}{{0, 8, 1}, {8, 7, 1}, {8, 8, 0}} {
		if _, e := newSnapshotPool(dir, l.file, l.total, l.count); e == nil {
			t.Fatal("invalid limits accepted")
		}
	}
	p, e := newSnapshotPool(dir, 4, 8, 2)
	if e != nil {
		t.Fatal(e)
	}
	if s, e := p.capture(context.Background(), snapshotResponse("12345", 5), 5, metaTag); s != nil || e == nil || p.used != 0 {
		t.Fatal("oversize file accepted")
	}
}

// Exercise a real HTTP transport, not just an in-memory response. The
// authentication decision is delegated to the upstream; this test never
// exposes snapshot creation or reading as a production route.
func TestSnapshotHTTPTransport(t *testing.T) {
	p := testPool(t, 8, 16, 2)
	body := "abcd"
	calls := 0
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Header.Get("Authorization") != "Basic dTpw" {
			w.WriteHeader(401)
			return
		}
		if r.Header.Get("If-Match") != metaTag {
			w.WriteHeader(412)
			return
		}
		w.Header().Set("ETag", metaTag)
		w.Header().Set("Content-Length", "4")
		io.WriteString(w, body)
	}))
	defer backend.Close()
	fetch := func(auth string) (*byteSnapshot, error) {
		r, e := http.NewRequestWithContext(context.Background(), "GET", backend.URL, nil)
		if e != nil {
			return nil, e
		}
		r.Header.Set("Authorization", auth)
		r.Header.Set("If-Match", metaTag)
		r.Header.Set("Accept-Encoding", "identity")
		resp, e := backend.Client().Do(r)
		if e != nil {
			return nil, e
		}
		return p.capture(r.Context(), resp, 4, metaTag)
	}
	if s, e := fetch("Basic bad"); s != nil || e == nil {
		t.Fatal("unauthorized upstream response captured")
	}
	a, e := fetch("Basic dTpw")
	if e != nil {
		t.Fatal(e)
	}
	defer a.close()
	body = "zbcd"
	b, e := fetch("Basic dTpw")
	if e != nil {
		t.Fatal(e)
	}
	defer b.close()
	backend.Close()
	if a.etag == b.etag || readSnapshot(t, a, "GET", a.etag, "bytes=0-3").Body.String() != "abcd" || readSnapshot(t, b, "GET", b.etag, "bytes=0-3").Body.String() != "zbcd" || calls != 3 {
		t.Fatal("snapshot not isolated from upstream")
	}
}

// Count calls rather than claim network throughput from a memory fixture.
type countedReader struct {
	r     io.Reader
	reads int
	peak  int
}

func (r *countedReader) Read(p []byte) (int, error) {
	r.reads++
	if len(p) > r.peak {
		r.peak = len(p)
	}
	return r.r.Read(p)
}
func TestSnapshotLargeCaptureBuffer(t *testing.T) {
	const size = 16 * 1024 * 1024
	payload := strings.Repeat("a", size)
	r := &countedReader{r: strings.NewReader(payload)}
	resp := snapshotResponse("", size)
	resp.Body = io.NopCloser(r)
	p := testPool(t, size, size, 1)
	s, err := p.capture(context.Background(), resp, size, metaTag)
	if err != nil {
		t.Fatal(err)
	}
	defer s.close()
	if r.peak != 256*1024 || r.reads != 65 || s.etag != fmt.Sprintf(`"sha256-%x"`, sha256.Sum256([]byte(payload))) {
		t.Fatal("unexpected large capture", r.peak, r.reads, s.etag)
	}
	// Use the former MultiWriter destination to avoid io.Discard.ReadFrom.
	old := &countedReader{r: strings.NewReader(payload)}
	if _, err := io.Copy(io.MultiWriter(io.Discard, sha256.New()), io.LimitReader(contextReader{context.Background(), old}, size)); err != nil {
		t.Fatal(err)
	}
	if old.reads != 512 {
		t.Fatal("unexpected baseline copy-loop calls", old.reads)
	}
	t.Logf("16 MiB: former copy loop %d reads, new loop %d reads + final EOF check; not a network benchmark", old.reads, r.reads-1)
}
