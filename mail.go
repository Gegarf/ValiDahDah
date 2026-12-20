package main

import (
	"context"
	"crypto/tls"
	"fmt"
	"log"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"strings"
	"time"
)

func (a *App) mailWorker(ctx context.Context) {
	if a.cfg.SMTPHost == "" {
		return
	}
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			a.mailTick()
		}
	}
}
func (a *App) mailTick() {
	defer func() {
		if e := recover(); e != nil {
			log.Printf("Erreur file SMTP: %v", e)
		}
	}()
	n := func() Row {
		a.mu.Lock()
		defer a.mu.Unlock()
		return first(a.db, "SELECT n.id,n.email,n.attempts,n.document_id,p.name AS project,d.name AS doc,p.slug FROM notifications n JOIN projects p ON p.id=n.project_id JOIN documents d ON d.id=n.document_id WHERE n.status='pending' AND n.next_attempt<=? ORDER BY n.id LIMIT 1", unix())
	}()
	if n == nil {
		return
	}
	attempts := num(n["attempts"]) + 1
	err := sendMail(a.cfg, n)
	a.mu.Lock()
	defer a.mu.Unlock()
	if err == nil {
		run(a.db, "UPDATE notifications SET status='sent',attempts=?,sent_at=?,last_error='' WHERE id=?", attempts, now(), n["id"])
	} else {
		status := "pending"
		if attempts >= 5 {
			status = "failed"
		}
		run(a.db, "UPDATE notifications SET status=?,attempts=?,last_error=?,next_attempt=? WHERE id=?", status, attempts, "Échec SMTP (vérifier les paramètres et le serveur)", unix()+attempts*300, n["id"])
		log.Print("Envoi SMTP échoué (paramètres ou connexion à vérifier)")
	}
}
func sendMail(c Config, n Row) error {
	from, err := mail.ParseAddress(c.SMTPFrom)
	if err != nil {
		return err
	}
	to, err := mail.ParseAddress(str(n["email"]))
	if err != nil {
		return err
	}
	address := net.JoinHostPort(c.SMTPHost, c.SMTPPort)
	d := net.Dialer{Timeout: 30 * time.Second}
	config := &tls.Config{ServerName: c.SMTPHost, MinVersion: tls.VersionTLS12}
	var conn net.Conn
	if c.SMTPMode == "tls" {
		conn, err = tls.DialWithDialer(&d, "tcp", address, config)
	} else {
		conn, err = d.Dial("tcp", address)
	}
	if err != nil {
		return err
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(60 * time.Second))
	client, err := smtp.NewClient(conn, c.SMTPHost)
	if err != nil {
		return err
	}
	defer client.Close()
	if c.SMTPMode != "tls" {
		if ok, _ := client.Extension("STARTTLS"); !ok {
			return fmt.Errorf("STARTTLS indisponible")
		}
		if err = client.StartTLS(config); err != nil {
			return err
		}
	}
	if c.SMTPUser != "" {
		if err = client.Auth(smtp.PlainAuth("", c.SMTPUser, c.SMTPPassword, c.SMTPHost)); err != nil {
			return err
		}
	}
	if err = client.Mail(from.Address); err != nil {
		return err
	}
	if err = client.Rcpt(to.Address); err != nil {
		return err
	}
	writer, err := client.Data()
	if err != nil {
		return err
	}
	subject := strings.NewReplacer("\r", " ", "\n", " ").Replace("ValiDahDah — Nouveau document : " + str(n["doc"]))
	message := fmt.Sprintf("Bonjour,\r\n\r\nUn nouveau document est disponible pour votre projet « %s » :\r\n%s\r\n\r\nMerci de consulter le PDF, d’inscrire vos remarques directement sur les pages, puis de cliquer sur « Terminer la relecture » pour valider le document ou demander des modifications. Vos remarques seront datées et conservées.\r\n\r\n%s/p/%s?document=%d\r\n\r\nUtilisez le mot de passe communiqué par votre architecte.\r\n\r\nDahDah Studio\r\n", str(n["project"]), str(n["doc"]), c.PublicURL, str(n["slug"]), num(n["document_id"]))
	if _, err = fmt.Fprintf(writer, "From: %s\r\nTo: %s\r\nSubject: %s\r\nDate: %s\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n", from.String(), to.String(), mime.QEncoding.Encode("UTF-8", subject), time.Now().Format(time.RFC1123Z)); err != nil {
		return err
	}
	qp := quotedprintable.NewWriter(writer)
	if _, err = qp.Write([]byte(message)); err != nil {
		return err
	}
	if err = qp.Close(); err != nil {
		return err
	}
	if err = writer.Close(); err != nil {
		return err
	}
	return client.Quit()
}
