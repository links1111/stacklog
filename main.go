package main

import (
	"archive/zip"
	"crypto/sha256"
	"database/sql"
	"embed"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"log"
	_ "modernc.org/sqlite"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sync"
	"time"
)

//go:embed web/* node_modules/lucide/dist/umd/lucide.min.js node_modules/markdown-it/dist/markdown-it.min.js node_modules/sortablejs/Sortable.min.js
var assets embed.FS

type server struct {
	mu    sync.RWMutex
	base  string
	prefs preferences
	db    *sql.DB
	dir   string
}
type Record struct {
	ID      string
	Version int
	Data    json.RawMessage
}

func openStore(dir string) *server {
	base := dir
	prefs, e := loadPreferences(base)
	must(e)
	dir = prefs.Dir
	must(os.MkdirAll(dir, 0700))
	db, e := sql.Open("sqlite", filepath.Join(dir, "work.db"))
	must(e)
	db.SetMaxOpenConns(1)
	_, e = db.Exec("CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, version INTEGER, data TEXT)")
	must(e)
	return &server{db: db, dir: dir, base: base, prefs: prefs}
}
func must(e error) {
	if e != nil {
		log.Fatal(e)
	}
}
func fail(w http.ResponseWriter, e error) bool {
	if e != nil {
		log.Print(e)
		http.Error(w, "本地读写失败，请检查磁盘空间和文件大小", 500)
		return true
	}
	return false
}
func (s *server) records(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	if r.Method == "GET" {
		rows, e := s.db.Query("SELECT id,version,data FROM records ORDER BY rowid DESC")
		if fail(w, e) {
			return
		}
		defer rows.Close()
		items := []Record{}
		for rows.Next() {
			var x Record
			var data string
			if fail(w, rows.Scan(&x.ID, &x.Version, &data)) {
				return
			}
			x.Data = json.RawMessage(data)
			items = append(items, x)
		}
		if !fail(w, rows.Err()) {
			json.NewEncoder(w).Encode(items)
		}
		return
	}
	var x Record
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<20)).Decode(&x) != nil || x.ID == "" || len(x.Data) == 0 || x.Data[0] != '{' {
		http.Error(w, "记录格式错误或超过 8 MB", 400)
		return
	}
	var res sql.Result
	var e error
	if x.Version == 0 {
		res, e = s.db.Exec("INSERT OR IGNORE INTO records VALUES (?,1,?)", x.ID, string(x.Data))
	} else {
		res, e = s.db.Exec("UPDATE records SET version=version+1,data=? WHERE id=? AND version=?", string(x.Data), x.ID, x.Version)
	}
	if fail(w, e) {
		return
	}
	n, _ := res.RowsAffected()
	if n != 1 {
		http.Error(w, "记录已变动，请保留输入并刷新页面", 409)
		return
	}

	w.WriteHeader(204)
}
func (s *server) upload(w http.ResponseWriter, r *http.Request) {
	f, e := os.CreateTemp(s.dir, "incoming-")
	if fail(w, e) {
		return
	}
	defer os.Remove(f.Name())
	h := sha256.New()
	_, e = io.Copy(io.MultiWriter(f, h), http.MaxBytesReader(w, r.Body, 1<<30))
	closeErr := f.Close()
	if fail(w, e) || fail(w, closeErr) {
		return
	}
	key := fmt.Sprintf("%x", h.Sum(nil))
	if !fail(w, os.Rename(f.Name(), filepath.Join(s.dir, key))) {
		if root := r.URL.Query().Get("dir"); root != "" {
			name, e := exportFile(root, r.URL.Query().Get("name"), filepath.Join(s.dir, key))
			if e != nil {
				http.Error(w, "无法写入首个关联目录，请检查路径及权限", 400)
				return
			}
			json.NewEncoder(w).Encode(map[string]string{"key": key, "name": name})
			return
		}
		fmt.Fprint(w, key)
	}
}

var fileKey = regexp.MustCompile("^[a-f0-9]{64}$")

func (s *server) backup(w http.ResponseWriter, r *http.Request) {
	dir, err := os.MkdirTemp("", "stacklog-")
	if fail(w, err) {
		return
	}
	defer os.RemoveAll(dir)
	dbPath := filepath.Join(dir, "work.db")
	_, err = s.db.Exec("VACUUM INTO ?", dbPath)
	if fail(w, err) {
		return
	}
	files, err := os.ReadDir(s.dir)
	if fail(w, err) {
		return
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", "attachment; filename=stacklog-"+time.Now().Format("20060102-150405")+".zip")
	z := zip.NewWriter(w)
	add := func(path string) error {
		name := filepath.Base(path)
		if path != dbPath {
			name, _ = filepath.Rel(s.dir, path)
		}
		f, err := os.Open(path)
		if err != nil {
			return err
		}
		defer f.Close()
		out, err := z.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Store})
		if err != nil {
			return err
		}
		_, err = io.Copy(out, f)
		return err
	}
	if fail(w, add(dbPath)) {
		return
	}
	for _, entry := range files {
		if fileKey.MatchString(entry.Name()) && entry.Type().IsRegular() && fail(w, add(filepath.Join(s.dir, entry.Name()))) {
			return
		}
	}
	for _, folder := range []string{"Documents", "Reports"} {
		root := filepath.Join(s.dir, folder)
		err = filepath.WalkDir(root, func(path string, d fs.DirEntry, e error) error {
			if os.IsNotExist(e) {
				return nil
			}
			if e != nil {
				return e
			}
			if d.Type().IsRegular() && regexp.MustCompile("(?i)\\.(md|png|jpg|jpeg|gif|webp)$").MatchString(path) {
				return add(path)
			}
			return nil
		})
		if fail(w, err) {
			return
		}
	}
	if err = z.Close(); err != nil {
		log.Print(err)
	}
}
func (s *server) handler(addr string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/settings", s.settings)
	mux.HandleFunc("POST /api/settings", s.settings)
	mux.HandleFunc("POST /api/ai", s.ai)
	mux.HandleFunc("GET /sortable.js", func(w http.ResponseWriter, r *http.Request) {
		b, _ := assets.ReadFile("node_modules/sortablejs/Sortable.min.js")
		w.Header().Set("Content-Type", "text/javascript")
		w.Write(b)
	})
	mux.HandleFunc("GET /api/items", s.records)
	mux.HandleFunc("GET /api/archive-check", s.archiveCheck)
	mux.HandleFunc("POST /api/items", s.records)
	mux.HandleFunc("POST /api/docs", s.documents)
	mux.HandleFunc("GET /api/doc-image", s.docImage)
	mux.HandleFunc("POST /api/doc-image", s.docImage)
	mux.HandleFunc("GET /markdown.js", func(w http.ResponseWriter, r *http.Request) {
		b, _ := assets.ReadFile("node_modules/markdown-it/dist/markdown-it.min.js")
		w.Header().Set("Content-Type", "text/javascript")
		w.Write(b)
	})
	mux.HandleFunc("POST /api/files", s.upload)
	mux.HandleFunc("POST /api/folder", s.folder)
	mux.HandleFunc("GET /backup", s.backup)
	mux.HandleFunc("GET /files/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if !fileKey.MatchString(id) {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", "attachment")
		http.ServeFile(w, r, filepath.Join(s.dir, id))
	})
	web, _ := fs.Sub(assets, "web")
	mux.Handle("/", http.FileServerFS(web))
	mux.HandleFunc("GET /icons.js", func(w http.ResponseWriter, r *http.Request) {
		b, _ := assets.ReadFile("node_modules/lucide/dist/umd/lucide.min.js")
		w.Header().Set("Content-Type", "text/javascript")
		w.Write(b)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != addr || (r.Method != "GET" && (r.Method != "POST" || r.Header.Get("Origin") != "http://"+addr || r.Header.Get("X-Stacklog") != "1")) {
			http.Error(w, "Forbidden", 403)
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
		if r.Method == "POST" && r.URL.Path == "/api/settings" {
			s.mu.Lock()
			defer s.mu.Unlock()
		} else {
			s.mu.RLock()
			defer s.mu.RUnlock()
		}
		mux.ServeHTTP(w, r)
	})
}
func main() {
	home, e := os.UserHomeDir()
	must(e)
	dir := os.Getenv("STACKLOG_DIR")
	if dir == "" {
		dir = filepath.Join(home, "Library", "Application Support", "Stacklog")
	}
	addr := "127.0.0.1:8731"
	if port := os.Getenv("STACKLOG_PORT"); regexp.MustCompile("^[0-9]{1,5}$").MatchString(port) {
		addr = "127.0.0.1:" + port
	}
	s := openStore(dir)
	go func() {
		s.runArchives()
		for range time.Tick(15 * time.Second) {
			s.runArchives()
		}
	}()
	log.Println("http://"+addr, s.dir)
	must((&http.Server{Addr: addr, Handler: s.handler(addr), ReadHeaderTimeout: 10 * time.Second}).ListenAndServe())
}
