package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestExportFile(t *testing.T) {
	root := t.TempDir()
	src := filepath.Join(t.TempDir(), "source")
	if err := os.WriteFile(src, []byte("log"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"trace/run.log", "trace/run (1).log"} {
		name, err := exportFile(root, "trace/run.log", src)
		if name != want || err != nil {
			t.Fatal(name, err)
		}
	}
	if _, err := exportFile(root, "../outside", src); err == nil {
		t.Fatal("accepted traversal")
	}
	if err := os.Symlink(t.TempDir(), filepath.Join(root, "alias")); err != nil {
		t.Fatal(err)
	}
	if _, err := exportFile(root, "alias/file", src); err == nil {
		t.Fatal("followed symlink")
	}
}
