package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestDocuments(t *testing.T) {
	dir := t.TempDir()
	s := openStore(dir)
	defer s.db.Close()
	space := "personal"
	call := func(action, path, text, rev string, status int) map[string]any {
		t.Helper()
		raw, _ := json.Marshal(map[string]string{"Action": action, "Path": path, "Space": space, "Text": text, "Rev": rev})
		w := httptest.NewRecorder()
		s.documents(w, httptest.NewRequest("POST", "/api/docs", bytes.NewReader(raw)))
		if w.Code != status {
			t.Fatalf("%d %s", w.Code, w.Body)
		}
		var data map[string]any
		json.Unmarshal(w.Body.Bytes(), &data)
		return data
	}
	legacy := filepath.Join(dir, "Documents", space, "工作报告")
	if err := os.MkdirAll(legacy, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(legacy, "旧周报.md"), []byte("历史记录"), 0600); err != nil {
		t.Fatal(err)
	}
	call("mkdir", "研发", "", "", 200)
	if call("read", "工作报告/旧周报.md", "", "", 200)["text"] != "历史记录" {
		t.Fatal("report migration failed")
	}
	if _, err := os.Stat(filepath.Join(dir, "Reports", space, "旧周报.md")); err != nil {
		t.Fatal(err)
	}
	rev := call("write", "研发/方案.md", "原稿", "", 200)["rev"].(string)
	file := filepath.Join(dir, "Documents", "personal", "研发", "方案.md")
	if err := os.WriteFile(file, []byte("VS Code"), 0600); err != nil {
		t.Fatal(err)
	}
	call("write", "研发/方案.md", "旧版本", rev, 409)
	if call("read", "研发/方案.md", "", "", 200)["text"] != "VS Code" {
		t.Fatal("external change lost")
	}
	call("write", "../outside.md", "x", "", 400)
	call("write", "work.db", "x", "", 400)
	space = "ws-12345678-1234-1234-1234-123456789012"
	call("read", "研发/方案.md", "", "", 404)
	const report = "工作报告/周报.md"
	rev = call("write", report, "工作总结", "", 200)["rev"].(string)
	call("delete", report, "", "stale", 409)
	call("delete", report, "", rev, 200)
	call("read", report, "", "", 404)
}

func TestLocalWorkflow(t *testing.T) {
	const host = "127.0.0.1:8731"
	s := openStore(t.TempDir())
	defer s.db.Close()
	h := s.handler(host)
	call := func(method, path, body string, status int) string {
		t.Helper()
		r := httptest.NewRequest(method, "http://"+host+path, bytes.NewBufferString(body))
		r.Header.Set("Origin", "http://"+host)
		r.Header.Set("X-Stacklog", "1")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body)
		}
		return w.Body.String()
	}
	call("POST", "/api/items", `{"ID":"a","Data":{"title":"工单"}}`, 204)
	update := `{"ID":"a","Version":1,"Data":{"title":"进展"}}`
	call("POST", "/api/items", update, 204)
	call("POST", "/api/items", update, 409)
	var rows []Record
	if json.Unmarshal([]byte(call("GET", "/api/items", "", 200)), &rows) != nil || len(rows) != 1 || rows[0].Version != 2 {
		t.Fatal(rows)
	}
	key := call("POST", "/api/files", "sample", 200)
	if call("POST", "/api/files", "sample", 200) != key || call("GET", "/files/"+key, "", 200) != "sample" {
		t.Fatal("attachment")
	}
	raw := []byte(call("GET", "/backup", "", 200))
	z, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil || len(z.File) != 2 || z.File[0].Name != "work.db" || z.File[1].Name != key {
		t.Fatal("backup", err)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("POST", "http://"+host+"/api/items", nil))
	if w.Code != 403 {
		t.Fatal("origin check")
	}
}
