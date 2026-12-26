package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

type weeklyTask struct {
	Title, CompletedAt, Next string
	Type, S                  int
	Progress                 *int
	Fields                   map[string]string
	Events                   []struct {
		Date, Time, Text, Kind string
		S                      int
	}
}

func (s *server) weeklyReport(tx *sql.Tx, p archivePlan, slot time.Time, jobs *[]weeklyJob) error {
	space := map[string]string{"true": "demo", "false": "personal"}[string(p.Demo)]
	if space == "" {
		if json.Unmarshal(p.Demo, &space) != nil || !regexp.MustCompile("^ws-[0-9a-f-]{36}$").MatchString(space) {
			return fmt.Errorf("invalid report workspace")
		}
	}
	rows, err := tx.Query(`SELECT data FROM records WHERE json_extract(data,'$.demo')=json_extract(?,'$') AND json_type(data,'$.demo')=json_type(?)
 AND NOT coalesce(json_extract(data,'$.deleted'),0) AND NOT coalesce(json_extract(data,'$.config'),0)
 AND NOT coalesce(json_extract(data,'$.report'),0) ORDER BY rowid`, string(p.Demo), string(p.Demo))
	if err != nil {
		return err
	}
	defer rows.Close()
	const layout = "2006-01-02T15:04"
	start, end := slot.AddDate(0, 0, -7).Format(layout), slot.Format(layout)
	inside := func(t string) bool { return t > start && t <= end }
	var done, active, plans, redact []string
	for rows.Next() {
		var raw string
		if err = rows.Scan(&raw); err != nil {
			return err
		}
		var t weeklyTask
		if err = json.Unmarshal([]byte(raw), &t); err != nil {
			return err
		}
		for _, key := range []string{"主机 ID", "账号", "资源池", "工单号"} {
			if v := t.Fields[key]; v != "" {
				redact = append(redact, v, "[已隐藏]")
			}
		}
		completed := t.CompletedAt
		var notes []string
		touched := false
		state := t.S
		for i := len(t.Events) - 1; i >= 0; i-- {
			e := t.Events[i]
			when := e.Date + "T" + e.Time
			if when > end || e.Text == "每周自动归档" {
				continue
			}
			state = e.S
			if e.Kind == "state" && e.S == *p.Done && t.CompletedAt == "" {
				completed = when
			}
			if !inside(when) {
				continue
			}
			touched = true
			if e.Kind == "note" && e.Text != "" {
				notes = append(notes, e.Text)
			}
		}
		if t.CompletedAt != "" && t.CompletedAt <= end && t.S == *p.Done {
			state = *p.Done
		}
		finished := state == *p.Done && completed <= end
		if !touched && !(finished && inside(completed)) {
			continue
		}
		label := ""
		if t.Type >= 0 && t.Type < len(p.Categories) {
			label = "【" + p.Categories[t.Type].Name + "】"
		}
		line := "- " + label + t.Title
		if finished && inside(completed) {
			line += "（完成于 " + strings.Replace(completed, "T", " ", 1) + "）"
		} else if state >= 0 && state < len(p.States) && completed <= end {
			line += "（" + p.States[state] + "）"
		}
		if !finished && t.Progress != nil && completed <= end {
			line += fmt.Sprintf(" · 进度 %d%%", *t.Progress)
		}
		for _, n := range notes {
			line += "\n  - " + strings.ReplaceAll(n, "\n", "\n    ")
		}
		if finished {
			done = append(done, line)
		} else {
			active = append(active, line)
			if t.Next != "" {
				plans = append(plans, "- "+t.Title+"："+t.Next)
			}
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	var out strings.Builder
	fmt.Fprintf(&out, "# 周报 %s 至 %s\n", strings.Replace(start, "T", " ", 1), strings.Replace(end, "T", " ", 1))
	section := func(title string, lines []string) {
		if len(lines) > 0 {
			fmt.Fprintf(&out, "\n## %s（%d 项）\n\n%s\n", title, len(lines), strings.Join(lines, "\n"))
		}
	}
	section("已完成", done)
	section("其他工作进展", active)
	section("后续计划", plans)
	if len(done)+len(active) == 0 {
		out.WriteString("\n本周期暂无工作记录。\n")
	}
	dir := filepath.Join(s.dir, "Reports", space)
	if err = os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	// Publish only complete files, without replacing a previously edited report on retry.
	file, err := os.CreateTemp(dir, ".weekly-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	draft := strings.NewReplacer(redact...).Replace(out.String())
	_, err = file.WriteString(draft)
	closeErr := file.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	path := filepath.Join(dir, slot.Format("2006-01-02 1504")+" 自动周报.md")
	err = os.Link(file.Name(), path)
	if err == nil && len(done)+len(active) > 0 {
		*jobs = append(*jobs, weeklyJob{path, draft, p.Weekly})
	}
	if os.IsExist(err) {
		return nil
	}
	return err
}

type weeklyJob struct{ path, draft, prompt string }

func (s *server) generateWeekly(p preferences, job weeklyJob) error {
	result, _, err := generateAI(context.Background(), p, aiInput{Text: job.draft, Report: "周报", Prompt: job.prompt})
	if err != nil {
		return err
	}
	// Don't replace a report edited or moved while the model was responding.
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.prefs.Revision != p.Revision || s.dir != p.Dir {
		return nil
	}
	current, err := os.ReadFile(job.path)
	if err != nil {
		return err
	}
	if string(current) != job.draft {
		return nil
	}
	tmp, err := os.CreateTemp(filepath.Dir(job.path), ".weekly-ai-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.WriteString(result)
	closeErr := tmp.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(tmp.Name(), job.path)
}
