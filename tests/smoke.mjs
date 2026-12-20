import assert from "node:assert/strict";
import fs from "node:fs/promises";
const BASE = process.env.TEST_URL || "http://127.0.0.1:18080";
const adminPassword = process.env.ADMIN_PASSWORD || "Admin-Test-2026!";
const clientPassword = "Client-Test-2026!";
const newClientPassword = "Client-Nouveau-2026!";
export function samplePDF() {
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R >>",
  ];
  const stream = (s) =>
    "<< /Length " + Buffer.byteLength(s) + " >>\nstream\n" + s + "\nendstream";
  objs.push(
    stream(
      "0.4 0.5 0.4 RG 1 w 50 130 495 550 re S 50 400 m 545 400 l S 300 130 m 300 400 l S BT /F1 28 Tf 50 755 Td (PLAN - RDC) Tj ET BT /F1 13 Tf 70 610 Td (SEJOUR) Tj 0 -340 Td (CUISINE) Tj ET",
    ),
  );
  objs.push(
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>",
  );
  objs.push(
    stream(
      "0.4 0.5 0.4 RG 2 w 70 90 700 350 re S 350 90 m 350 440 l S BT /F1 24 Tf 70 510 Td (PLAN - ETAGE) Tj ET",
    ),
  );
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  let pdf = "%PDF-1.4\n",
    offset = [0];
  for (let i = 0; i < objs.length; i++) {
    offset.push(Buffer.byteLength(pdf));
    pdf += i + 1 + " 0 obj\n" + objs[i] + "\nendobj\n";
  }
  let xref = Buffer.byteLength(pdf);
  pdf +=
    "xref\n0 " +
    offset.length +
    "\n0000000000 65535 f \n" +
    offset
      .slice(1)
      .map((n) => String(n).padStart(10, "0") + " 00000 n \n")
      .join("") +
    "trailer\n<< /Size " +
    offset.length +
    " /Root 1 0 R >>\nstartxref\n" +
    xref +
    "\n%%EOF\n";
  return Buffer.from(pdf);
}
function client() {
  let session = "",
    csrf = "";
  return {
    async call(path, method = "GET", body, status = 200) {
      let opt = { method, headers: {} };
      if (session) opt.headers.Cookie = session;
      if (csrf) opt.headers["X-CSRF-Token"] = csrf;
      if (body instanceof FormData) {
        opt.body = body;
      } else if (body !== undefined) {
        opt.headers["Content-Type"] = "application/json";
        opt.body = JSON.stringify(body);
      }
      let res = await fetch(BASE + "/api" + path, opt);
      assert.equal(
        res.status,
        status,
        method +
          " " +
          path +
          " " +
          (res.status !== status ? await res.text() : ""),
      );
      let set = res.headers.get("set-cookie");
      if (set) session = set.split(";")[0];
      if (res.headers.get("content-type")?.includes("application/pdf"))
        return await res.arrayBuffer();
      let result = await res.json().catch(() => ({}));
      if (result.csrf) csrf = result.csrf;
      return result;
    },
  };
}
async function run() {
  const admin = client(),
    guest = client(),
    other = client(),
    anonymous = client();
  await admin.call("/login", "POST", { password: adminPassword });
  const stamp = Date.now(),
    p = await admin.call("/projects", "POST", {
      name: "Appartement test " + stamp,
      client: "Client test",
      email: "client@example.com",
      password: clientPassword,
      default_phases: true,
    });
  const project = await admin.call("/projects/" + p.id);
  assert.equal(project.phases.length, 7);
  const phase = await admin.call("/projects/" + p.id + "/phases", "POST", {
    name: "Mobilier sur mesure",
    position: 11,
  });
  await admin.call("/phases/" + phase.id, "PATCH", {
    position: 2,
    name: "Mobilier",
  });
  let f = new FormData();
  f.append("title", "Plans de rénovation");
  f.append(
    "file",
    new Blob([samplePDF()], { type: "application/pdf" }),
    "plan.pdf",
  );
  const d = await admin.call(
    "/phases/" + project.phases[0].id + "/documents",
    "POST",
    f,
  );
  assert.equal(d.pages, 2);
  await anonymous.call("/documents/" + d.id + "/file", "GET", undefined, 401);
  await guest.call("/login", "POST", {
    slug: p.slug,
    password: clientPassword,
    name: "Camille Test",
  });
  const gp = await guest.call("/projects/" + p.id);
  assert.equal(gp.name, project.name);
  assert.equal(gp.email, undefined);
  assert.equal(gp.phases.length, 1);
  assert.equal(gp.phases[0].documents.length, 1);
  assert.equal(gp.phases[0].documents[0].id, d.id);
  await guest.call("/documents/" + d.id + "/file");
  await guest.call("/projects", "GET", undefined, 403);
  await guest.call("/backups", "POST", {}, 403);
  await admin.call("/backups", "POST", {});
  assert.equal((await admin.call("/settings")).backup_pending, true);
  await guest.call("/phases/" + phase.id, "PATCH", { name: "interdit" }, 403);
  await guest.call(
    "/projects/" + p.id + "/reset-password",
    "POST",
    { password: newClientPassword },
    403,
  );
  let otherP = await admin.call("/projects", "POST", {
    name: "Projet privé " + stamp,
    client: "Autre",
    email: "autre@example.com",
    password: clientPassword,
    default_phases: false,
  });
  await other.call("/login", "POST", {
    slug: otherP.slug,
    password: clientPassword,
    name: "Autre",
  });
  await other.call("/documents/" + d.id + "/file", "GET", undefined, 404);
  await other.call("/projects/" + p.id, "GET", undefined, 404);
  let comment = await guest.call("/documents/" + d.id + "/comments", "POST", {
    page: 2,
    x: 0.4,
    y: 0.3,
    body: "Modifier cette cloison",
  });
  let doc = await guest.call("/documents/" + d.id);
  assert.equal(doc.comments[0].author, "Camille Test");
  assert.ok(doc.comments[0].created_at);
  assert.equal(doc.comments[0].page, 2);
  await guest.call(
    "/comments/" + comment.id + "/resolve",
    "POST",
    { resolved: true },
    403,
  );
  await guest.call(
    "/documents/" + d.id + "/comments",
    "POST",
    { page: 3, x: 0.2, y: 0.2, body: "Invalide" },
    400,
  );
  await guest.call("/documents/" + d.id + "/decisions", "POST", {
    status: "changes",
    note: "Merci de revoir la disposition générale.",
  });
  let reviewed = await guest.call("/projects/" + p.id);
  assert.equal(reviewed.phases.length, 1);
  let detail = await admin.call("/documents/" + d.id);
  assert.equal(
    detail.decisions[0].note,
    "Merci de revoir la disposition générale.",
  );
  const submit = "/documents/" + d.id + "/decisions";
  const impostor = client();
  await impostor.call("/login", "POST", {
    slug: p.slug,
    password: clientPassword,
    name: "Camille Test",
  });
  const changes = [
    { body: "Remarque générale" },
    { id: comment.id, body: "Cloison corrigée" },
  ];
  await impostor.call(
    submit,
    "POST",
    { status: "approved", comments: changes },
    403,
  );
  await guest.call(
    submit,
    "POST",
    { status: "approved", comments: [{ body: "test" }, { body: "" }] },
    400,
  );
  const unchanged = await guest.call("/documents/" + d.id);
  assert.equal(unchanged.comments.length, 1);
  assert.equal(unchanged.decisions.length, 1);
  await guest.call(submit, "POST", {
    status: "approved",
    version: detail.version,
    comments: changes,
  });
  const updated = await guest.call("/documents/" + d.id);
  assert.equal(updated.comments[0].body, "Cloison corrigée");
  assert.equal(updated.comments[0].page, 2);
  assert.equal(updated.comments[0].x, 0.4);
  assert.equal(updated.comments[1].page, 0);
  assert.equal(updated.comments[1].x, undefined);
  assert.equal(updated.comments[1].mine, 1);
  assert.equal((await impostor.call("/documents/" + d.id)).comments[1].mine, 0);
  assert.equal((await guest.call("/projects/" + p.id)).phases.length, 1);
  await admin.call(
    "/documents/" + d.id,
    "PATCH",
    { locked: true, version: detail.version },
    409,
  );
  await guest.call(
    submit,
    "POST",
    { status: "approved", version: detail.version, comments: changes },
    409,
  );
  await admin.call("/documents/" + d.id, "PATCH", { locked: true });
  await guest.call(
    "/documents/" + d.id + "/comments",
    "POST",
    { page: 1, x: 0.1, y: 0.1, body: "Bloqué" },
    409,
  );
  await guest.call(
    "/documents/" + d.id + "/decisions",
    "POST",
    { status: "changes" },
    409,
  );
  await guest.call(
    submit,
    "POST",
    { status: "changes", comments: changes },
    409,
  );
  await admin.call("/documents/" + d.id + "/comments", "POST", {
    page: 1,
    x: 0.2,
    y: 0.15,
    body: "Remarque du studio",
  });
  await admin.call("/comments/" + comment.id + "/resolve", "POST", {
    resolved: true,
  });
  doc = await admin.call("/documents/" + d.id);
  assert.equal(doc.comments[0].body, "Cloison corrigée");
  assert.equal(doc.comments[0].resolved, 1);
  assert.equal(doc.decisions[0].status, "approved");
  assert.equal(doc.decisions.length, 2);
  assert.equal(doc.decisions[1].status, "changes");
  let n = await admin.call("/notifications");
  assert.ok(n.some((x) => x.document_id === d.id && x.status === "pending"));
  await admin.call("/documents/" + d.id, "PATCH", { locked: false });
  await admin.call("/documents/" + d.id, "PATCH", { archived: true });
  await guest.call("/documents/" + d.id, "GET", undefined, 404);
  await admin.call("/documents/" + d.id, "PATCH", { archived: false });
  await admin.call("/documents/" + d.id, "PATCH", { locked: true });
  await admin.call("/projects/" + p.id + "/history");
  await guest.call("/update/check", "POST", {}, 403);
  await admin.call("/update/check", "POST", {});
  let serverSettings = await admin.call("/settings");
  assert.equal(serverSettings.check_pending, true);
  await admin.call("/update", "POST", {});
  serverSettings = await admin.call("/settings");
  assert.equal(serverSettings.update_pending, true);
  let second = new FormData();
  second.append("title", "Plans à réviser");
  second.append(
    "file",
    new Blob([samplePDF()], { type: "application/pdf" }),
    "plan2.pdf",
  );
  let d2 = await admin.call(
    "/phases/" + project.phases[0].id + "/documents",
    "POST",
    second,
  );
  let pending = await guest.call("/projects/" + p.id);
  assert.equal(pending.phases.length, 1);
  assert.deepEqual(
    pending.phases[0].documents.map((d) => d.id),
    [d2.id],
  );
  await admin.call("/documents/" + d2.id, "PATCH", { locked: true });
  assert.equal((await guest.call("/projects/" + p.id)).phases.length, 0);
  await admin.call("/documents/" + d2.id, "PATCH", { locked: false });
  assert.equal((await guest.call("/projects/" + p.id)).phases.length, 1);
  await admin.call("/documents/" + d2.id, "PATCH", { archived: true });
  assert.equal((await guest.call("/projects/" + p.id)).phases.length, 0);
  await admin.call("/documents/" + d2.id, "PATCH", { archived: false });
  assert.equal((await guest.call("/projects/" + p.id)).phases.length, 1);
  let guest2 = client();
  await guest2.call("/login", "POST", {
    slug: p.slug,
    password: clientPassword,
    name: "Autre client",
  });
  await admin.call(
    "/projects/" + p.id + "/reset-password",
    "POST",
    { password: "court" },
    400,
  );
  assert.equal((await guest.call("/projects/" + p.id)).phases.length, 1);
  await admin.call("/projects/" + p.id + "/reset-password", "POST", {
    password: newClientPassword,
  });
  await guest.call("/projects/" + p.id, "GET", undefined, 401);
  await guest2.call("/projects/" + p.id, "GET", undefined, 401);
  let relog = client();
  await relog.call(
    "/login",
    "POST",
    { slug: p.slug, password: clientPassword, name: "Camille Test" },
    401,
  );
  await relog.call("/login", "POST", {
    slug: p.slug,
    password: newClientPassword,
    name: "Camille Test",
  });
  assert.equal((await relog.call("/projects/" + p.id)).slug, p.slug);
  let history = await admin.call("/projects/" + p.id + "/history");
  assert.ok(
    history.some((x) => x.action === "Mot de passe client réinitialisé"),
  );
  assert.ok(!JSON.stringify(history).includes(newClientPassword));
  const adminProject = await admin.call("/projects/" + p.id);
  assert.equal(adminProject.phases.length, 8);
  assert.ok(adminProject.phases[0].documents.some((doc) => doc.id === d.id));

  await fs.writeFile(
    process.env.TEST_FIXTURE || "/tmp/validah-fixture.json",
    JSON.stringify({
      p,
      d: d2,
      adminPassword,
      clientPassword: newClientPassword,
    }),
  );
  console.log(
    "Tests API : OK (authentification, isolation, phases, PDF 2 pages, verrouillage, commentaires, décisions et réouverture, notes, masquage client, réinitialisation sécurisée du mot de passe, notifications, archive, mise à jour)",
  );
}
if (process.argv[1]?.endsWith("smoke.mjs")) await run();
