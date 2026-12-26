package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestMoveStore(t *testing.T) {
	base := t.TempDir()
	s := openStore(base)
	defer func() { s.db.Close() }()
	doc := "Documents/personal/note.md"
	key := strings.Repeat("a", 64)
	if err := os.MkdirAll(filepath.Join(base, "Documents/personal"), 0700); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{doc, key} {
		if err := os.WriteFile(filepath.Join(base, name), []byte("保留"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.db.Exec("INSERT INTO records VALUES ('a',1,'{}')"); err != nil {
		t.Fatal(err)
	}
	post := func(dir string, code int) {
		raw, _ := json.Marshal(preferences{Dir: dir, Timeout: 20, Key: "private-example"})
		w := httptest.NewRecorder()
		s.settings(w, httptest.NewRequest("POST", "/api/settings", bytes.NewReader(raw)))
		if w.Code != code || strings.Contains(w.Body.String(), "private-example") {
			t.Fatal("settings", w.Code)
		}
	}
	post(base+"/Documents", 400)
	post(filepath.Dir(base), 400)
	dest := t.TempDir()
	post(dest, 200)
	for _, root := range []string{base, dest} {
		for _, name := range []string{doc, key} {
			data, err := os.ReadFile(filepath.Join(root, name))
			if err != nil || string(data) != "保留" {
				t.Fatal(name)
			}
		}
	}
	reopened := openStore(base)
	defer reopened.db.Close()
	var n int
	if reopened.dir != dest || reopened.db.QueryRow("SELECT count(*) FROM records").Scan(&n) != nil || n != 1 {
		t.Fatal("failed to reopen")
	}
}
func TestAI(t *testing.T) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if strings.Contains(string(body), "not-for-test") || !strings.Contains(string(body), "Reply OK") {
			t.Error("unexpected test payload")
		}
		io.WriteString(w, `{"choices":[{"message":{"content":"ok"}}]}`)
	}))
	defer provider.Close()
	s := openStore(t.TempDir())
	defer s.db.Close()
	req := func() *http.Request {
		return httptest.NewRequest("POST", "/api/ai", strings.NewReader(`{"Test":true,"Text":"not-for-test"}`))
	}
	w := httptest.NewRecorder()
	s.ai(w, req())
	if w.Code != 400 {
		t.Fatal("default enabled")
	}
	s.prefs.Enabled = true
	s.prefs.Endpoint = provider.URL
	w = httptest.NewRecorder()
	s.ai(w, req())
	if w.Body.String() != "ok" {
		t.Fatal(w.Body)
	}
}
func TestAnthropicReports(t *testing.T) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/messages" || r.Header.Get("x-api-key") != "sample" || r.Header.Get("anthropic-version") != "2023-06-01" || r.Header.Get("Authorization") != "" {
			t.Error("wrong protocol")
		}
		var body struct {
			System   string
			Max      int `json:"max_tokens"`
			Messages []map[string]string
		}
		if json.NewDecoder(r.Body).Decode(&body) != nil || body.Max == 0 || len(body.Messages) != 1 || !strings.Contains(body.System, body.Messages[0]["content"]) {
			t.Error("wrong body")
		}
		io.WriteString(w, `{"content":[{"type":"text","text":"报告"}]}`)
	}))
	defer provider.Close()
	s := openStore(t.TempDir())
	defer s.db.Close()
	s.prefs = preferences{Enabled: true, Endpoint: provider.URL + "/v1", Protocol: "anthropic", Key: "sample", Timeout: 5}
	for _, title := range []string{"周报", "季度总结", "年度总结"} {
		w := httptest.NewRecorder()
		raw, _ := json.Marshal(map[string]string{"Text": title, "Report": title})
		s.ai(w, httptest.NewRequest("POST", "/api/ai", bytes.NewReader(raw)))
		if w.Body.String() != "报告" {
			t.Fatal(w.Body)
		}
	}
}
