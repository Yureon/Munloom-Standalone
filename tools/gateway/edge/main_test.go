package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const origin = "https://app.invalid"
const path = "/books/%ED%95%9C%EA%B8%80%20%23%25.txt"

func fixture(t *testing.T) (http.Handler, *atomic.Int32) {
	t.Helper()
	calls := new(atomic.Int32)
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Cache-Control", "public, max-age=3600")
		if r.Header.Get("Authorization") != "Basic dTpw" {
			w.Header().Set("WWW-Authenticate", `Basic realm="fixture"`)
			w.WriteHeader(401)
			return
		}
		if r.Header.Get("Accept-Encoding") != "identity" || r.Header.Get("Origin") != "" || r.Header.Get("X-Forwarded-Host") != "" {
			t.Error("untrusted headers forwarded")
		}
		if r.URL.EscapedPath() != path {
			t.Errorf("path changed: %s", r.URL.EscapedPath())
		}
		w.Header().Set("ETag", `"rev"`)
		if r.Header.Get("If-Match") == `"stale"` {
			w.WriteHeader(412)
			return
		}
		if r.Method == "PROPFIND" {
			b, _ := io.ReadAll(r.Body)
			if r.Header.Get("Depth") != "1" || string(b) != "<propfind/>" {
				t.Error("DAV request changed")
			}
			w.WriteHeader(207)
			w.Write([]byte("xml"))
			return
		}
		if r.Header.Get("Range") == "bytes=1-2" {
			w.Header().Set("Content-Range", "bytes 1-2/4")
			w.WriteHeader(206)
			w.Write([]byte("bc"))
			return
		}
		if r.Method == "HEAD" {
			w.Header().Set("Content-Length", "4")
			return
		}
		w.Write([]byte("abcd"))
	}))
	t.Cleanup(s.Close)
	u, _ := url.Parse(s.URL)
	return newHandler(origin, u), calls
}
func req(h http.Handler, m, o string, extra map[string]string, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(m, path, strings.NewReader(body))
	if o != "" {
		r.Header.Set("Origin", o)
	}
	for k, v := range extra {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}
func TestPreflight(t *testing.T) {
	h, c := fixture(t)
	for _, x := range []struct {
		m, hs, o string
		want     int
	}{{"GET", "authorization, if-match", origin, 204}, {"GET", "authorization, range, if-match", origin, 204}, {"HEAD", "Authorization, If-Match", origin, 204}, {"PROPFIND", "depth, authorization, content-type", origin, 204}, {"PUT", "authorization", origin, 403}, {"GET", "x-forwarded-host", origin, 403}, {"GET", "authorization", "https://evil.invalid", 403}, {"GET", "authorization", "", 403}} {
		w := req(h, "OPTIONS", x.o, map[string]string{"Access-Control-Request-Method": x.m, "Access-Control-Request-Headers": x.hs}, "")
		if w.Code != x.want {
			t.Errorf("%+v: %d", x, w.Code)
		}
		if x.want == 204 && (!strings.Contains(w.Header().Get("Access-Control-Allow-Headers"), "If-Match") || w.Header().Get("Access-Control-Allow-Origin") != origin || w.Body.Len() != 0) {
			t.Error("invalid preflight")
		}
	}
	if c.Load() != 0 {
		t.Fatal("preflight contacted backend")
	}
}
func TestMutationAndOrigin(t *testing.T) {
	h, c := fixture(t)
	for _, m := range []string{"PUT", "DELETE", "COPY", "MOVE", "MKCOL", "PROPPATCH", "LOCK", "UNLOCK", "POST", "PATCH", "TRACE"} {
		if w := req(h, m, origin, map[string]string{"Authorization": "Basic dTpw"}, ""); w.Code != 405 {
			t.Errorf("%s: %d", m, w.Code)
		}
	}
	w := req(h, "GET", "https://evil.invalid", nil, "")
	if w.Code != 403 || w.Header().Get("Access-Control-Allow-Origin") != "" || c.Load() != 0 {
		t.Fatal("rejected request reached backend")
	}
}
func TestReadAndAuth(t *testing.T) {
	h, _ := fixture(t)
	for _, m := range []string{"GET", "HEAD", "OPTIONS", "PROPFIND"} {
		for _, a := range []string{"", "Basic bad"} {
			w := req(h, m, origin, map[string]string{"Authorization": a}, "")
			if w.Code != 401 || w.Header().Get("WWW-Authenticate") == "" {
				t.Errorf("%s bypassed auth", m)
			}
		}
	}
	a := map[string]string{"Authorization": "Basic dTpw", "If-Match": `"rev"`, "X-Forwarded-Host": "evil.invalid"}
	w := req(h, "GET", origin, a, "")
	if w.Code != 200 || w.Body.String() != "abcd" || w.Header().Get("ETag") != `"rev"` || w.Header().Get("Cache-Control") != "private, no-store" || len(w.Header().Values("Access-Control-Allow-Origin")) != 1 || w.Header().Get("Access-Control-Allow-Origin") != origin {
		t.Fatalf("bad GET: %d %v %s", w.Code, w.Header(), w.Body)
	}
	a["Range"] = "bytes=1-2"
	w = req(h, "GET", origin, a, "")
	if w.Code != 206 || w.Body.String() != "bc" || w.Header().Get("Content-Range") != "bytes 1-2/4" {
		t.Fatal("range changed")
	}
	delete(a, "Range")
	a["If-Match"] = `"stale"`
	if req(h, "GET", origin, a, "").Code != 412 {
		t.Fatal("conditional lost")
	}
	a["If-Match"] = `"rev"`
	a["Depth"] = "1"
	if req(h, "PROPFIND", origin, a, "<propfind/>").Code != 207 {
		t.Fatal("PROPFIND failed")
	}
	w = req(h, "HEAD", origin, a, "")
	if w.Code != 200 || w.Header().Get("Content-Length") != "4" || w.Body.Len() != 0 {
		t.Fatal("HEAD changed")
	}
}
func TestAbsoluteTargetAndUnavailable(t *testing.T) {
	h, c := fixture(t)
	r := httptest.NewRequest("GET", "http://other.invalid/", nil)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 400 || c.Load() != 0 {
		t.Fatal("absolute target forwarded")
	}
	s := httptest.NewServer(http.NotFoundHandler())
	u, _ := url.Parse(s.URL)
	s.Close()
	w = req(newHandler(origin, u), "GET", origin, nil, "")
	if w.Code != 502 || w.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatal("upstream error not handled")
	}
}

func TestRetryBeforeResponse(t *testing.T) {
	for _, method := range []string{"GET", "HEAD", "PROPFIND"} {
		t.Run(method, func(t *testing.T) {
			var calls atomic.Int32
			s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != method || r.Header.Get("Authorization") != "Basic dTpw" || r.Header.Get("If-Match") != `"rev"` || r.URL.EscapedPath() != path {
					t.Error("request changed on retry")
				}
				if method == "PROPFIND" {
					b, _ := io.ReadAll(r.Body)
					if string(b) != "<propfind/>" || r.Header.Get("Depth") != "1" {
						t.Error("DAV body changed")
					}
				}
				if calls.Add(1) == 1 {
					w.WriteHeader(503)
					w.Write([]byte("transient"))
					return
				}
				w.Header().Set("ETag", `"rev"`)
				if method == "PROPFIND" {
					w.WriteHeader(207)
				}
				w.Write([]byte("fresh"))
			}))
			defer s.Close()
			u, _ := url.Parse(s.URL)
			body := ""
			if method == "PROPFIND" {
				body = "<propfind/>"
			}
			w := req(newHandler(origin, u), method, origin, map[string]string{"Authorization": "Basic dTpw", "If-Match": `"rev"`, "Depth": "1"}, body)
			expected := 200
			if method == "PROPFIND" {
				expected = 207
			}
			if calls.Load() != 2 || w.Code != expected || w.Header().Get("ETag") != `"rev"` || (method != "HEAD" && w.Body.String() != "fresh") {
				t.Fatalf("retry failed: %d %d %s", calls.Load(), w.Code, w.Body)
			}
		})
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestRetryPolicy(t *testing.T) {
	for _, tc := range []struct {
		method     string
		status     int
		retryAfter string
		want       int
	}{
		{"GET", 401, "", 1}, {"GET", 403, "", 1}, {"GET", 404, "", 1}, {"GET", 412, "", 1}, {"GET", 416, "", 1}, {"GET", 429, "", 1}, {"GET", 503, "5", 1}, {"OPTIONS", 503, "", 1}, {"GET", 503, "", 2}, {"HEAD", 500, "", 2}, {"GET", 200, "", 1},
	} {
		t.Run(fmt.Sprintf("%s-%d-%s", tc.method, tc.status, tc.retryAfter), func(t *testing.T) {
			n := 0
			transport := retryTransport{base: roundTripFunc(func(r *http.Request) (*http.Response, error) {
				n++
				h := http.Header{}
				if tc.retryAfter != "" {
					h.Set("Retry-After", tc.retryAfter)
				}
				return &http.Response{StatusCode: tc.status, Header: h, Body: io.NopCloser(strings.NewReader(""))}, nil
			})}
			r := httptest.NewRequest(tc.method, "/", nil)
			resp, err := transport.RoundTrip(r)
			if err != nil {
				t.Fatal(err)
			}
			resp.Body.Close()
			if n != tc.want || resp.StatusCode != tc.status {
				t.Fatalf("attempts=%d status=%d", n, resp.StatusCode)
			}
		})
	}
}

func TestRetryTransportErrorAndCancellation(t *testing.T) {
	n := 0
	transport := retryTransport{base: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		n++
		if n == 1 {
			return nil, io.ErrUnexpectedEOF
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("ok"))}, nil
	})}
	resp, err := transport.RoundTrip(httptest.NewRequest("GET", "/", nil))
	if err != nil || n != 2 {
		t.Fatalf("transport recovery %d %v", n, err)
	}
	resp.Body.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	n = 0
	transport = retryTransport{delay: time.Second, base: roundTripFunc(func(r *http.Request) (*http.Response, error) { n++; cancel(); return nil, io.ErrUnexpectedEOF })}
	_, err = transport.RoundTrip(httptest.NewRequest("GET", "/", nil).WithContext(ctx))
	if err == nil || n != 1 {
		t.Fatal("cancelled request retried")
	}
}

func TestNoReplayUnknownOrOversizedDAVBody(t *testing.T) {
	for _, size := range []int64{-1, replayLimit + 1} {
		n := 0
		r := httptest.NewRequest("PROPFIND", "/", strings.NewReader("body"))
		r.ContentLength = size
		if err := prepareReplay(r); err != nil || r.GetBody != nil {
			t.Fatal("unexpected replay preparation")
		}
		transport := retryTransport{base: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			n++
			r.Body.Close()
			return &http.Response{StatusCode: 503, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(""))}, nil
		})}
		resp, err := transport.RoundTrip(r)
		if err != nil || n != 1 {
			t.Fatal("non-replayable DAV body retried")
		}
		resp.Body.Close()
	}
}
