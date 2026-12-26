package main

import (
	"encoding/json"
	"log"
	"net/http"
	"time"
)

type archivePlan struct {
	Weekly       string
	States       []string
	Categories   []struct{ Name string }
	Demo         json.RawMessage
	Done         *int
	ArchiveDay   int
	ArchiveTime  string
	ArchiveStart int64
}

func (s *server) runArchives() {
	if err := s.archiveDue(time.Now()); err != nil {
		log.Print("weekly archive: ", err)
	}
}

func (s *server) archiveCheck(w http.ResponseWriter, r *http.Request) {
	var stamp string
	if fail(w, s.db.QueryRow("SELECT coalesce(max(slot),'') FROM archive_runs WHERE id=?", r.URL.Query().Get("id")).Scan(&stamp)) {
		return
	}
	json.NewEncoder(w).Encode(stamp)
}

func (s *server) archiveDue(now time.Time) error {
	var jobs []weeklyJob
	s.mu.Lock()
	prefs := s.prefs
	err := s.collectArchives(now, &jobs)
	s.mu.Unlock()
	if err == nil && prefs.Enabled {
		for _, job := range jobs {
			if e := s.generateWeekly(prefs, job); e != nil {
				log.Printf("自动周报 AI 生成失败，保留本地稿：%v", e)
			}
		}
	}
	return err
}
func (s *server) collectArchives(now time.Time, jobs *[]weeklyJob) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.Exec("CREATE TABLE IF NOT EXISTS archive_runs(id TEXT PRIMARY KEY,slot TEXT)"); err != nil {
		return err
	}
	rows, err := tx.Query("SELECT id,data FROM records WHERE id GLOB 'settings-*'")
	if err != nil {
		return err
	}
	defer rows.Close()
	plans := map[string]archivePlan{}
	for rows.Next() {
		var id, raw string
		if err = rows.Scan(&id, &raw); err != nil {
			return err
		}
		var p archivePlan
		if json.Unmarshal([]byte(raw), &p) == nil && p.Done != nil && p.ArchiveStart > 0 && p.ArchiveDay >= 0 && p.ArchiveDay <= 6 {
			plans[id] = p
		}
	}
	if err = rows.Err(); err != nil {
		return err
	}
	for id, p := range plans {
		clock, e := time.Parse("15:04", p.ArchiveTime)
		if e != nil {
			continue
		}
		slot := time.Date(now.Year(), now.Month(), now.Day(), clock.Hour(), clock.Minute(), 0, 0, now.Location()).AddDate(0, 0, -((int(now.Weekday()) - p.ArchiveDay + 7) % 7))
		if slot.After(now) {
			slot = slot.AddDate(0, 0, -7)
		}
		if slot.UnixMilli() < p.ArchiveStart {
			continue
		}
		cutoff := slot.Format("2006-01-02T15:04")
		// Claim and archive in one transaction so a restored task stays visible until next week.
		res, e := tx.Exec("INSERT INTO archive_runs VALUES(?,?) ON CONFLICT(id) DO UPDATE SET slot=excluded.slot WHERE slot<excluded.slot", id, cutoff)
		if e != nil {
			return e
		}
		n, e := res.RowsAffected()
		if e != nil {
			return e
		}
		if n == 0 {
			continue
		}
		if err = s.weeklyReport(tx, p, slot, jobs); err != nil {
			return err
		}
		_, err = tx.Exec(`UPDATE records SET version=version+1,data=json_set(data,'$.archived',json('true'),'$.events',
 json('['||json_object('text','每周自动归档','s',?,'date',?,'time',?,'kind','edit')||CASE WHEN json_array_length(data,'$.events')>0 THEN ','||substr(json_extract(data,'$.events'),2) ELSE ']' END))
 WHERE json_extract(data,'$.demo')=json_extract(?,'$') AND json_type(data,'$.demo')=json_type(?)
 AND json_extract(data,'$.s')=? AND NOT coalesce(json_extract(data,'$.archived'),0)
 AND NOT coalesce(json_extract(data,'$.deleted'),0) AND NOT coalesce(json_extract(data,'$.config'),0)
 AND NOT coalesce(json_extract(data,'$.report'),0)
 AND coalesce(nullif(json_extract(data,'$.completedAt'),''),json_extract(data,'$.events[0].date')||'T'||json_extract(data,'$.events[0].time'),'')<=?`,
			*p.Done, now.Format("2006-01-02"), now.Format("15:04"), string(p.Demo), string(p.Demo), *p.Done, cutoff)
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}
