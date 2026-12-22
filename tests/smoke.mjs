import assert from "node:assert/strict";
import fs from "node:fs/promises";
const BASE = process.env.TEST_URL || "http://127.0.0.1:18080";
const adminPassword = process.env.ADMIN_PASSWORD || "Admin-Test-2026!";
const clientEmail = "client@example.com";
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
    async redeem(link, valid = true) {
      const res = await fetch(link, {
        redirect: "manual",
        headers: session ? { Cookie: session } : {},
      });
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("referrer-policy"), "no-referrer");
      assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
      assert.equal(res.headers.get("cache-control"), "no-store");
      if (!valid) {
        assert.equal(res.headers.get("location"), "/projet?access=invalid");
        assert.equal(res.headers.get("set-cookie"), null);
        return;
      }
      assert.match(
        res.headers.get("location"),
        /^\/projet(?:\?document=\d+)?$/,
      );
      const cookies = res.headers.getSetCookie();
      const authCookie = cookies.find((c) => c.startsWith("vali_session="));
      assert.match(authCookie, /HttpOnly/i);
      assert.match(authCookie, /Secure/i);
      assert.match(authCookie, /SameSite=Lax/i);
      session = cookies.map((c) => c.split(";")[0]).join("; ");
      return this.call("/session");
    },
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
      if (/application\/(pdf|zip)/.test(res.headers.get("content-type") || ""))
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
  const templates = await admin.call("/phase-templates");
  assert.equal(templates.length, 7);
  const stamp = Date.now(),
    p = await admin.call("/projects", "POST", {
      name: "Appartement test " + stamp,
      email: clientEmail,
    });
  assert.match(p.link, /\/r\/[A-Za-z0-9_-]{43}$/);
  assert.equal((await admin.call("/projects/" + p.id)).phases.length, 0);
  for (const name of templates)
    await admin.call("/projects/" + p.id + "/phases", "POST", { name });
  const project = await admin.call("/projects/" + p.id);
  assert.equal(project.link, undefined);
  assert.equal(project.token_hash, undefined);
  assert.equal(project.phases.length, 7);
  assert.deepEqual(
    project.phases.map((f) => f.name),
    templates,
  );
  await admin.call("/phases/" + project.phases[0].id, "PATCH", {
    name: "Autre nom",
  });
  assert.equal(
    (await admin.call("/projects/" + p.id)).phases[0].name,
    "Autre nom",
  );
  await admin.call("/phases/" + project.phases[0].id, "PATCH", {
    name: templates[0],
  });
  await admin.call(
    "/projects/" + p.id + "/phases",
    "POST",
    { name: templates[0] },
    409,
  );
  const phase = await admin.call("/projects/" + p.id + "/phases", "POST", {
    name: "Mobilier sur mesure",
    position: 11,
  });
  await admin.call("/phases/" + phase.id, "PATCH", {
    position: 2,
    name: "Mobilier",
  });
  const untitled = new FormData();
  untitled.append(
    "file",
    new Blob([samplePDF()], { type: "application/pdf" }),
    "sans-titre.pdf",
  );
  await admin.call(
    "/phases/" + project.phases[0].id + "/documents",
    "POST",
    untitled,
    400,
  );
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
  await guest.redeem(BASE + "/r/" + "a".repeat(43), false);
  const head = await fetch(p.link, { method: "HEAD", redirect: "manual" });
  assert.equal(head.status, 303);
  assert.equal(head.headers.get("set-cookie"), null);
  const scanner = client();
  await scanner.redeem(p.link);
  const identity = await guest.redeem(p.link + "?document=" + d.id);
  assert.equal(identity.name, clientEmail);
  const gp = await guest.call("/projects/" + p.id);
  assert.equal(gp.name, project.name);
  assert.equal(gp.email, clientEmail);
  assert.equal(gp.phases.length, 1);
  assert.equal(gp.phases[0].documents.length, 1);
  assert.equal(gp.phases[0].documents[0].id, d.id);
  const preview = await admin.call("/projects/" + p.id + "?preview=" + p.id);
  assert.deepEqual(preview, gp);
  const previewDoc = await admin.call(
    "/documents/" + d.id + "?preview=" + p.id,
  );
  assert.equal(previewDoc.id, d.id);
  await admin.call(
    "/documents/" + d.id + "/comments?preview=" + p.id,
    "POST",
    { body: "Aperçu" },
    403,
  );
  await admin.call(
    "/projects/" + p.id + "/export?preview=" + p.id,
    "GET",
    undefined,
    403,
  );
  await guest.call("/documents/" + d.id + "/file");
  await guest.call("/projects", "GET", undefined, 403);
  await guest.call("/settings/smtp", "GET", undefined, 403);
  await admin.call("/settings/smtp", "PATCH", {
    host: "",
    port: "587",
    mode: "starttls",
    user: "test",
    from: "",
    password: "test-secret",
  });
  const smtp = await admin.call("/settings/smtp");
  assert.equal(smtp.has_password, true);
  assert.equal(smtp.password, undefined);
  await guest.call(
    "/settings/smtp/test",
    "POST",
    { email: "studio@example.com" },
    403,
  );
  await admin.call(
    "/settings/smtp/test",
    "POST",
    { email: "studio@example.com" },
    400,
  );
  await guest.call("/phases/" + phase.id, "PATCH", { name: "interdit" }, 403);
  await guest.call("/projects/" + p.id + "/regenerate-link", "POST", {}, 403);
  let otherP = await admin.call("/projects", "POST", {
    name: "Projet privé " + stamp,
    email: "autre@example.com",
  });
  for (const name of ["Réception", "Esquisse"])
    await admin.call("/projects/" + otherP.id + "/phases", "POST", { name });
  const chosen = await admin.call("/projects/" + otherP.id);
  assert.deepEqual(
    chosen.phases.map((f) => f.name),
    ["Réception", "Esquisse"],
  );
  assert.deepEqual(
    chosen.phases.map((f) => f.position),
    [1, 2],
  );
  const added = await admin.call("/projects/" + otherP.id + "/phases", "POST", {
    name: "Avant-projet",
  });
  await admin.call("/phases/" + added.id, "DELETE", {
    confirmation: "SUPPRIMER",
    empty_only: true,
  });
  assert.ok(
    !(await admin.call("/projects/" + otherP.id)).phases.some(
      (f) => f.id === added.id,
    ),
  );
  const replacement = await admin.call(
    "/projects/" + otherP.id + "/phases",
    "POST",
    { name: "Avant-projet" },
  );
  assert.notEqual(replacement.id, added.id);
  await other.redeem(otherP.link);
  await other.call("/documents/" + d.id + "/file", "GET", undefined, 404);
  await other.call("/projects/" + p.id, "GET", undefined, 404);
  await admin.call("/projects/" + otherP.id, "PATCH", {
    email: "autre-nouveau@example.com",
  });
  await other.call("/session", "GET", undefined, 401);
  await other.redeem(otherP.link, false);
  const otherAccess = await admin.call(
    "/projects/" + otherP.id + "/regenerate-link",
    "POST",
    {},
  );
  otherP.link = otherAccess.link;
  await other.redeem(otherP.link);
  assert.equal((await admin.call("/settings")).portal_name, "ValiDahDah");
  await guest.call(
    "/settings/identity",
    "PATCH",
    { studio_name: "Interdit" },
    403,
  );
  await admin.call(
    "/settings/identity",
    "PATCH",
    {
      portal_name: "Nom non enregistré",
      studio_name: "Test identité",
      logo: "non-valide",
    },
    400,
  );
  assert.equal((await admin.call("/settings")).portal_name, "ValiDahDah");
  assert.equal((await admin.call("/settings")).studio_name, "DahDah Studio");
  const logo = await fs.readFile("web/public/assets/dahdahstudio_logo.png");
  await admin.call("/settings/identity", "PATCH", {
    portal_name: "Portail test",
    studio_name: "Organisation test",
    logo: logo.toString("base64"),
  });
  assert.equal(
    (await admin.call("/settings")).studio_name,
    "Organisation test",
  );
  assert.equal((await admin.call("/session")).name, "Organisation test");
  assert.deepEqual(
    Buffer.from(await fetch(BASE + "/logo").then((r) => r.arrayBuffer())),
    logo,
  );
  assert.match(
    (await admin.call("/documents/" + d.id + "/email-preview")).body,
    /Organisation test/,
  );
  await admin.call("/settings/identity", "PATCH", {
    portal_name: "ValiDahDah",
    studio_name: "DahDah Studio",
    logo: "",
  });
  await guest.call(
    "/settings/identity",
    "PATCH",
    { portal_name: "Interdit", studio_name: "DahDah Studio" },
    403,
  );
  await anonymous.call(
    "/settings/identity",
    "PATCH",
    { portal_name: "Interdit", studio_name: "DahDah Studio" },
    401,
  );
  await admin.call(
    "/settings/identity",
    "PATCH",
    { portal_name: "   ", studio_name: "DahDah Studio" },
    400,
  );
  await admin.call(
    "/settings/identity",
    "PATCH",
    { portal_name: "Nom\ninterdit", studio_name: "DahDah Studio" },
    400,
  );
  const customName = "Studio & Plans <2026>";
  await admin.call("/settings/identity", "PATCH", {
    portal_name: customName,
    studio_name: "DahDah Studio",
  });
  assert.equal((await admin.call("/settings")).portal_name, customName);
  const loginHTML = await fetch(BASE + "/projet").then((r) => r.text());
  assert.ok(loginHTML.includes("Studio &amp; Plans &lt;2026&gt;"));
  let comment = await guest.call("/documents/" + d.id + "/comments", "POST", {
    page: 2,
    x: 0.4,
    y: 0.3,
    body: "Modifier cette cloison",
  });
  let doc = await guest.call("/documents/" + d.id);
  assert.equal(doc.comments[0].author, clientEmail);
  assert.ok(doc.comments[0].created_at);
  assert.equal(doc.comments[0].page, 2);
  await guest.call(
    "/documents/" + d.id + "/comments",
    "POST",
    { page: 3, x: 0.2, y: 0.2, body: "Invalide" },
    400,
  );
  const detail = await admin.call("/documents/" + d.id);
  const submit = "/documents/" + d.id + "/decisions";
  const impostor = client();
  await impostor.redeem(p.link);
  const commentPath = "/comments/" + comment.id;
  await impostor.call(commentPath, "PATCH", { body: "Interdit" }, 403);
  await impostor.call(commentPath, "DELETE", undefined, 403);
  await other.call(commentPath, "DELETE", undefined, 404);
  await guest.call(
    "/documents/" + d.id + "/comments",
    "POST",
    { body: "Remarque sans repère" },
    400,
  );
  const secondComment = await guest.call(
    "/documents/" + d.id + "/comments",
    "POST",
    {
      page: 1,
      x: 0.3,
      y: 0.2,
      body: "Remarque sur la première page",
    },
  );
  await guest.call(commentPath, "PATCH", { body: "Cloison corrigée" });
  assert.deepEqual(
    await admin.call("/projects/" + p.id + "/notifications"),
    [],
  );
  for (const kind of ["document", "reminder"])
    await admin.call("/documents/" + d.id + "/notify", "POST", { kind });
  let edited = await guest.call("/documents/" + d.id);
  await guest.call(submit, "POST", {
    status: "submitted",
    version: edited.version,
    note: "Avis global du client",
  });
  const afterApproval = await guest.call("/documents/" + d.id);
  for (const kind of ["document", "reminder"])
    await admin.call("/documents/" + d.id + "/notify", "POST", { kind }, 409);
  await admin.call(
    "/documents/" + d.id + "/email-preview",
    "GET",
    undefined,
    409,
  );
  const cancelled = await admin.call("/projects/" + p.id + "/notifications");
  assert.deepEqual(
    cancelled.map((x) => x.status),
    ["cancelled", "cancelled"],
  );
  await guest.call("/reviews/pending", "GET", undefined, 403);
  const pendingReturn = (await admin.call("/reviews/pending")).find(
    (r) => r.document_id === d.id,
  );
  assert.equal(pendingReturn.client_email, clientEmail);
  await guest.call(
    submit,
    "POST",
    { status: "submitted", version: afterApproval.version },
    409,
  );
  await other.call(
    submit,
    "POST",
    { status: "submitted", version: afterApproval.version },
    404,
  );
  await guest.call(commentPath, "PATCH", { body: "Bloqué" }, 409);
  await guest.call("/comments/" + secondComment.id, "DELETE", undefined, 409);
  await guest.call(
    "/documents/" + d.id + "/comments",
    "POST",
    { body: "Bloqué" },
    409,
  );
  await admin.call("/documents/" + d.id, "PATCH", { locked: false }, 400);
  await admin.call("/documents/" + d.id + "/comments", "POST", {
    body: "Retour en préparation",
  });
  const updated = await guest.call("/documents/" + d.id);
  assert.equal(
    (await admin.call("/reviews/pending")).find((r) => r.document_id === d.id)
      .decision_id,
    pendingReturn.decision_id,
  );
  assert.equal(updated.comments.length, 3);
  assert.equal(updated.comments[0].body, "Cloison corrigée");
  assert.equal(updated.comments[0].page, 2);
  assert.equal(updated.comments[0].x, 0.4);
  assert.equal(updated.comments[1].page, 1);
  assert.equal(updated.comments[1].x, 0.3);
  assert.equal(updated.comments[1].mine, 1);
  assert.equal((await impostor.call("/documents/" + d.id)).comments[1].mine, 0);
  assert.notEqual(updated.version, afterApproval.version);
  await admin.call("/settings/identity", "PATCH", {
    portal_name: "ValiDahDah",
    studio_name: "DahDah Studio",
  });
  await admin.call(
    submit,
    "POST",
    { status: "acknowledged", version: afterApproval.version },
    409,
  );
  await guest.call(
    submit,
    "POST",
    { status: "submitted", version: updated.version },
    409,
  );
  await guest.call(
    submit,
    "POST",
    { status: "acknowledged", version: updated.version },
    409,
  );
  await admin.call(submit, "POST", {
    status: "acknowledged",
    version: updated.version,
    note: "Nous préparons la prochaine version.",
  });
  const locked = await guest.call("/documents/" + d.id);
  assert.ok(
    !(await admin.call("/reviews/pending")).some((r) => r.document_id === d.id),
  );
  assert.equal(locked.locked, 1);
  assert.equal(locked.decisions[0].status, "acknowledged");
  assert.equal(locked.decisions[1].note, "Avis global du client");
  await admin.call(
    submit,
    "POST",
    {
      status: "acknowledged",
      version: locked.version,
      note: "Deuxième validation",
    },
    409,
  );
  assert.equal(
    (await admin.call("/documents/" + d.id)).decisions.length,
    locked.decisions.length,
  );
  assert.equal(
    locked.decisions[0].note,
    "Nous préparons la prochaine version.",
  );
  assert.equal(
    (await guest.call("/projects/" + p.id)).phases[0].documents[0].locked,
    1,
  );
  await guest.call(
    "/documents/" + d.id + "/comments",
    "POST",
    { page: 1, x: 0.1, y: 0.1, body: "Bloqué" },
    409,
  );
  await guest.call(commentPath, "PATCH", { body: "Bloqué" }, 409);
  await guest.call("/comments/" + secondComment.id, "DELETE", undefined, 409);
  await guest.call(submit, "POST", { status: "submitted" }, 409);
  await guest.call(
    submit,
    "POST",
    { status: "cancelled", version: locked.version },
    409,
  );
  const adminComment = locked.comments.find((c) => c.role === "admin");
  await admin.call(
    "/documents/" + d.id + "/comments",
    "POST",
    { body: "Bloqué" },
    409,
  );
  await admin.call(
    "/comments/" + adminComment.id,
    "PATCH",
    { body: "Bloqué" },
    409,
  );
  await admin.call("/comments/" + adminComment.id, "DELETE", undefined, 409);
  await guest.call("/documents/" + d.id, "PATCH", { locked: false }, 403);
  await admin.call(
    "/documents/" + d.id,
    "PATCH",
    { locked: false, name: "Titre interdit" },
    400,
  );
  await admin.call("/documents/" + d.id, "PATCH", { locked: true }, 400);
  await guest.call(commentPath, "PATCH", { body: "Bloqué" }, 409);
  await admin.call(
    "/comments/" + adminComment.id,
    "PATCH",
    { body: "Bloqué" },
    409,
  );
  doc = await admin.call("/documents/" + d.id);
  assert.equal(doc.locked, 1);
  assert.equal(doc.name, "Plans de rénovation");
  assert.equal(doc.comments[0].body, "Cloison corrigée");
  assert.equal(doc.decisions[0].status, "acknowledged");
  assert.equal(doc.decisions[1].status, "submitted");
  assert.equal(doc.decisions.length, 2);
  const firstAnnotated = Buffer.from(
    await guest.call("/documents/" + d.id + "/annotated"),
  );
  assert.match(firstAnnotated.toString("latin1"), /^%PDF-/);
  await anonymous.call(
    "/documents/" + d.id + "/annotated",
    "GET",
    undefined,
    401,
  );
  await other.call("/documents/" + d.id + "/annotated", "GET", undefined, 404);
  const n = await admin.call("/projects/" + p.id + "/notifications");
  assert.deepEqual(
    n.map((x) => x.kind),
    ["reminder", "document"],
  );
  await guest.call(
    "/documents/" + d.id + "/notify",
    "POST",
    { kind: "document" },
    403,
  );
  const models = await admin.call("/settings/email-templates");
  await admin.call("/settings/email-templates", "PATCH", {
    ...models,
    reminder_subject: "Rappel {document}",
  });
  assert.equal(
    (await admin.call("/settings/email-templates")).reminder_subject,
    "Rappel {document}",
  );
  await admin.call(
    "/documents/" + d.id + "/notify",
    "POST",
    { kind: "reminder" },
    409,
  );
  assert.deepEqual(
    await admin.call("/projects/" + otherP.id + "/notifications"),
    [],
  );
  await guest.call(
    "/projects/" + p.id + "/notifications",
    "GET",
    undefined,
    403,
  );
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
    pending.phases[0].documents.map((d) => d.id).sort((a, b) => a - b),
    [d.id, d2.id],
  );
  await admin.call("/documents/" + d2.id, "PATCH", { locked: true }, 400);
  assert.equal((await admin.call("/documents/" + d2.id)).locked, 0);
  let guest2 = client();
  const extra = await admin.call(
    "/projects/" + p.id + "/share-link",
    "POST",
    {},
  );
  await guest2.redeem(extra.link);
  await admin.call("/projects/" + p.id + "/revoke-access", "POST", {});
  await guest.call("/projects/" + p.id, "GET", undefined, 401);
  await guest2.call("/projects/" + p.id, "GET", undefined, 401);
  await scanner.call("/session", "GET", undefined, 401);
  await guest.redeem(p.link, false);
  await guest2.redeem(extra.link, false);
  assert.equal(extra.link, p.link);
  const reactivated = await admin.call(
    "/projects/" + p.id + "/share-link",
    "POST",
    {},
  );
  assert.notEqual(reactivated.link, p.link);
  assert.equal((await admin.call("/projects/" + p.id)).access_enabled, 1);
  const access = await admin.call(
    "/projects/" + p.id + "/regenerate-link",
    "POST",
    {},
  );
  assert.match(access.link, /\/r\/[A-Za-z0-9_-]{43}$/);
  assert.notEqual(access.link, p.link);
  let relog = client();
  await relog.redeem(p.link, false);
  await relog.redeem(access.link);
  assert.equal((await relog.call("/projects/" + p.id)).id, p.id);
  const adminProject = await admin.call("/projects/" + p.id);
  assert.equal(adminProject.phases.length, 8);
  assert.ok(adminProject.phases[0].documents.some((doc) => doc.id === d.id));

  const pdfForm = () => {
    const data = new FormData();
    data.append("title", "Document test");
    data.append(
      "file",
      new Blob([samplePDF()], { type: "application/pdf" }),
      "nouveau.pdf",
    );
    return data;
  };
  await relog.call("/projects/" + p.id + "/export", "GET", undefined, 403);
  const exported = Buffer.from(
    await admin.call("/projects/" + p.id + "/export"),
  );
  assert.equal(exported.readUInt32LE(0), 0x04034b50);
  assert.ok(exported.includes(Buffer.from("projet.json")));
  assert.ok(exported.includes(Buffer.from("annote.pdf")));

  const disposablePhase = await admin.call(
    "/projects/" + otherP.id + "/phases",
    "POST",
    { name: "Suppression test", position: 1 },
  );
  const uploadDisposable = () =>
    admin.call(
      "/phases/" + disposablePhase.id + "/documents",
      "POST",
      pdfForm(),
    );
  const disposable = await uploadDisposable();
  const disposablePath = "/documents/" + disposable.id;
  await other.call(disposablePath + "/comments", "POST", {
    page: 2,
    x: 0.3,
    y: 0.4,
    body: "Remarque à exporter",
  });
  await other.call(disposablePath + "/decisions", "POST", {
    status: "submitted",
  });
  const annotated = Buffer.from(
    await other.call(disposablePath + "/annotated"),
  );
  assert.match(annotated.toString("latin1"), /^%PDF-/);
  assert.deepEqual(
    Buffer.from(await other.call(disposablePath + "/file")),
    samplePDF(),
  );
  await relog.call(disposablePath + "/annotated", "GET", undefined, 404);
  const nextDisposable = disposable;
  await other.call(
    disposablePath,
    "DELETE",
    { confirmation: "SUPPRIMER" },
    403,
  );
  await admin.call(disposablePath, "DELETE", { confirmation: "" }, 400);
  assert.equal(
    (
      await admin.call("/documents/" + nextDisposable.id, "DELETE", {
        confirmation: "SUPPRIMER",
      })
    ).pending_files,
    0,
  );
  await admin.call(disposablePath, "GET", undefined, 404);
  await admin.call("/documents/" + nextDisposable.id, "GET", undefined, 404);
  await admin.call(disposablePath + "/annotated", "GET", undefined, 404);
  const afterDeletion = await uploadDisposable();
  assert.ok(afterDeletion.id > nextDisposable.id);
  const anotherDocument = await uploadDisposable();
  await other.call(
    "/phases/" + disposablePhase.id,
    "DELETE",
    { confirmation: "SUPPRIMER" },
    403,
  );
  await admin.call(
    "/phases/" + disposablePhase.id,
    "DELETE",
    { confirmation: "" },
    400,
  );
  await admin.call(
    "/phases/" + disposablePhase.id,
    "DELETE",
    { confirmation: "SUPPRIMER", empty_only: true },
    409,
  );
  await admin.call("/documents/" + anotherDocument.id);
  assert.equal(
    (
      await admin.call("/phases/" + disposablePhase.id, "DELETE", {
        confirmation: "SUPPRIMER",
      })
    ).pending_files,
    0,
  );
  assert.ok(
    !(await admin.call("/projects/" + otherP.id)).phases.some(
      (f) => f.id === disposablePhase.id,
    ),
  );
  await admin.call("/documents/" + afterDeletion.id, "GET", undefined, 404);
  await admin.call("/documents/" + anotherDocument.id, "GET", undefined, 404);
  await other.call("/projects/" + otherP.id);
  await other.call(
    "/projects/" + otherP.id,
    "DELETE",
    { confirmation: "SUPPRIMER" },
    403,
  );
  assert.equal(
    (
      await admin.call("/projects/" + otherP.id, "DELETE", {
        confirmation: "SUPPRIMER",
      })
    ).pending_files,
    0,
  );
  await admin.call("/projects/" + otherP.id, "GET", undefined, 404);
  await other.call("/session", "GET", undefined, 401);

  await fs.writeFile(
    process.env.TEST_FIXTURE || "/tmp/validah-fixture.json",
    JSON.stringify({
      p,
      d: d2,
      adminPassword,
      clientLink: access.link,
    }),
  );
  console.log(
    "Tests API : OK (authentification, isolation, phases, PDF 2 pages, verrouillage, commentaires, confirmation unique et verrouillage, notes, masquage client, révocation et régénération des liens, notifications, suppression, mise à jour)",
  );
}
if (process.argv[1]?.endsWith("smoke.mjs")) await run();
