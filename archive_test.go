package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestWeeklyArchive(t *testing.T) {
	s := openStore(t.TempDir())
	defer s.db.Close()
	exec := func(sql string) {
		t.Helper()
		if _, err := s.db.Exec(sql); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO records VALUES
 ('settings-false',1,'{"demo":false,"done":3,"archiveDay":1,"archiveTime":"09:30","archiveStart":1767571200000}'),
 ('a',1,'{"demo":false,"s":3,"completedAt":"2026-01-05T08:00","events":[{"text":"original"}]}'),
 ('b',1,'{"demo":false,"s":2,"title":"升级","fields":{"账号":"testuser"},"events":[{"s":2,"date":"2026-01-04","time":"15:00","kind":"note","text":"检查 testuser"}]}'),
 ('c',1,'{"demo":true,"s":3}'),
 ('d',1,'{"demo":false,"s":3,"completedAt":"2026-01-05T10:00"}')`)
	check := func(day, hour, want int) {
		t.Helper()
		if err := s.archiveDue(time.Date(2026, 1, day, hour, 0, 0, 0, time.UTC)); err != nil {
			t.Fatal(err)
		}
		var count int
		if err := s.db.QueryRow("SELECT count(*) FROM records WHERE json_extract(data,'$.archived')").Scan(&count); err != nil || count != want {
			t.Fatal(count, err)
		}
	}
	check(5, 9, 0)
	check(6, 12, 1)
	report := filepath.Join(s.dir, "Reports", "personal", "2026-01-05 0930 自动周报.md")
	data, err := os.ReadFile(report)
	if !strings.Contains(string(data), "检查 [已隐藏]") || strings.Contains(string(data), "testuser") {
		t.Fatal(string(data))
	}
	if err != nil || !strings.Contains(string(data), "完成于 2026-01-05 08:00") || strings.Contains(string(data), "10:00") {
		t.Fatal(string(data), err)
	}
	var old string
	if err := s.db.QueryRow("SELECT json_extract(data,'$.events[1].text') FROM records WHERE id='a'").Scan(&old); err != nil || old != "original" {
		t.Fatal(old, err)
	}
	exec("UPDATE records SET data=json_remove(data,'$.archived') WHERE id='a'")
	check(7, 10, 0)
	check(12, 10, 2)
}
func TestArchiveAI(t *testing.T) {
	for _, mode := range []string{"success", "empty", "failure", "edited"} {
		t.Run(mode, func(t *testing.T) {
			s := openStore(t.TempDir())
			defer s.db.Close()
			path := filepath.Join(s.dir, "Reports", "personal", "2026-01-05 0930 自动周报.md")
			var calls atomic.Int32
			api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				b, _ := io.ReadAll(r.Body)
				if !strings.Contains(string(b), "按影响排序") || !strings.Contains(string(b), "升级任务") || !strings.Contains(string(b), "model-test") || r.Header.Get("x-api-key") != "test-key" {
					t.Error("missing weekly AI settings or draft")
				}
				switch mode {
				case "edited":
					if err := os.WriteFile(path, []byte("手动修改"), 0600); err != nil {
						t.Error(err)
					}
				case "failure":
					w.WriteHeader(503)
					return
				case "empty":
					io.WriteString(w, "{}")
					return
				}
				io.WriteString(w, `{"content":[{"type":"text","text":"AI 周报"}]}`)
			}))
			defer api.Close()
			s.prefs.Enabled = true
			s.prefs.Endpoint = api.URL
			s.prefs.Protocol = "anthropic"
			s.prefs.Model = "model-test"
			s.prefs.Key = "test-key"
			_, err := s.db.Exec(`INSERT INTO records VALUES
 ('settings-false',1,'{"demo":false,"done":3,"weekly":"按影响排序","archiveDay":1,"archiveTime":"09:30","archiveStart":1}'),
 ('a',1,'{"title":"升级任务","demo":false,"s":3,"completedAt":"2026-01-05T08:00","events":[]}')`)
			if err != nil {
				t.Fatal(err)
			}
			for range 2 {
				if err = s.archiveDue(time.Date(2026, 1, 5, 10, 0, 0, 0, time.UTC)); err != nil {
					t.Fatal(err)
				}
			}
			b, err := os.ReadFile(path)
			want := map[string]string{"success": "AI 周报", "edited": "手动修改", "empty": "升级任务", "failure": "升级任务"}[mode]
			if err != nil || calls.Load() != 1 || !strings.Contains(string(b), want) {
				t.Fatal(err, calls.Load(), string(b))
			}
		})
	}
}
