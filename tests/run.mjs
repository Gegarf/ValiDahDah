import { spawn } from "node:child_process";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
const work = await mkdtemp(join(tmpdir(), "vali-test-"));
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
  TEST_URL: base,
  TEST_FIXTURE: join(work, "fixture.json"),
  TEST_ARTIFACTS: process.env.TEST_ARTIFACTS || work,
};
const binary = resolve("bin/vali");
const server = spawn(binary, [], {
  env: { ...env, ADMIN_PASSWORD: "" },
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
  for (const [asset, source] of [
    ["pdf.min.mjs", "legacy/build/pdf.min.mjs"],
    ["pdf.worker.min.mjs", "legacy/build/pdf.worker.min.mjs"],
    ["LICENSE", "LICENSE"],
    ["cmaps/78-EUC-H.bcmap", "cmaps/78-EUC-H.bcmap"],
    [
      "standard_fonts/LiberationSans-Regular.ttf",
      "standard_fonts/LiberationSans-Regular.ttf",
    ],
    ["wasm/openjpeg.wasm", "wasm/openjpeg.wasm"],
    ["iccs/CGATS001Compat-v2-micro.icc", "iccs/CGATS001Compat-v2-micro.icc"],
  ]) {
    const response = await fetch(`${base}/assets/vendor/pdfjs/${asset}`);
    assert.equal(response.status, 200, asset);
    assert.deepEqual(
      Buffer.from(await response.arrayBuffer()),
      await readFile(join("node_modules/pdfjs-dist", source)),
      asset,
    );
  }
  console.log("Ressources PDF.js embarquées : OK");
  assert.equal(
    (await (await fetch(base + "/api/setup")).json()).required,
    true,
  );
  if (process.argv.includes("--browser")) {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || undefined,
      headless: true,
      args: ["--no-sandbox"],
    });
    try {
      const page = await browser.newPage();
      await page.goto(base);
      await page.locator("input[name=password]").fill(env.ADMIN_PASSWORD);
      await page
        .locator("input[name=confirm_password]")
        .fill(env.ADMIN_PASSWORD);
      await page
        .getByRole("button", { name: "Initialiser le portail" })
        .click();
      await page
        .getByRole("heading", { name: "Personnalisez votre portail." })
        .waitFor();
      await page.reload();
      await page
        .getByRole("heading", { name: "Personnalisez votre portail." })
        .waitFor();
      assert.equal(
        await page.locator("input[name=portal_name]").inputValue(),
        "",
      );
      assert.equal(
        await page.locator("input[name=studio_name]").inputValue(),
        "",
      );
      await page.locator("input[name=portal_name]").fill("Portail initial");
      await page
        .locator("input[name=studio_name]")
        .fill("Organisation initiale");
      await page
        .getByRole("button", { name: "Terminer la configuration" })
        .click();
      await page.getByRole("heading", { name: "Vos projets" }).waitFor();
      await page.reload();
      await page.getByRole("heading", { name: "Vos projets" }).waitFor();
    } finally {
      await browser.close();
    }
  } else {
    const response = await fetch(base + "/api/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: env.ADMIN_PASSWORD,
        confirm_password: env.ADMIN_PASSWORD,
      }),
    });
    assert.equal(response.status, 200);
    const cookie = response.headers.get("set-cookie").split(";")[0];
    const session = await response.json();
    const identity = await fetch(base + "/api/settings/identity", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        "X-CSRF-Token": session.csrf,
      },
      body: JSON.stringify({
        portal_name: "Portail initial",
        studio_name: "Organisation initiale",
      }),
    });
    assert.equal(identity.status, 200);
  }
  assert.equal(
    (await (await fetch(base + "/api/setup")).json()).required,
    false,
  );
  console.log("Initialisation administrateur : OK");
  const run = async (file) => {
    const p = spawn(process.execPath, [file], { env, stdio: "inherit" });
    const [code] = await once(p, "exit");
    assert.equal(code, 0, file);
  };
  await run("tests/smoke.mjs");
  const db = new DatabaseSync(join(work, "data", "vali-go.sqlite3"));
  try {
    assert.throws(
      () => db.exec("UPDATE comments SET page=3"),
      /immutable comment identity/,
    );
    assert.equal(
      db.prepare("SELECT body FROM comments ORDER BY id LIMIT 1").get().body,
      "Cloison corrigée",
    );
    assert.throws(
      () => db.exec("UPDATE decisions SET status='review'"),
      /immutable decision/,
    );
    assert.throws(() => db.exec("DELETE FROM audit"), /immutable audit/);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS n FROM pending_file_deletions").get().n,
      0,
    );
    assert.equal(
      db.prepare("SELECT COUNT(*) AS n FROM purge_guard").get().n,
      0,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    const stored = db
      .prepare("SELECT storage FROM documents ORDER BY storage")
      .all()
      .map((row) => row.storage);
    assert.deepEqual((await readdir(join(work, "data", "pdf"))).sort(), stored);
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
  const rejected = await fetch(base + "/api/settings/import", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: "{}",
  });
  assert.equal(rejected.status, 403);
  const rejectedName = await fetch(base + "/api/settings/identity", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ portal_name: "Interdit", studio_name: "Interdit" }),
  });
  assert.equal(rejectedName.status, 403);
  const rejectedDeletion = await fetch(base + "/api/projects/1", {
    method: "DELETE",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ confirmation: "SUPPRIMER" }),
  });
  assert.equal(rejectedDeletion.status, 403);
  console.log("Protection CSRF : OK");
  const fixture = JSON.parse(await readFile(env.TEST_FIXTURE, "utf8"));
  const documentSummary = async () => {
    const project = await fetch(base + "/api/projects/" + fixture.p.id, {
      headers: { Cookie: cookie },
    }).then((r) => r.json());
    return project.phases
      .flatMap((f) => f.documents)
      .find((d) => d.id === fixture.d.id);
  };
  assert.equal((await documentSummary()).email_sent, 0);
  const before = await fetch(
    base + "/api/documents/" + fixture.d.id + "/email-preview",
    { headers: { Cookie: cookie } },
  ).then((r) => r.json());
  assert.equal(before.kind, "document");
  // Simulate a completed SMTP delivery in the isolated test database.
  const sentDB = new DatabaseSync(join(work, "data", "vali-go.sqlite3"));
  try {
    sentDB
      .prepare(
        "INSERT INTO notifications(project_id,document_id,email,kind,status,created_at,sent_at) VALUES(?,?,?,'document','sent',?,?)",
      )
      .run(
        fixture.p.id,
        fixture.d.id,
        "client@example.com",
        new Date().toISOString(),
        new Date().toISOString(),
      );
  } finally {
    sentDB.close();
  }
  const after = await fetch(
    base + "/api/documents/" + fixture.d.id + "/email-preview",
    { headers: { Cookie: cookie } },
  ).then((r) => r.json());
  assert.equal(after.kind, "reminder");
  assert.equal((await documentSummary()).email_sent, 1);
  console.log("Sélection automatique du modèle de relance : OK");
  const range = await fetch(base + "/api/documents/" + fixture.d.id + "/file", {
    headers: { Cookie: cookie, Range: "bytes=0-7" },
  });
  assert.equal(range.status, 206);
  assert.match(range.headers.get("content-range"), /^bytes 0-7\//);
  assert.equal((await range.arrayBuffer()).byteLength, 8);
  console.log("PDF HTTP Range : OK");
  // Verify old-password check, CSRF, all admin sessions revoked, client unaffected.
  async function signIn(password) {
    const res = await fetch(base + "/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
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
  const redemption = await fetch(fixture.clientLink, { redirect: "manual" });
  assert.equal(redemption.status, 303);
  const clientCookie = redemption.headers
    .getSetCookie()
    .find((c) => c.startsWith("vali_session="))
    .split(";")[0];
  const sessionRes = await fetch(base + "/api/session", {
    headers: { Cookie: clientCookie },
  });
  const existingClient = {
    status: sessionRes.status,
    cookie: clientCookie,
    csrf: (await sessionRes.json()).csrf,
  };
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
  const auditDb = new DatabaseSync(join(work, "data", "vali-go.sqlite3"));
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
  const session = await signIn(env.ADMIN_PASSWORD);
  const headers = {
    Cookie: session.cookie,
    "X-CSRF-Token": session.csrf,
    "X-Vali-Confirmation": "IMPORTER",
  };
  const exported = await fetch(base + "/api/settings/export", { headers });
  assert.equal(exported.status, 200);
  const archive = await exported.arrayBuffer();
  assert.ok(archive.byteLength > 500);
  const invalid = await fetch(base + "/api/settings/import", {
    method: "POST",
    headers,
    body: "invalid",
  });
  assert.equal(invalid.status, 400);
  const imported = await fetch(base + "/api/settings/import", {
    method: "POST",
    headers,
    body: archive,
  });
  assert.equal(imported.status, 200, await imported.text());
  assert.equal((await fetch(base + "/api/session", { headers })).status, 401);
  const restored = await signIn(env.ADMIN_PASSWORD);
  assert.equal(restored.status, 200);
  const restoredPDF = await fetch(
    base + "/api/documents/" + fixture.d.id + "/file",
    { headers: { Cookie: restored.cookie } },
  );
  assert.equal(restoredPDF.status, 200);
  console.log("Export et import complets : OK");
  if (process.argv.includes("--browser")) await run("tests/browser.mjs");
} finally {
  if (server.exitCode === null) {
    server.kill("SIGTERM");
    await once(server, "exit");
  }
  await rm(work, { recursive: true, force: true });
}
