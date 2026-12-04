// Read-only HTTP policy for Munloom's fixed rclone upstream. Standard library only.
package main

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"strings"
	"time"
)

const methods = "GET, HEAD, PROPFIND, OPTIONS"
const headers = "Authorization, Content-Type, Depth, If-Match, Range"
const expose = "Content-Range, Accept-Ranges, ETag, Last-Modified, Content-Encoding, X-Munloom-Snapshot-Expires"

func allowedMethod(method string) bool {
	switch method {
	case "GET", "HEAD", "PROPFIND", "OPTIONS":
		return true
	}
	return false
}
func validHeaders(value string) bool {
	if value == "" {
		return true
	}
	for _, h := range strings.Split(value, ",") {
		switch strings.ToLower(strings.TrimSpace(h)) {
		case "authorization", "content-type", "depth", "if-match", "range":
		default:
			return false
		}
	}
	return true
}
func policy(h http.Header, origin, requestOrigin string) {
	for key := range h {
		if strings.HasPrefix(strings.ToLower(key), "access-control-") {
			delete(h, key)
		}
	}
	h.Set("Cache-Control", "private, no-store")
	h.Add("Vary", "Origin")
	if requestOrigin == origin {
		h.Set("Access-Control-Allow-Origin", origin)
		h.Set("Access-Control-Expose-Headers", expose)
	}
}

// Retry only before a response is committed to the caller. Never retry a
// partial body, an authentication/revision rejection, or a mutation.
const replayLimit = 64 * 1024

type retryTransport struct {
	base  http.RoundTripper
	delay time.Duration
}

func (t retryTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	response, err := t.base.RoundTrip(r)
	if r.Method != "GET" && r.Method != "HEAD" && r.Method != "PROPFIND" {
		return response, err
	}
	if r.Context().Err() != nil {
		return response, err
	}
	if r.Body != nil && r.Body != http.NoBody && r.GetBody == nil {
		return response, err
	}
	if err == nil {
		switch response.StatusCode {
		case 500, 502, 503, 504:
		default:
			return response, nil
		}
		// Do not override an upstream's explicit backoff policy.
		if response.Header.Get("Retry-After") != "" {
			return response, nil
		}
	}
	next := r.Clone(r.Context())
	if r.GetBody != nil {
		body, replayErr := r.GetBody()
		if replayErr != nil {
			return response, err
		}
		next.Body = body
	}
	if response != nil {
		response.Body.Close()
	}
	if err != nil {
		// Discard stale idle connections after an upstream transport failure.
		if transport, ok := t.base.(interface{ CloseIdleConnections() }); ok {
			transport.CloseIdleConnections()
		}
	}
	timer := time.NewTimer(t.delay)
	defer timer.Stop()
	select {
	case <-r.Context().Done():
		if next.Body != nil {
			next.Body.Close()
		}
		return nil, r.Context().Err()
	case <-timer.C:
	}
	if err := r.Context().Err(); err != nil {
		if next.Body != nil {
			next.Body.Close()
		}
		return nil, err
	}
	return t.base.RoundTrip(next)
}

// Only bounded, explicitly sized DAV bodies are replayable. Other requests
// continue streaming through the existing proxy without application retries.
func prepareReplay(r *http.Request) error {
	if r.Method != "PROPFIND" || r.Body == nil || r.ContentLength <= 0 || r.ContentLength > replayLimit {
		return nil
	}
	data, err := io.ReadAll(io.LimitReader(r.Body, replayLimit+1))
	r.Body.Close()
	if err != nil {
		return err
	}
	if int64(len(data)) != r.ContentLength || len(data) > replayLimit {
		return fmt.Errorf("Invalid DAV request body length")
	}
	r.GetBody = func() (io.ReadCloser, error) { return io.NopCloser(bytes.NewReader(data)), nil }
	r.Body, _ = r.GetBody()
	return nil
}

func newHandler(origin string, upstream *url.URL) http.Handler {
	return newHandlerWithSnapshots(origin, upstream, nil)
}
func newHandlerWithSnapshots(origin string, upstream *url.URL, snapshots *snapshotAPI) http.Handler {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	transport.DisableCompression = true
	transport.ResponseHeaderTimeout = 2 * time.Minute
	proxy := &httputil.ReverseProxy{
		Transport: retryTransport{base: transport, delay: 350 * time.Millisecond},
		Rewrite: func(r *httputil.ProxyRequest) {
			r.SetURL(upstream)
			// DAV hrefs may be generated from Host; keep public host, never route by it.
			r.Out.Host = r.In.Host
			r.Out.Header.Set("Accept-Encoding", "identity")
			r.Out.Header.Del("Origin")
			r.Out.Header.Del("Access-Control-Request-Method")
			r.Out.Header.Del("Access-Control-Request-Headers")
		},
		ModifyResponse: func(resp *http.Response) error {
			// The outer handler applies the only CORS policy. Remove conflicting headers.
			for k := range resp.Header {
				if strings.HasPrefix(strings.ToLower(k), "access-control-") || strings.EqualFold(k, "Cache-Control") {
					delete(resp.Header, k)
				}
			}
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			http.Error(w, "Gateway upstream unavailable", http.StatusBadGateway)
		},
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requestOrigin := r.Header.Get("Origin")
		policy(w.Header(), origin, requestOrigin)
		if r.URL.IsAbs() || r.URL.Host != "" || !strings.HasPrefix(r.URL.Path, "/") {
			http.Error(w, "Invalid request target", 400)
			return
		}
		if len(r.Header.Values("Origin")) > 1 || (requestOrigin != "" && requestOrigin != origin) {
			http.Error(w, "Origin forbidden", 403)
			return
		}
		snapshotRoute := snapshots != nil && (r.URL.Path == snapshotNamespace || strings.HasPrefix(r.URL.Path, snapshotNamespace+"/"))
		if r.Method == "OPTIONS" && (r.Header.Get("Access-Control-Request-Method") != "" || r.Header.Get("Access-Control-Request-Headers") != "") {
			method := r.Header.Get("Access-Control-Request-Method")
			permitted := allowedMethod(method)
			allow := methods
			if snapshotRoute {
				permitted = snapshotMethod(r.URL.Path, method) && r.URL.RawPath == "" && r.URL.RawQuery == "" && !r.URL.ForceQuery
				if r.URL.Path == snapshotEndpoint {
					allow = "POST"
				} else if r.URL.Path == snapshotStatusEndpoint {
					allow = "GET"
				} else {
					allow = "GET, DELETE"
				}
			}
			if requestOrigin != origin || len(r.Header.Values("Access-Control-Request-Method")) != 1 || len(r.Header.Values("Access-Control-Request-Headers")) > 1 || !permitted || !validHeaders(r.Header.Get("Access-Control-Request-Headers")) {
				http.Error(w, "Preflight forbidden", 403)
				return
			}
			// No upstream access, even for nonexistent paths. No credentials required.
			w.Header().Set("Access-Control-Allow-Methods", allow)
			w.Header().Set("Access-Control-Allow-Headers", headers)
			w.Header().Add("Vary", "Access-Control-Request-Method, Access-Control-Request-Headers")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if snapshotRoute {
			snapshots.ServeHTTP(w, r)
			return
		}
		if !allowedMethod(r.Method) {
			w.Header().Set("Allow", methods)
			http.Error(w, "Read-only Gateway", 405)
			return
		}
		if err := prepareReplay(r); err != nil {
			http.Error(w, "Invalid DAV request body", 400)
			return
		}
		// rclone's bcrypt authentication handles every non-preflight read, including OPTIONS.
		// No auth decision is made using caller-supplied proxy headers.
		proxy.ServeHTTP(w, r)
	})
}
func main() {
	origin := os.Getenv("MUNLOOM_ORIGIN")
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.ForceQuery || strings.Contains(origin, "*") {
		log.Fatal("Invalid exact HTTPS origin")
	}
	upstream, _ := url.Parse("http://gateway:8080")
	snapshots, err := configuredSnapshots(upstream)
	if err != nil {
		log.Fatal(err)
	}
	if snapshots != nil {
		go snapshots.reap(context.Background())
	}
	server := &http.Server{Addr: ":8080", Handler: newHandlerWithSnapshots(origin, upstream, snapshots), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 10 * time.Minute, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32 * 1024}
	cert, key := os.Getenv("EDGE_TLS_CERT"), os.Getenv("EDGE_TLS_KEY")
	if (cert == "") != (key == "") {
		log.Fatal("Both TLS files required")
	}
	if cert != "" {
		err = server.ListenAndServeTLS(cert, key)
	} else {
		err = server.ListenAndServe()
	}
	log.Fatal(fmt.Errorf("Gateway listener: %w", err))
}
