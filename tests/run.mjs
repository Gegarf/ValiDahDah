import { spawn } from "node:child_process";
import { mkdtemp, rm, mkdir, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
const work = await mkdtemp(join(tmpdir(), "validahdah-test-"));
const probe = createServer();
probe.listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise((r) => probe.close(r));
const base = "http://127.0.0.1:" + port;
const env = {
  ...process.env,
  PORT: String(port),
  HOST: "127.0.0.1",
  PUBLIC_URL: base,
  DATA_DIR: join(work, "data"),
  ADMIN_PASSWORD: "Admin-Test-2026!",
  SECURE_COOKIE: "0",
  UPDATE_ENABLED: "1",
  SMTP_HOST: "",
  UPDATE_STATUS_PATH: join(work, "status.json"),
  BACKUP_ENABLED: "1",
  BACKUP_DIR: join(work, "backups"),
  TEST_URL: base,
  TEST_FIXTURE: join(work, "fixture.json"),
  TEST_ARTIFACTS: process.env.TEST_ARTIFACTS || work,
  LOG_LEVEL: "warn",
};
const binary = resolve("bin/validahdah");
await mkdir(env.BACKUP_DIR);
const server = spawn(binary, [], {
  env,
  stdio: "inherit",
});
try {
  let ready = false;
  for (let i = 0; i < 80; i++) {
    if (server.exitCode !== null) break;
    try {
      ready = (await fetch(base + "/health")).ok;
      if (ready) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(ready, "Le serveur doit démarrer");
  const run = async (file) => {
    const p = spawn(process.execPath, [file], { env, stdio: "inherit" });
    const [code] = await once(p, "exit");
    assert.equal(code, 0, file);
  };
  await run("tests/smoke.mjs");
  const db = new DatabaseSync(join(work, "data", "validahdah-go.sqlite3"));
  try {
    assert.throws(
      () => db.exec("UPDATE comments SET body='modifié'"),
      /immutable comment/,
    );
    assert.equal(
      db.prepare("SELECT body FROM comments ORDER BY id LIMIT 1").get().body,
      "Modifier cette cloison",
    );
    assert.throws(
      () => db.exec("DELETE FROM comment_revisions"),
      /immutable revision/,
    );
    assert.throws(
      () => db.exec("UPDATE comment_revisions SET body='test'"),
      /immutable revision/,
    );
    assert.throws(() => db.exec("DELETE FROM comments"), /immutable comment/);
    assert.throws(
      () => db.exec("UPDATE decisions SET status='review'"),
      /immutable decision/,
    );
    assert.throws(() => db.exec("DELETE FROM audit"), /immutable audit/);
  } finally {
    db.close();
  }
  console.log("Immutabilité SQLite : OK");
  // Cookie seul : aucune mutation sans jeton CSRF.
  const login = await fetch(base + "/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: env.ADMIN_PASSWORD }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const rejected = await fetch(base + "/api/update", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: "{}",
  });
  assert.equal(rejected.status, 403);
  console.log("Protection CSRF : OK");
  const fixture = JSON.parse(await readFile(env.TEST_FIXTURE, "utf8"));
  const range = await fetch(base + "/api/documents/" + fixture.d.id + "/file", {
    headers: { Cookie: cookie, Range: "bytes=0-7" },
  });
  assert.equal(range.status, 206);
  assert.match(range.headers.get("content-range"), /^bytes 0-7\//);
  assert.equal((await range.arrayBuffer()).byteLength, 8);
  console.log("PDF HTTP Range : OK");
  // Exercise an actual live complete backup and its authenticated download.
  const backupPath = join(env.BACKUP_DIR, "backup-20261220T000000Z.tar.gz");
  const backup = spawn(binary, ["backup", backupPath], {
    env,
    stdio: "inherit",
  });
  assert.equal((await once(backup, "exit"))[0], 0);
  assert.ok((await stat(backupPath)).size > 500);
  const guest = await fetch(
    base + "/api/backups/backup-20261220T000000Z.tar.gz",
  );
  assert.equal(guest.status, 401);
  const downloaded = await fetch(
    base + "/api/backups/backup-20261220T000000Z.tar.gz",
    { headers: { Cookie: cookie } },
  );
  assert.equal(downloaded.status, 200);
  assert.equal(
    (await downloaded.arrayBuffer()).byteLength,
    (await stat(backupPath)).size,
  );
  const listing = await fetch(base + "/api/settings", {
    headers: { Cookie: cookie },
  }).then((r) => r.json());
  assert.equal(listing.backups.length, 1);
  console.log("Sauvegarde complète et téléchargement protégé : OK");
  // Verify old-password check, CSRF, all admin sessions revoked, client unaffected.
  async function signIn(password, slug, name) {
    const res = await fetch(base + "/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password, ...(slug ? { slug, name } : {}) }),
    });
    if (!res.ok) return { status: res.status };
    return {
      status: res.status,
      cookie: res.headers.get("set-cookie").split(";")[0],
      csrf: (await res.json()).csrf,
    };
  }
  async function change(
    session,
    current,
    password,
    confirm = password,
    want = 200,
  ) {
    const res = await fetch(base + "/api/admin/password", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: session.cookie,
        "X-CSRF-Token": session.csrf,
      },
      body: JSON.stringify({
        current_password: current,
        password,
        confirm_password: confirm,
      }),
    });
    assert.equal(res.status, want);
  }
  const admin1 = await signIn(env.ADMIN_PASSWORD);
  const admin2 = await signIn(env.ADMIN_PASSWORD);
  const existingClient = await signIn(
    fixture.clientPassword,
    fixture.p.slug,
    "Client mot de passe test",
  );
  assert.equal(existingClient.status, 200);
  const changed = "Admin-Modifie-2026!";
  await change(existingClient, env.ADMIN_PASSWORD, changed, changed, 403);
  await change(admin1, "faux", changed, changed, 400);
  await change(admin1, env.ADMIN_PASSWORD, changed, "different", 400);
  await change(admin1, env.ADMIN_PASSWORD, changed);
  for (const old of [admin1, admin2])
    assert.equal(
      (await fetch(base + "/api/session", { headers: { Cookie: old.cookie } }))
        .status,
      401,
    );
  assert.equal(
    (
      await fetch(base + "/api/session", {
        headers: { Cookie: existingClient.cookie },
      })
    ).status,
    200,
  );
  assert.equal((await signIn(env.ADMIN_PASSWORD)).status, 401);
  const updated = await signIn(changed);
  assert.equal(updated.status, 200);
  const auditDb = new DatabaseSync(join(work, "data", "validahdah-go.sqlite3"));
  try {
    const audit = auditDb
      .prepare(
        "SELECT action,detail FROM audit WHERE project_id IS NULL ORDER BY id DESC",
      )
      .all();
    assert.ok(
      audit.some((a) => a.action === "Mot de passe administrateur modifié"),
    );
    assert.ok(!JSON.stringify(audit).includes(changed));
  } finally {
    auditDb.close();
  }
  await change(updated, changed, env.ADMIN_PASSWORD);
  console.log(
    "Modification du mot de passe administrateur : OK (ancien mot de passe, confirmation, révocation, accès client préservé)",
  );
  if (process.argv.includes("--browser")) await run("tests/browser.mjs");
} finally {
  if (server.exitCode === null) {
    server.kill("SIGTERM");
    await once(server, "exit");
  }
  await rm(work, { recursive: true, force: true });
}
