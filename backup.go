package main

import (
	"archive/tar"
	"compress/gzip"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

var backupName = regexp.MustCompile(`^backup-[0-9]{8}T[0-9]{6}Z(-[a-f0-9]{8})?\.tar\.gz$`)

// createBackup snapshots SQLite with VACUUM INTO and archives only the immutable
// original PDFs referenced by that snapshot (including archived documents).
// A partial archive is never published.
func createBackup(dataDir, output string) (err error) {
	defer func() {
		if e := recover(); e != nil {
			err = fmt.Errorf("sauvegarde: %v", e)
		}
	}()
	path := filepath.Join(dataDir, databaseName)
	if _, err = os.Stat(path); err != nil {
		return err
	}
	parent := filepath.Dir(output)
	temp, err := os.MkdirTemp(parent, ".snapshot-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(temp)
	snapshot := filepath.Join(temp, databaseName)
	db := openDB(path)
	defer db.Close()
	// Bind the path as a parameter, so filenames are never SQL expressions.
	run(db, "VACUUM INTO ?", snapshot)
	snap := openDB(snapshot)
	defer snap.Close()
	docs := list(snap, "SELECT storage FROM documents ORDER BY id")
	if _, e := os.Stat(output); !os.IsNotExist(e) {
		return fmt.Errorf("fichier de sauvegarde déjà présent ou inaccessible")
	}
	tempOutput := filepath.Join(temp, "archive.tar.gz")
	file, err := os.OpenFile(tempOutput, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer file.Close()
	gz := gzip.NewWriter(file)
	tw := tar.NewWriter(gz)
	add := func(name, path string) error {
		infoBefore, e := os.Lstat(path)
		if e != nil {
			return e
		}
		if !infoBefore.Mode().IsRegular() {
			return fmt.Errorf("fichier non régulier")
		}
		f, e := os.Open(path)
		if e != nil {
			return e
		}
		defer f.Close()
		info, e := f.Stat()
		if e != nil {
			return e
		}
		if !info.Mode().IsRegular() {
			return fmt.Errorf("fichier non régulier")
		}
		header := &tar.Header{Name: name, Mode: 0600, Size: info.Size(), ModTime: info.ModTime(), Typeflag: tar.TypeReg}
		if e = tw.WriteHeader(header); e != nil {
			return e
		}
		_, e = io.Copy(tw, f)
		return e
	}
	if err = add(databaseName, snapshot); err != nil {
		return err
	}
	for _, d := range docs {
		s := str(d["storage"])
		if !storageName.MatchString(s) {
			return fmt.Errorf("nom PDF invalide")
		}
		if err = add("pdf/"+s, filepath.Join(dataDir, "pdf", s)); err != nil {
			return err
		}
	}
	if err = tw.Close(); err != nil {
		return err
	}
	if err = gz.Close(); err != nil {
		return err
	}
	if err = file.Sync(); err != nil {
		return err
	}
	if err = file.Close(); err != nil {
		return err
	}
	// Link is atomic and refuses to replace an older archive, then temp is removed.
	if err = os.Link(tempOutput, output); err != nil {
		return err
	}
	return nil
}
func (a *App) backups() []Row {
	result := make([]Row, 0)
	if !a.cfg.Backups {
		return result
	}
	entries, err := os.ReadDir(a.cfg.BackupDir)
	if err != nil {
		return result
	}
	for i := len(entries) - 1; i >= 0; i-- {
		entry := entries[i]
		if entry.Type().IsRegular() && backupName.MatchString(entry.Name()) {
			info, err := entry.Info()
			if err == nil {
				result = append(result, Row{"name": entry.Name(), "size": info.Size(), "created_at": info.ModTime().UTC().Format(time.RFC3339)})
			}
		}
	}
	return result
}
