package main

import (
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/joho/godotenv"
)

type Config struct {
	Host, Port, PublicURL, DataDir, AdminPassword, StatusPath string
	SecureCookie, Updates                                     bool
}

func env(k, def string) string {
	if v, ok := os.LookupEnv(k); ok {
		return v
	}
	return def
}
func readConfig() Config {
	_ = godotenv.Load()
	data, err := filepath.Abs(env("DATA_DIR", "data"))
	must(err)
	portValue := env("PORT", "8088")
	publicURL := env("PUBLIC_URL", "http://localhost:"+portValue)
	c := Config{
		Host: env("HOST", "127.0.0.1"), Port: portValue, PublicURL: strings.TrimRight(publicURL, "/"),
		DataDir: data, AdminPassword: env("ADMIN_PASSWORD", ""), SecureCookie: env("SECURE_COOKIE", "0") == "1",
		Updates: env("UPDATE_ENABLED", "0") == "1", StatusPath: env("UPDATE_STATUS_PATH", filepath.Join(data, "update-status.json")),
	}
	port, err := strconv.Atoi(c.Port)
	if err != nil || port < 1 || port > 65535 {
		panic(fmt.Errorf("PORT invalide"))
	}
	if publicURL == "" {
		return c
	}
	u, err := url.Parse(c.PublicURL)
	if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		panic(fmt.Errorf("PUBLIC_URL invalide"))
	}
	if u.Scheme == "https" {
		c.SecureCookie = true
	}
	return c
}

func (c Config) requestURL(r *http.Request) string {
	if c.PublicURL != "" {
		return c.PublicURL
	}
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	return (&url.URL{Scheme: scheme, Host: r.Host}).String()
}
