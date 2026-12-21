import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { readFile } from "node:fs/promises";
import { samplePDF } from "./smoke.mjs";

const probe = createServer();
probe.listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));

const base = `http://127.0.0.1:${port}`;
const env = {
  ...process.env,
  COMPOSE_PROJECT_NAME: `validahdah-docker-test-${process.pid}`,
  PORT: String(port),
  PUBLIC_URL: base,
  ADMIN_PASSWORD: "",
};
const version = JSON.parse(await readFile("package.json", "utf8")).version;
const password = "Admin-Docker-Test-2026!";
let cookie = "";
let csrf = "";

function compose(...args) {
  execFileSync("docker", ["compose", ...args], { env, stdio: "inherit" });
}

async function api(path, method = "GET", body, expected = 200) {
  const headers = { Cookie: cookie, "X-CSRF-Token": csrf };
  if (body !== undefined && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const response = await fetch(base + "/api" + path, { method, headers, body });
  assert.equal(response.status, expected, path);
  const session = response.headers.get("set-cookie");
  if (session) cookie = session.split(";")[0];
  const result = await response.json();
  if (result.csrf) csrf = result.csrf;
  return result;
}

try {
  compose("up", "-d", "--build", "--wait", "--wait-timeout", "120");
  const health = await fetch(base + "/health");
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("X-ValiDahDah-Version"), version);
  const uid = execFileSync("docker", ["compose", "exec", "-T", "validahdah", "id", "-u"], { env, encoding: "utf8" });
  assert.equal(uid.trim(), "10001");
  assert.equal((await api("/setup")).required, true);
  await api("/setup", "POST", { password, confirm_password: password });
  await api("/login", "POST", { password });
  assert.equal((await api("/settings")).updates_enabled, false);
  await api("/update", "POST", {}, 400);

  const project = await api("/projects", "POST", { name: "Projet Docker", email: "client@example.com" });
  const phase = await api(`/projects/${project.id}/phases`, "POST", { name: "Esquisse" });
  const form = new FormData();
  form.append("title", "Plan Docker");
  form.append("file", new Blob([samplePDF()], { type: "application/pdf" }), "plan.pdf");
  const doc = await api(`/phases/${phase.id}/documents`, "POST", form);
  assert.equal(doc.pages, 2);

  const archive = "backup-docker-test.tar.gz";
  const path = `/var/backups/validahdah-go/${archive}`;
  compose("exec", "-T", "validahdah", "validahdah", "backup", path);
  compose("exec", "-T", "validahdah", "validahdah", "verify-backup", path);
  compose("up", "-d", "--force-recreate", "--wait", "--no-build");
  assert.equal((await api("/setup")).required, false);
  assert.equal((await api(`/projects/${project.id}`)).name, "Projet Docker");
  const pdf = await fetch(`${base}/api/documents/${doc.id}/file`, { headers: { Cookie: cookie } });
  assert.equal(pdf.status, 200);
  assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), samplePDF());

  await api(`/projects/${project.id}`, "PATCH", { name: "Projet modifié", email: "client@example.com" });
  execFileSync("bash", ["deploy/docker-restore.sh", archive], { env, input: "RESTAURER\n", stdio: ["pipe", "inherit", "inherit"] });
  assert.equal((await api(`/projects/${project.id}`)).name, "Projet Docker");
  const share = await api(`/projects/${project.id}/share-link`, "POST", {});
  assert.equal(share.link, project.link);
  console.log("Docker : OK (démarrage, volume persistant, protections, copie technique et restauration)");
} finally {
  compose("down", "--volumes", "--remove-orphans");
}
