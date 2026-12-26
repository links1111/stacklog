package main

import (
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

func folderPath(path string) (string, error) {
	if strings.HasPrefix(path, "~/") {
		home, _ := os.UserHomeDir()
		path = filepath.Join(home, path[2:])
	}
	if !filepath.IsAbs(path) {
		return "", fs.ErrInvalid
	}
	dir, err := filepath.EvalSymlinks(path)
	if err != nil {
		return "", err
	}
	st, err := os.Stat(dir)
	if err != nil || !st.IsDir() {
		return "", fs.ErrInvalid
	}
	return dir, nil
}
func (s *server) folder(w http.ResponseWriter, r *http.Request) {
	var req struct{ Path, Action string }
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384)).Decode(&req) != nil {
		http.Error(w, "请求无效", 400)
		return
	}
	if req.Action == "choose" {
		script := `try
return POSIX path of (choose folder with prompt "选择任务关联目录")
on error number -128
return ""
end try`
		cmd := exec.CommandContext(r.Context(), "/usr/bin/osascript", "-e", script)
		if runtime.GOOS == "windows" {
			cmd = exec.CommandContext(r.Context(), "powershell.exe", "-NoProfile", "-STA", "-Command",
				`[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Windows.Forms; $f=New-Object System.Windows.Forms.FolderBrowserDialog; if($f.ShowDialog() -eq 'OK'){[Console]::Write($f.SelectedPath)}`)
		}
		out, err := cmd.Output()
		if err != nil {
			http.Error(w, "无法打开系统目录选择器，请手动输入路径", 500)
			return
		}
		req.Path = strings.TrimSuffix(string(out), "\n")
		if req.Path == "" {
			w.WriteHeader(http.StatusNoContent)
			return
		}
	}
	dir, e := folderPath(req.Path)
	if e != nil {
		http.Error(w, "目录不存在或不可访问，请填写本机目录的绝对路径", 400)
		return
	}
	if req.Action == "open" {
		cmd := exec.Command("/usr/bin/open", "-a", "Visual Studio Code", dir)
		if runtime.GOOS == "windows" {
			cmd = exec.Command("Code.exe", dir)
			for _, base := range []string{filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs"), os.Getenv("ProgramFiles")} {
				path := filepath.Join(base, "Microsoft VS Code", "Code.exe")
				if _, err := os.Stat(path); err == nil {
					cmd = exec.Command(path, dir)
					break
				}
			}
			if e = cmd.Start(); e == nil {
				go cmd.Wait()
			}
		} else {
			e = cmd.Run()
		}
		if e != nil {
			http.Error(w, "无法打开 Visual Studio Code，请检查是否已安装", 500)
			return
		}
	}
	fmt.Fprint(w, dir)
}
func exportFile(root, name, src string) (string, error) {
	dir, e := folderPath(root)
	if e != nil || !fs.ValidPath(name) || name == "." || strings.Contains(name, "\\") {
		return "", fs.ErrInvalid
	}
	parts := strings.Split(name, "/")
	for _, part := range parts[:len(parts)-1] {
		dir = filepath.Join(dir, part)
		if e = os.Mkdir(dir, 0700); e != nil && !os.IsExist(e) {
			return "", e
		}
		st, e := os.Lstat(dir)
		if e != nil || !st.IsDir() {
			return "", fs.ErrInvalid
		}
	}
	in, e := os.Open(src)
	if e != nil {
		return "", e
	}
	defer in.Close()
	base := filepath.Base(name)
	ext := filepath.Ext(base)
	for i := 0; i < 10000; i++ {
		file := base
		if i > 0 {
			file = fmt.Sprintf("%s (%d)%s", strings.TrimSuffix(base, ext), i, ext)
		}
		dst := filepath.Join(dir, file)
		out, e := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if os.IsExist(e) {
			continue
		}
		if e != nil {
			return "", e
		}
		_, e = io.Copy(out, in)
		closeErr := out.Close()
		if e != nil || closeErr != nil {
			os.Remove(dst)
			return "", fs.ErrInvalid
		}
		parts[len(parts)-1] = file
		return strings.Join(parts, "/"), nil
	}
	return "", fs.ErrExist
}
