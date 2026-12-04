package main

import (
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"syscall"
	"time"
)

// The lock lives on the private mount; it prevents two processes from each
// applying independent quotas to the same directory. It is held for process life.
var snapshotDiskLock *os.File

func lockSnapshotDisk(dir string) (*os.File, error) {
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() || info.Mode().Perm() != 0700 {
		return nil, fmt.Errorf("snapshot mount must be a private 0700 directory")
	}
	st, ok := info.Sys().(*syscall.Stat_t)
	if !ok || st.Uid != uint32(os.Geteuid()) {
		return nil, fmt.Errorf("snapshot mount must belong to edge UID")
	}
	fd, err := syscall.Open(filepath.Join(dir, ".edge.lock"), syscall.O_CREAT|syscall.O_RDWR|syscall.O_NOFOLLOW|syscall.O_CLOEXEC, 0600)
	if err != nil {
		return nil, fmt.Errorf("snapshot mount is not writable")
	}
	f := os.NewFile(uintptr(fd), "snapshot-lock")
	stFile, err := f.Stat()
	if err != nil || !stFile.Mode().IsRegular() || stFile.Mode().Perm() != 0600 {
		f.Close()
		return nil, fmt.Errorf("invalid snapshot lock")
	}
	if err = syscall.Flock(fd, syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		f.Close()
		return nil, fmt.Errorf("snapshot mount is already in use")
	}
	return f, nil
}
func configInt(key string, defaultValue, lo, hi int64) (int64, error) {
	raw := os.Getenv(key)
	if raw == "" {
		return defaultValue, nil
	}
	n, e := strconv.ParseInt(raw, 10, 64)
	if e != nil || n < lo || n > hi {
		return 0, fmt.Errorf("invalid %s", key)
	}
	return n, nil
}
func configuredSnapshots(upstream *url.URL) (*snapshotAPI, error) {
	enabled := os.Getenv("EDGE_SNAPSHOTS")
	if enabled == "" || enabled == "0" {
		return nil, nil
	}
	if enabled != "1" {
		return nil, fmt.Errorf("invalid snapshot enable flag")
	}
	file, e := configInt("EDGE_SNAPSHOT_FILE_MIB", 256, 1, 2048)
	if e != nil {
		return nil, e
	}
	total, e := configInt("EDGE_SNAPSHOT_TOTAL_MIB", 1024, file, 8192)
	if e != nil {
		return nil, e
	}
	if total < file {
		return nil, fmt.Errorf("snapshot total below file limit")
	}
	count, e := configInt("EDGE_SNAPSHOT_COUNT", 8, 1, 32)
	if e != nil {
		return nil, e
	}
	ttl, e := configInt("EDGE_SNAPSHOT_TTL_SECONDS", 900, 60, 3600)
	if e != nil {
		return nil, e
	}
	const dir = "/snapshots"
	lock, e := lockSnapshotDisk(dir)
	if e != nil {
		return nil, e
	}
	pool, e := newSnapshotPool(dir, file<<20, total<<20, int(count))
	if e != nil {
		lock.Close()
		return nil, e
	}
	pool.diskGuard = true
	pool.minFree = 128 << 20
	api, e := newSnapshotAPI(pool, upstream, time.Duration(ttl)*time.Second)
	if e != nil {
		lock.Close()
		return nil, e
	}
	snapshotDiskLock = lock
	return api, nil
}
