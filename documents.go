package main

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
)

var docLock sync.Mutex

func revision(data []byte) string { return fmt.Sprintf("%x", sha256.Sum256(data)) }
func (s *server) documents(w http.ResponseWriter, r *http.Request) {
	docLock.Lock()
	defer docLock.Unlock()
	var req struct{ Space, Action, Path, Text, Rev string }
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<20)).Decode(&req) != nil || (req.Space != "personal" && req.Space != "demo" && !regexp.MustCompile("^ws-[0-9a-f-]{36}$").MatchString(req.Space)) {
		http.Error(w, "请求无效或文档过大", 400)
		return
	}
	root := filepath.Join(s.dir, "Documents", req.Space)
	reports := filepath.Join(s.dir, "Reports", req.Space)
	legacy := filepath.Join(root, "工作报告")
	if _, e := os.Stat(reports); os.IsNotExist(e) {
		if fail(w, os.MkdirAll(filepath.Dir(reports), 0700)) {
			return
		}
		if st, err := os.Lstat(legacy); err == nil && st.IsDir() {
			if fail(w, os.Rename(legacy, reports)) {
				return
			}
		}
	}
	if fail(w, os.MkdirAll(reports, 0700)) {
		return
	}
	if fail(w, os.MkdirAll(root, 0700)) {
		return
	}
	w.Header().Set("Content-Type", "application/json")
	send := json.NewEncoder(w).Encode
	if req.Action == "list" {
		paths := []string{}
		err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if path == root {
				return nil
			}
			if strings.HasPrefix(d.Name(), ".") {
				if d.IsDir() {
					return fs.SkipDir
				}
				return nil
			}
			rel, _ := filepath.Rel(root, path)
			if d.IsDir() {
				paths = append(paths, rel+"/")
			} else if d.Type().IsRegular() && strings.EqualFold(filepath.Ext(rel), ".md") {
				paths = append(paths, rel)
			}
			return nil
		})
		if fail(w, err) {
			return
		}
		err = filepath.WalkDir(reports, func(path string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if path == reports {
				return nil
			}
			if strings.HasPrefix(d.Name(), ".") {
				if d.IsDir() {
					return fs.SkipDir
				}
				return nil
			}
			rel, _ := filepath.Rel(reports, path)
			if d.IsDir() {
				paths = append(paths, "工作报告/"+rel+"/")
			} else if d.Type().IsRegular() && strings.EqualFold(filepath.Ext(rel), ".md") {
				paths = append(paths, "工作报告/"+rel)
			}
			return nil
		})
		if !fail(w, err) {
			send(map[string]any{"root": root, "paths": paths, "reports": reports})
		}
		return
	}
	if !fs.ValidPath(req.Path) || strings.ContainsAny(req.Path, "\\\x00\r\n") || (req.Action != "mkdir" && !strings.EqualFold(filepath.Ext(req.Path), ".md")) {
		http.Error(w, "无效路径", 400)
		return
	}
	rel := req.Path
	if strings.HasPrefix(rel, "工作报告/") {
		root = reports
		rel = strings.TrimPrefix(rel, "工作报告/")
	}
	path := root
	for _, p := range strings.Split(rel, "/") {
		if strings.HasPrefix(p, ".") {
			http.Error(w, "无效名称", 400)
			return
		}
		path = filepath.Join(path, p)
		info, err := os.Lstat(path)
		if err != nil && !os.IsNotExist(err) {
			fail(w, err)
			return
		}
		if err == nil && !info.IsDir() && !info.Mode().IsRegular() {
			http.Error(w, "仅支持普通文件", 400)
			return
		}
	}
	if req.Action == "mkdir" {
		if !fail(w, os.MkdirAll(path, 0700)) {
			send(true)
		}
		return
	}
	data, err := os.ReadFile(path)
	if err != nil && !os.IsNotExist(err) {
		fail(w, err)
		return
	}
	rev := ""
	if err == nil {
		rev = revision(data)
	}
	switch req.Action {
	case "delete":
		if !strings.HasPrefix(req.Path, "工作报告/") || rev == "" || req.Rev != rev {
			http.Error(w, "报告已变化，请刷新后重试", 409)
			return
		}
		if !fail(w, os.Remove(path)) {
			send(true)
		}
	case "read":
		if rev == "" {
			http.Error(w, "文件不存在，请刷新目录", 404)
			return
		}
		send(map[string]string{"text": string(data), "rev": rev})
	case "write":
		if rev != req.Rev {
			http.Error(w, "文件已存在或被外部修改，请保留编辑内容并重新读取", 409)
			return
		}
		dir := filepath.Dir(path)
		if fail(w, os.MkdirAll(dir, 0700)) {
			return
		}
		f, e := os.CreateTemp(dir, ".saving-")
		if fail(w, e) {
			return
		}
		defer os.Remove(f.Name())
		_, e = f.WriteString(req.Text)
		closeErr := f.Close()
		if fail(w, e) || fail(w, closeErr) || fail(w, os.Rename(f.Name(), path)) {
			return
		}
		send(map[string]string{"rev": revision([]byte(req.Text))})
	default:
		http.Error(w, "无效操作", 400)
	}
}

func (s *server) docImage(w http.ResponseWriter, r *http.Request) {
	docLock.Lock()
	defer docLock.Unlock()
	q := r.URL.Query()
	space, rel := q.Get("space"), q.Get("path")
	if !regexp.MustCompile("^(demo|personal|ws-[0-9a-f-]{36})$").MatchString(space) || !fs.ValidPath(rel) || strings.Contains(rel, "\\") {
		http.Error(w, "路径无效", 400)
		return
	}
	base := "Documents"
	if strings.HasPrefix(rel, "工作报告/") {
		base = "Reports"
		rel = strings.TrimPrefix(rel, "工作报告/")
	}
	dir := filepath.Join(s.dir, base, space, filepath.Dir(rel))
	if actual, err := filepath.EvalSymlinks(dir); err != nil || actual != dir {
		http.Error(w, "目录不可用", 400)
		return
	}
	if r.Method == "GET" {
		path := filepath.Join(dir, filepath.Base(rel))
		if actual, err := filepath.EvalSymlinks(path); err != nil || actual != path || !regexp.MustCompile("(?i)\\.(png|jpe?g|webp|gif)$").MatchString(path) {
			http.NotFound(w, r)
			return
		}
		http.ServeFile(w, r, path)
		return
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 20<<20))
	if err != nil {
		http.Error(w, "图片上限 20 MB", 400)
		return
	}
	ext := map[string]string{"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif"}[http.DetectContentType(data)]
	if ext == "" {
		http.Error(w, "不支持该图片格式", 400)
		return
	}
	name := "image-" + revision(data) + "." + ext
	dst := filepath.Join(dir, name)
	f, e := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e == nil {
		_, e = f.Write(data)
		ce := f.Close()
		if fail(w, e) || fail(w, ce) {
			return
		}
	} else if !os.IsExist(e) {
		fail(w, e)
		return
	}
	fmt.Fprint(w, name)
}
