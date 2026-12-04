package main

// Immutable-byte primitive; the optional Stage 79 API owns authorization, leases and disk policy.
import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"syscall"
)

const snapshotRangeMax = 24 * 1024 * 1024 // matches Standalone remote-range.mjs
var errSnapshotCapacity = errors.New("snapshot capacity exceeded")
var snapshotTag = regexp.MustCompile(`^"[\x21\x23-\x7e]{1,256}"$`)
var snapshotRange = regexp.MustCompile(`^bytes=([0-9]{1,19})-([0-9]{1,19})$`)

type snapshotPool struct {
	dir               string
	maxFile, maxTotal int64
	maxCount          int
	minFree           int64
	diskGuard         bool
	mu                sync.Mutex
	used              int64
	count             int
}

func newSnapshotPool(dir string, maxFile, maxTotal int64, maxCount int) (*snapshotPool, error) {
	if dir == "" || maxFile <= 0 || maxTotal < maxFile || maxCount <= 0 {
		return nil, fmt.Errorf("invalid snapshot limits")
	}
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() || info.Mode().Perm()&0077 != 0 {
		return nil, fmt.Errorf("snapshot directory must be private")
	}
	return &snapshotPool{dir: dir, maxFile: maxFile, maxTotal: maxTotal, maxCount: maxCount}, nil
}
func (p *snapshotPool) reserve(size int64) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	if size <= 0 || size > p.maxFile || size > p.maxTotal-p.used || p.count >= p.maxCount {
		return false
	}
	if p.diskGuard {
		var fs syscall.Statfs_t
		if syscall.Statfs(p.dir, &fs) != nil || fs.Bsize <= 0 || fs.Bavail < uint64((p.minFree+p.used+size+int64(fs.Bsize)-1)/int64(fs.Bsize)) {
			return false
		}
	}
	p.used += size
	p.count++
	return true
}
func (p *snapshotPool) release(size int64) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.used -= size
	p.count--
}

type byteSnapshot struct {
	pool *snapshotPool
	file *os.File
	size int64
	etag string
	mu   sync.RWMutex
}

// The authenticated caller owns the upstream request; its context must be
// bound to the HTTP transport so cancellation also interrupts blocked reads.
// This method takes ownership of resp.Body in all cases. A metadata ETag is
// only a precondition; the completed local bytes determine the new revision.
func (p *snapshotPool) capture(ctx context.Context, resp *http.Response, expectedSize int64, expectedETag string) (*byteSnapshot, error) {
	if resp == nil || resp.Body == nil {
		return nil, fmt.Errorf("missing upstream body")
	}
	defer resp.Body.Close()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	encoding := resp.Header.Get("Content-Encoding")
	if resp.StatusCode != http.StatusOK || resp.Uncompressed || len(resp.Header.Values("Content-Range")) != 0 || len(resp.Header.Values("Content-Encoding")) > 1 || (encoding != "" && !strings.EqualFold(encoding, "identity")) || resp.ContentLength != expectedSize || !snapshotTag.MatchString(expectedETag) || len(resp.Header.Values("ETag")) != 1 || resp.Header.Get("ETag") != expectedETag {
		return nil, fmt.Errorf("invalid upstream snapshot response")
	}
	if !p.reserve(expectedSize) {
		return nil, errSnapshotCapacity
	}
	success := false
	defer func() {
		if !success {
			p.release(expectedSize)
		}
	}()
	f, err := os.CreateTemp(p.dir, "munloom-snapshot-*")
	if err != nil {
		return nil, err
	}
	defer func() {
		if !success {
			f.Close()
			_ = os.Remove(f.Name())
		}
	}()
	// On Linux unlink immediately: bytes remain accessible only through the
	// private file descriptor, with no orphan filename after process exit.
	if err = os.Remove(f.Name()); err != nil {
		return nil, err
	}
	h := sha256.New()
	reader := contextReader{ctx, resp.Body}
	// A bounded 256 KiB buffer reduces copy-loop iterations for large captures.
	// LimitReader and the final extra-byte check still enforce the exact length.
	n, err := io.CopyBuffer(io.MultiWriter(f, h), io.LimitReader(reader, expectedSize), make([]byte, int(min(expectedSize, 256*1024))))
	if err != nil {
		return nil, err
	}
	if n != expectedSize {
		return nil, fmt.Errorf("snapshot length mismatch")
	}
	// Check for excess bytes without writing past the reserved quota.
	var extra [1]byte
	if _, err = io.ReadFull(reader, extra[:]); err != io.EOF {
		return nil, fmt.Errorf("snapshot body exceeds expected length or is incomplete")
	}
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	success = true
	return &byteSnapshot{pool: p, file: f, size: n, etag: fmt.Sprintf(`"sha256-%x"`, h.Sum(nil))}, nil
}

type contextReader struct {
	ctx context.Context
	r   io.Reader
}

func (r contextReader) Read(p []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.r.Read(p)
}

func (s *byteSnapshot) close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.file == nil {
		return nil
	}
	err := s.file.Close()
	s.file = nil
	s.pool.release(s.size)
	return err
}

// Internal contract, not an authentication boundary. Only an authorized
// lease handler may call this. Never fall back to a live upstream range.
// Return an error on a truncated write so a caller can abort the stream.
func (s *byteSnapshot) serveRange(w http.ResponseWriter, r *http.Request) error {
	w.Header().Set("Cache-Control", "private, no-store")
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.file == nil {
		http.Error(w, "Snapshot closed", http.StatusGone)
		return nil
	}
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", "GET")
		http.Error(w, "Read only", 405)
		return nil
	}
	start, end, status := s.rangeBounds(r)
	if status != 0 {
		if status == 416 {
			w.Header().Set("Content-Range", fmt.Sprintf("bytes */%d", s.size))
		}
		http.Error(w, http.StatusText(status), status)
		return nil
	}
	if err := r.Context().Err(); err != nil {
		return err
	}
	n := end - start + 1
	w.Header().Set("ETag", s.etag)
	w.Header().Set("Accept-Ranges", "bytes")
	w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, s.size))
	w.Header().Set("Content-Length", strconv.FormatInt(n, 10))
	w.Header().Set("Content-Type", "application/octet-stream")
	w.WriteHeader(http.StatusPartialContent)
	_, err := io.CopyN(w, contextReader{r.Context(), io.NewSectionReader(s.file, start, n)}, n)
	return err
}

// Validate the same request before extending a lease and before serving bytes.
func (s *byteSnapshot) rangeBounds(r *http.Request) (int64, int64, int) {
	if len(r.Header.Values("If-Match")) != 1 || r.Header.Get("If-Match") != s.etag {
		return 0, 0, 412
	}
	if len(r.Header.Values("Range")) != 1 {
		return 0, 0, 400
	}
	parts := snapshotRange.FindStringSubmatch(r.Header.Get("Range"))
	if parts == nil {
		return 0, 0, 400
	}
	start, e1 := strconv.ParseInt(parts[1], 10, 64)
	end, e2 := strconv.ParseInt(parts[2], 10, 64)
	if e1 != nil || e2 != nil || start < 0 || end < start || end >= s.size || end-start >= snapshotRangeMax {
		return 0, 0, 416
	}
	return start, end, 0
}
