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
  BIND_ADDRESS: "",
  IMAGE_TAG: "ci-test",
  PUBLIC_URL: "",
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
  // Le conteneur est recréé durant le test : chaque requête ouvre sa connexion.
  const headers = { Cookie: cookie, "X-CSRF-Token": csrf, Connection: "close" };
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
  const config = JSON.parse(
    execFileSync("docker", ["compose", "config", "--format", "json"], {
      env,
      encoding: "utf8",
    }),
  ).services.validahdah;
  assert.equal(config.ports[0].host_ip, "0.0.0.0");
  assert.equal(config.logging.driver, "json-file");
  assert.equal(config.logging.options["max-size"], "10m");
  assert.equal(config.logging.options["max-file"], "3");
  execFileSync(
    "docker",
    ["build", "-t", "ghcr.io/gegarf/validahdah:ci-test", "."],
    { stdio: "inherit" },
  );
  compose("up", "-d", "--pull", "never", "--wait", "--wait-timeout", "120");
  const health = await fetch(base + "/health", {
    headers: { Connection: "close" },
  });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("X-ValiDahDah-Version"), version);
  const uid = execFileSync(
    "docker",
    ["compose", "exec", "-T", "validahdah", "id", "-u"],
    { env, encoding: "utf8" },
  );
  assert.equal(uid.trim(), "10001");
  assert.equal((await api("/setup")).required, true);
  await api("/setup", "POST", { password, confirm_password: password });
  await api("/login", "POST", { password });
  const settings = await api("/settings");
  assert.equal(settings.updates_enabled, false);
  assert.equal(settings.public_url, base);
  await api("/update", "POST", {}, 400);

  const project = await api("/projects", "POST", {
    name: "Projet Docker",
    email: "client@example.com",
  });
  assert.equal(new URL(project.link).origin, base);
  const phase = await api(`/projects/${project.id}/phases`, "POST", {
    name: "Esquisse",
  });
  const form = new FormData();
  form.append("title", "Plan Docker");
  form.append(
    "file",
    new Blob([samplePDF()], { type: "application/pdf" }),
    "plan.pdf",
  );
  const doc = await api(`/phases/${phase.id}/documents`, "POST", form);
  assert.equal(doc.pages, 2);
  await api(`/documents/${doc.id}/notify`, "POST", { kind: "document" }, 400);

  compose(
    "up",
    "-d",
    "--force-recreate",
    "--pull",
    "never",
    "--wait",
    "--wait-timeout",
    "120",
  );
  assert.equal((await api("/setup")).required, false);
  assert.equal((await api(`/projects/${project.id}`)).name, "Projet Docker");
  const pdf = await fetch(`${base}/api/documents/${doc.id}/file`, {
    headers: { Cookie: cookie, Connection: "close" },
  });
  assert.equal(pdf.status, 200);
  assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), samplePDF());

  const share = await api(`/projects/${project.id}/share-link`, "POST", {});
  assert.equal(share.link, project.link);
  console.log(
    "Docker : OK (démarrage, volume persistant, protections, conservation du lien de partage)",
  );
} finally {
  compose("down", "--volumes", "--remove-orphans");
}
