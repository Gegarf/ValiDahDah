package main

import (
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var stableVersion = regexp.MustCompile(`^v?([0-9]+)\.([0-9]+)\.([0-9]+)$`)

func newerVersion(remote, current string) bool {
	r, c := stableVersion.FindStringSubmatch(remote), stableVersion.FindStringSubmatch(current)
	if r == nil || c == nil {
		return false
	}
	for i := 1; i <= 3; i++ {
		rv, e := strconv.ParseUint(r[i], 10, 64)
		cv, f := strconv.ParseUint(c[i], 10, 64)
		if e != nil || f != nil {
			return false
		}
		if rv != cv {
			return rv > cv
		}
	}
	return false
}

func (a *App) checkVersion(w http.ResponseWriter, r *http.Request) {
	func() { a.mu.Lock(); defer a.mu.Unlock(); a.admin(r, false) }()
	client := http.Client{Timeout: 5 * time.Second}
	req, err := http.NewRequestWithContext(r.Context(), "GET", "https://api.github.com/repos/Gegarf/Vali/releases/latest", nil)
	must(err)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "Vali/"+version)
	res, err := client.Do(req)
	if err != nil {
		fail(502, "Vérification de la version indisponible.")
	}
	defer res.Body.Close()
	var release struct {
		Tag        string `json:"tag_name"`
		Draft      bool
		Prerelease bool
	}
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 1024*1024)).Decode(&release) != nil || release.Draft || release.Prerelease || !stableVersion.MatchString(release.Tag) {
		fail(502, "Vérification de la version indisponible.")
	}
	respond(w, 200, Row{"latest": strings.TrimPrefix(release.Tag, "v"), "available": newerVersion(release.Tag, version)})
}
