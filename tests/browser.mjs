import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs/promises";
const BASE = process.env.TEST_URL || "http://127.0.0.1:18080";
const { p, d, adminPassword, clientLink } = JSON.parse(
  await fs.readFile(
    process.env.TEST_FIXTURE || "/tmp/validah-fixture.json",
    "utf8",
  ),
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  headless: true,
  args: ["--no-sandbox"],
});
try {
  const a = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  a.on("pageerror", (e) => console.error("UI erreur:", e.message));
  a.on("console", (m) => {
    if (m.type() === "error") console.error("UI console:", m.text());
  });
  await a.route("**/api/settings/version", (route) =>
    route.fulfill({ json: { latest: "0.9.4", available: true } }),
  );
  await a.goto(BASE);
  await a.locator("input[name=password]").fill(adminPassword);
  await a.getByRole("button", { name: "Accéder" }).click();
  await a.getByRole("heading", { name: "Vos projets" }).waitFor();
  if (await a.locator(".sidebar .nav-btn[data-action=notifications]").count())
    throw Error("Menu Notifications toujours présent");
  await a.screenshot({
    path: (process.env.TEST_ARTIFACTS || "/tmp") + "/validah-dashboard.png",
  });
  await a.getByRole("button", { name: "Nouveau projet", exact: true }).click();
  await a.locator("dialog input[name=name]").fill("Projet navigateur");
  await a
    .locator("dialog input[name=email]")
    .fill("client-interface@example.com");
  await a.getByRole("button", { name: "Créer le projet", exact: true }).click();
  await a
    .getByRole("heading", { name: "Projet navigateur", exact: true })
    .waitFor();
  if (await a.locator("dialog[open]").count())
    throw Error("Le lien s’affiche à la création du projet");
  await a.getByRole("button", { name: "Voir le lien de partage" }).click();
  await a.getByRole("heading", { name: "Partager le projet" }).waitFor();
  const initialLink = await a.locator("#shareUrl").innerText();
  if (!/\/r\/[A-Za-z0-9_-]{43}$/.test(initialLink))
    throw Error("Lien initial incorrect");
  await a.getByRole("button", { name: "Fermer", exact: true }).click();
  if (await a.getByRole("heading", { name: "Réception", exact: true }).count())
    throw Error("Phase non sélectionnée créée");
  await a
    .getByRole("button", { name: "Ajouter une phase", exact: true })
    .click();
  await a.locator('dialog select[name="template"]').selectOption("Réception");
  await a
    .locator("dialog")
    .getByRole("button", { name: "Ajouter", exact: true })
    .click();
  await a.locator(".phase").first().waitFor();
  const reception = a.locator(".phase").filter({
    has: a.getByRole("heading", { name: "Réception", exact: true }),
  });
  await reception.getByRole("button", { name: "Modifier la phase" }).click();
  await a
    .getByRole("button", { name: "Supprimer la phase", exact: true })
    .click();
  await a
    .locator("dialog")
    .getByRole("button", { name: "Supprimer définitivement", exact: true })
    .click();
  await reception.waitFor({ state: "detached" });
  await a
    .getByRole("button", { name: "Ajouter une phase", exact: true })
    .click();
  await a.locator('dialog select[name="template"]').selectOption("Réception");
  await a
    .locator("dialog")
    .getByRole("button", { name: "Ajouter", exact: true })
    .click();
  await reception.waitFor();
  await a
    .getByRole("button", { name: "Ajouter une phase", exact: true })
    .click();
  await a.locator('dialog select[name="template"]').selectOption("Esquisse");
  await a
    .locator("dialog")
    .getByRole("button", { name: "Ajouter", exact: true })
    .click();
  await a.getByRole("button", { name: "Voir le lien de partage" }).click();
  await a
    .getByRole("button", { name: "Régénérer le lien", exact: true })
    .click();
  await a
    .getByRole("heading", { name: "Régénérer le lien de partage" })
    .waitFor();
  await a
    .locator("dialog")
    .getByRole("button", { name: "Régénérer le lien", exact: true })
    .click();
  await a.getByRole("heading", { name: "Partager le projet" }).waitFor();
  const newLink = await a.locator("#shareUrl").innerText();
  if (!/\/r\/[A-Za-z0-9_-]{43}$/.test(newLink) || newLink === initialLink)
    throw Error("Lien régénéré incorrect");
  await a.getByRole("button", { name: "Fermer", exact: true }).click();
  await a
    .getByRole("button", { name: "Verrouiller l’accès", exact: true })
    .click();
  await a
    .getByRole("heading", { name: "Verrouiller l’accès client" })
    .waitFor();
  await a
    .locator("dialog")
    .getByRole("button", { name: "Annuler", exact: true })
    .click();
  await a.getByText("Accès client actif", { exact: true }).waitFor();
  await a
    .getByRole("button", { name: "Verrouiller l’accès", exact: true })
    .click();
  await a
    .locator("dialog")
    .getByRole("button", { name: "Verrouiller l’accès", exact: true })
    .click();
  await a.getByText("Accès client verrouillé", { exact: true }).waitFor();
  await a
    .getByRole("button", { name: "Créer un lien de partage", exact: true })
    .click();
  await a.getByRole("heading", { name: "Partager le projet" }).waitFor();
  if ((await a.locator("#shareUrl").innerText()) === newLink)
    throw Error("Ancien lien réutilisé après révocation");
  await a.getByRole("button", { name: "Fermer", exact: true }).click();
  await a
    .getByRole("button", { name: "Ajouter un PDF", exact: true })
    .first()
    .click();
  await a.locator("dialog input[name=title]").fill("Plan UI");
  const { samplePDF } = await import("./smoke.mjs");
  await a.locator("dialog input[name=file]").setInputFiles({
    name: "plan.pdf",
    mimeType: "application/pdf",
    buffer: samplePDF(),
  });
  await a
    .getByRole("button", { name: "Téléverser le PDF", exact: true })
    .click();
  await a.locator("canvas.page-canvas").waitFor();
  await a
    .locator(".decision-box")
    .getByRole("button", { name: "Valider et verrouiller", exact: true })
    .click();
  await a
    .getByRole("button", { name: "Envoyer et verrouiller", exact: true })
    .click();
  await a.locator("#commentBody").waitFor({ state: "hidden" });
  // Dépôt individuel, aperçu client sans changement de session, prévisualisation d'e-mail.
  await a.getByRole("button", { name: "Retour au projet" }).click();
  for (const name of ["Détail A", "Détail B"]) {
    await a
      .locator(".phase")
      .first()
      .getByRole("button", { name: "Ajouter un PDF" })
      .click();
    await a.locator("dialog input[name=title]").fill(name);
    await a.locator("dialog input[name=file]").setInputFiles({
      name: name + ".pdf",
      mimeType: "application/pdf",
      buffer: samplePDF(),
    });
    await a.getByRole("button", { name: "Téléverser le PDF" }).click();
    await a.locator("canvas.page-canvas").waitFor();
    await a.getByRole("button", { name: "Retour au projet" }).click();
  }
  const previewPromise = a.context().waitForEvent("page");
  await a.getByRole("link", { name: "Aperçu client", exact: true }).click();
  const preview = await previewPromise;
  await preview.getByRole("heading", { name: "Documents partagés" }).waitFor();
  if (
    await preview
      .getByRole("heading", { name: "Esquisse", exact: true })
      .count()
  )
    throw Error("Phase vide visible");
  await preview.locator(".doc-row").filter({ hasText: "Détail A" }).click();
  await preview.locator("canvas.page-canvas").waitFor();
  if (
    (await preview.locator("#commentBody").count()) ||
    (await preview
      .getByRole("button", { name: "Valider la relecture" })
      .count())
  )
    throw Error("L’aperçu permet de modifier la relecture");
  await preview.getByRole("link", { name: "Retour à l’accueil" }).click();
  await preview.getByRole("heading", { name: "Documents partagés" }).waitFor();
  await preview.close();
  await a.locator(".doc-row").filter({ hasText: "Détail A" }).click();
  await a.locator("canvas.page-canvas").waitFor();
  if (await a.getByRole("button", { name: "E-mail", exact: true }).count())
    throw Error("Le lecteur contient encore un bouton E-mail");
  await a.getByRole("button", { name: "Retour au projet" }).click();
  await a
    .locator(".doc-row")
    .filter({ hasText: "Détail A" })
    .getByRole("button", { name: "E-mail", exact: true })
    .click();
  await a
    .locator("#mailPreview strong")
    .filter({ hasText: "Nouveau document" })
    .waitFor();
  await a.locator("dialog select[name=kind]").selectOption("reminder");
  await a
    .locator("#mailPreview strong")
    .filter({ hasText: "Rappel Détail A" })
    .waitFor();
  await a
    .locator("dialog")
    .getByRole("button", { name: "Envoyer", exact: true })
    .click();
  await a.getByText("E-mail mis en file d’envoi.", { exact: true }).waitFor();
  await a.getByRole("button", { name: "Envois d’e-mails" }).click();
  await a.locator("dialog").getByText("Relance ·", { exact: false }).waitFor();
  await a
    .locator("dialog")
    .getByRole("button", { name: "Fermer", exact: true })
    .click();
  await a.getByRole("link", { name: "Retour à l’accueil" }).click();
  await a.locator("#projectFilter").selectOption("client");
  await a.locator(".proj").filter({ hasText: "Projet navigateur" }).waitFor();
  await a.locator("#projectFilter").selectOption("all");
  await a.locator(".proj").filter({ hasText: "Projet navigateur" }).click();
  await a.locator(".doc-row").filter({ hasText: "Plan UI" }).click();
  await a.locator("#commentBody").waitFor({ state: "hidden" });
  await a.goto(BASE);
  await a.locator('.proj[data-id="' + p.id + '"]').click();
  const sentButton = a.locator(
    '.doc-row[data-id="' +
      d.id +
      '"] button[data-action="notify-client"].orange',
  );
  await sentButton.waitFor();
  await a
    .locator('.doc-row[data-id="' + d.id + '"]')
    .getByText("À valider", { exact: true })
    .waitFor();
  console.log("Dépôt individuel, aperçu et aperçu d’e-mail : OK");
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 950 },
  });
  const c = await ctx.newPage();
  c.on("pageerror", (e) => console.error("Client UI erreur:", e.message));
  c.on("console", (m) => {
    if (m.type() === "error") console.error("Client UI console:", m.text());
  });
  await c.goto(clientLink + "?document=" + d.id);
  if (new URL(c.url()).pathname !== "/projet")
    throw Error("Lien client encore visible dans l’URL");
  await c
    .locator("canvas.page-canvas")
    .waitFor({ timeout: 10000 })
    .catch(async (e) => {
      console.error(await c.locator("body").innerText());
      await c.screenshot({
        path:
          (process.env.TEST_ARTIFACTS || "/tmp") + "/validah-browser-error.png",
      });
      throw e;
    });
  await c
    .getByRole("link", { name: "Retour à l’accueil", exact: true })
    .click();
  await c
    .getByRole("heading", { name: "Documents partagés", exact: true })
    .waitFor();
  if (new URL(c.url()).search)
    throw Error("Le retour à l’accueil conserve l’adresse du document");
  await c.locator('.doc-row[data-id="' + d.id + '"]').click();
  await c.locator("canvas.page-canvas").waitFor();
  await c.getByRole("button", { name: "Page suivante" }).click();
  if (await c.getByRole("button", { name: "Options d’affichage" }).count())
    throw Error("Options d’affichage encore visibles");
  if (
    await c
      .getByRole("link", { name: "Télécharger le PDF", exact: true })
      .count()
  )
    throw Error("Le téléchargement de l’original est encore visible");
  await c
    .getByText("Cliquez sur le PDF pour ajouter une remarque.", { exact: true })
    .waitFor();
  if (await c.locator("#commentBody").count())
    throw Error("Commentaire client possible sans repère");
  const divider = c.getByRole("separator", {
    name: "Redimensionner la colonne de discussion",
  });
  async function checkViewerLayout() {
    const layout = await c.locator(".viewer-layout").boundingBox();
    const pdf = await c.locator(".viewer-center").boundingBox();
    const discussion = await c.locator(".comment-pane").boundingBox();
    const separator = await divider.boundingBox();
    const sidebar = await c.locator(".viewer-side").boundingBox();
    if (
      !separator ||
      Math.abs(pdf.x + pdf.width - separator.x) > 1 ||
      Math.abs(separator.x + separator.width - discussion.x) > 1 ||
      Math.abs(discussion.x + discussion.width - layout.x - layout.width) > 1 ||
      Math.abs(pdf.y - discussion.y) > 1 ||
      Math.abs(pdf.height - discussion.height) > 1 ||
      (sidebar && Math.abs(sidebar.x + sidebar.width - pdf.x) > 1)
    )
      throw Error(
        "La discussion doit rester à droite, sur la même ligne que le PDF",
      );
  }
  await checkViewerLayout();
  if (
    !(
      await c.locator('link[rel="stylesheet"]').first().getAttribute("href")
    ).match(/\/assets\/[^/]+-[\w-]+\.css$/)
  )
    throw Error("La feuille de style doit porter une empreinte de compilation");
  const dividerBox = await divider.boundingBox();
  await c.mouse.move(
    dividerBox.x + dividerBox.width / 2,
    dividerBox.y + dividerBox.height / 2,
  );
  await c.mouse.down();
  await c.mouse.move(
    dividerBox.x + dividerBox.width / 2 - 130,
    dividerBox.y + dividerBox.height / 2,
    { steps: 10 },
  );
  await c.mouse.up();
  await checkViewerLayout();
  if (
    (await c
      .locator(".comment-pane")
      .evaluate((el) => Math.round(el.getBoundingClientRect().width))) !== 470
  )
    throw Error("Largeur personnalisée incorrecte");
  await c.locator('canvas[aria-label="Page 2 du document PDF"]').waitFor();
  await c.waitForTimeout(500);
  await c.locator("canvas").click({ position: { x: 120, y: 140 } });
  await c
    .locator("#commentBody")
    .fill("Remarque créée depuis le navigateur sur la deuxième page.");
  const firstPosition = await c
    .locator(".pin.draft")
    .evaluate((el) => el.style.left);
  await c.locator("canvas").click({ position: { x: 200, y: 160 } });
  const secondPosition = await c
    .locator(".pin.draft")
    .evaluate((el) => el.style.left);
  if (firstPosition === secondPosition)
    throw Error("Le repère n’a pas été déplacé");
  if (
    (await c.locator("#commentBody").inputValue()) !==
    "Remarque créée depuis le navigateur sur la deuxième page."
  )
    throw Error("Le texte a été perdu lors du déplacement");
  await c.getByRole("button", { name: "Envoyer", exact: true }).click();
  await c
    .getByText("Remarque créée depuis le navigateur sur la deuxième page.", {
      exact: true,
    })
    .waitFor();
  if (
    (await c
      .locator(".comment-card p")
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize)) !== "14px"
  )
    throw Error("Taille des remarques incorrecte");
  await c.setViewportSize({ width: 768, height: 1024 });
  await checkViewerLayout();
  await c.setViewportSize({ width: 1024, height: 900 });
  await checkViewerLayout();
  await c.setViewportSize({ width: 768, height: 1024 });
  if (
    (await c
      .locator(".comment-pane")
      .evaluate((el) => el.getBoundingClientRect().width)) > 370
  )
    throw Error("La largeur des remarques ne s’adapte pas à la tablette");
  await c.setViewportSize({ width: 390, height: 844 });
  await divider.waitFor({ state: "hidden" });
  if (
    (await c
      .locator(".comment-pane")
      .evaluate((el) => Math.round(el.getBoundingClientRect().width))) !== 390
  )
    throw Error("La colonne doit occuper la largeur disponible sur mobile");

  await c.setViewportSize({ width: 1440, height: 950 });
  await c.locator("canvas").click({ position: { x: 150, y: 120 } });
  await c.locator("#commentBody").fill("Avis sur le dossier");
  await c.getByRole("button", { name: "Envoyer", exact: true }).click();
  await c.getByText("Avis sur le dossier", { exact: true }).waitFor();
  const timeline = c.locator(".comment-list .comment-card p");
  if ((await timeline.last().innerText()) !== "Avis sur le dossier")
    throw Error("Remarque hors de la chronologie");
  await c.locator("#commentBody").waitFor({ state: "hidden" });
  await c.screenshot({
    path: (process.env.TEST_ARTIFACTS || "/tmp") + "/validah-viewer.png",
  });
  await c
    .getByRole("button", { name: "Valider la relecture", exact: true })
    .click();
  await c.locator("dialog textarea[name=note]").fill("Brouillon de validation");
  await c.getByRole("button", { name: "Annuler", exact: true }).click();
  await c.getByRole("button", { name: "Zoom avant", exact: true }).click();
  await c.waitForFunction(
    () => document.querySelector("#zoomVal")?.textContent === "125 %",
  );
  await c.reload();
  await c.locator('canvas[aria-label="Page 2 du document PDF"]').waitFor();
  await c.waitForFunction(
    () => document.querySelector("#zoomVal")?.textContent === "125 %",
  );
  if ((await c.locator("#pageInput").inputValue()) !== "2")
    throw Error("Page perdue au rechargement");
  await c
    .getByRole("button", { name: "Ajuster à la largeur", exact: true })
    .click();
  await c.waitForFunction(
    () => document.querySelector("#zoomVal")?.textContent === "100 %",
  );
  await c.locator(".comment-card").first().waitFor();
  if (
    (await c
      .locator(".comment-pane")
      .evaluate((el) => Math.round(el.getBoundingClientRect().width))) !== 470
  )
    throw Error("Largeur perdue au rechargement");
  if (
    (await c
      .locator(".comment-card p")
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize)) !== "14px"
  )
    throw Error("Taille de commentaire incorrecte au rechargement");
  const remark = c
    .locator(".comment-card")
    .filter({ hasText: "Avis sur le dossier" });
  await remark.getByRole("button", { name: "Modifier" }).click();
  await c.locator("#commentBody").fill("Avis corrigé");
  await c.getByRole("button", { name: "Enregistrer" }).click();
  await c.getByText("Avis corrigé", { exact: true }).waitFor();
  await c.getByRole("button", { name: "Valider la relecture" }).click();
  const clientNote = c.locator("dialog textarea[name=note]");
  if ((await clientNote.inputValue()) !== "")
    throw Error("La validation annulée a conservé le brouillon");
  await clientNote.fill("Avis global lors de la validation.");
  await c.getByRole("button", { name: "Valider définitivement" }).click();
  await c
    .getByText("Avis global lors de la validation.", { exact: true })
    .waitFor();
  await a
    .getByRole("button", { name: "1 retour client", exact: true })
    .waitFor();
  await a.getByRole("button", { name: "1 retour client", exact: true }).click();
  await a.getByRole("button", { name: "Ouvrir la relecture" }).click();
  await a.getByText("Avis corrigé", { exact: true }).waitFor();
  await a
    .getByText("Avis global lors de la validation.", { exact: true })
    .waitFor();
  const download = c.waitForEvent("download");
  await c.getByRole("link", { name: "PDF annoté", exact: true }).click();
  const annotated = await download;
  if (
    !annotated.suggestedFilename().endsWith("-annote.pdf") ||
    !(await fs.readFile(await annotated.path()))
      .subarray(0, 5)
      .equals(Buffer.from("%PDF-"))
  )
    throw Error("Téléchargement du PDF annoté incorrect");
  await c.reload();
  if (await c.getByRole("button", { name: "Valider la relecture" }).count())
    throw Error("Le client peut valider une deuxième fois");
  if (await c.locator("#commentBody").count())
    throw Error("Le client peut commenter après validation");
  await a
    .getByRole("button", { name: "1 retour client", exact: true })
    .waitFor();
  await a.goto(BASE);
  await a.locator('.proj[data-id="' + p.id + '"]').click();
  const target = a.locator(".doc-row").filter({ hasText: "Plans à réviser" });
  await target.click();
  await a.locator("canvas.page-canvas").waitFor();
  await a
    .locator(".comment-card")
    .filter({ hasText: "Avis corrigé" })
    .waitFor();
  if (await a.getByRole("button", { name: "E-mail", exact: true }).count())
    throw Error("Le lecteur contient encore un bouton E-mail");
  await a.getByRole("button", { name: "Retour au projet" }).click();
  if (
    !(await target
      .getByRole("button", { name: "E-mail", exact: true })
      .isDisabled())
  )
    throw Error("Envoi d’e-mail encore possible après validation client");
  await a.getByRole("button", { name: "Envois d’e-mails" }).click();
  await a
    .locator("dialog")
    .getByRole("heading", { name: "Envois d’e-mails" })
    .waitFor();
  await a
    .locator("dialog")
    .getByText("Nouveau document ·", { exact: false })
    .waitFor();
  await a
    .locator("dialog")
    .getByRole("button", { name: "Fermer", exact: true })
    .click();
  await a.locator(".doc-row").filter({ hasText: "Plans à réviser" }).click();
  await a
    .locator(".decision-box")
    .getByRole("button", { name: "Valider le retour client" })
    .click();
  await a
    .locator("dialog textarea[name=note]")
    .fill("Vos remarques sont prises en compte, nous préparons la V2.");
  await a.getByRole("button", { name: "Valider définitivement" }).click();
  await a.getByText("Retour client validé.", { exact: true }).waitFor();
  if (
    await a
      .getByRole("button", { name: "Valider le retour client", exact: true })
      .count()
  )
    throw Error("Le retour client peut être validé deux fois");
  await a.locator("#reviewAlerts").waitFor({ state: "hidden" });
  await a.locator("#commentBody").waitFor({ state: "hidden" });
  await c
    .getByText("Vos remarques sont prises en compte, nous préparons la V2.", {
      exact: true,
    })
    .waitFor();
  if (await c.locator("#commentBody").count())
    throw Error("Le client peut encore commenter après verrouillage");
  if (await c.getByRole("button", { name: "Valider la relecture" }).count())
    throw Error("Le client peut valider après verrouillage");
  await a.getByRole("button", { name: "Retour au projet" }).click();
  await target.getByRole("button", { name: "Modifier le document" }).click();
  if (
    await a.locator("dialog input[type=checkbox], dialog [role=switch]").count()
  )
    throw Error("Une option de déverrouillage reste accessible");
  await a.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await a.getByText("Document mis à jour.", { exact: true }).waitFor();
  await target.click();
  await a.locator("canvas.page-canvas").waitFor();
  if (await a.locator("#commentBody").count())
    throw Error("L’administration peut encore commenter après validation");
  await c
    .getByText("Les commentaires sont verrouillés.", { exact: true })
    .waitFor();
  await a
    .getByRole("link", { name: "Retour à l’accueil", exact: true })
    .click();
  await a.getByRole("heading", { name: "Vos projets" }).waitFor();
  await a.locator(".nav-btn[data-action=settings]").click();
  await a
    .getByRole("heading", { name: "À propos de Vali", exact: true })
    .waitFor();
  await a.getByText("Mise à jour disponible", { exact: true }).waitFor();
  await a
    .getByText("Dernière version stable · v0.9.4", { exact: true })
    .waitFor();
  await a.getByRole("button", { name: "Modèles d’e-mails" }).click();
  await a
    .locator("dialog input[name=reminder_subject]")
    .fill("Rappel navigateur {document}");
  await a.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await a.getByText("Modèles enregistrés.", { exact: true }).waitFor();
  await a.getByRole("button", { name: "Configurer SMTP" }).click();
  await a.getByRole("button", { name: "Annuler", exact: true }).click();
  await a
    .getByRole("button", {
      name: "Modifier le mot de passe administrateur",
      exact: true,
    })
    .click();
  await a.locator("dialog input[name=current_password]").fill(adminPassword);
  const newAdmin = "Admin-Browser-Test-2026!";
  await a.locator("dialog input[name=password]").fill(newAdmin);
  await a.locator("dialog input[name=confirm_password]").fill(newAdmin);
  await a
    .getByRole("button", { name: "Modifier le mot de passe", exact: true })
    .click();
  await a
    .getByText("Mot de passe administrateur modifié. Reconnectez-vous.", {
      exact: true,
    })
    .waitFor();
  await a.locator("#loginForm input[name=password]").fill(newAdmin);
  await a.getByRole("button", { name: "Accéder" }).click();
  await a.getByRole("heading", { name: "Vos projets" }).waitFor();
  await a.locator(".nav-btn[data-action=settings]").click();
  await a
    .getByRole("heading", { name: "Compte administrateur", exact: true })
    .waitFor();
  await a.getByRole("heading", { name: "À propos de Vali" }).waitFor();
  await a.getByRole("heading", { name: "Données du portail" }).waitFor();
  await a.getByRole("link", { name: "Exporter les données" }).waitFor();
  await a.screenshot({
    path: (process.env.TEST_ARTIFACTS || "/tmp") + "/validah-go-settings.png",
  });
  const desktopViewport = a.viewportSize();
  await a.setViewportSize({ width: 320, height: 640 });
  const assertMobileWidth = async () => {
    if (
      await a.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    )
      throw Error("Débordement horizontal des paramètres sur smartphone");
    if (await a.locator("dialog[open]").count()) {
      if (
        await a
          .locator("dialog")
          .evaluate((el) => el.scrollWidth > el.clientWidth)
      )
        throw Error("Débordement horizontal de la fenêtre sur smartphone");
    }
  };
  await assertMobileWidth();
  for (const name of [
    "Importer une archive",
    "Configurer SMTP",
    "Modèles d’e-mails",
    "Modifier le mot de passe administrateur",
  ]) {
    await a.getByRole("button", { name, exact: true }).click();
    await assertMobileWidth();
    await a.getByRole("button", { name: "Annuler", exact: true }).click();
  }
  await a.getByRole("button", { name: "Modifier l’identité" }).click();
  await assertMobileWidth();
  await a.locator("dialog input[name=portal_name]").fill("DahDah Relecture");
  await a
    .locator("dialog input[name=studio_name]")
    .fill("Organisation navigateur");
  await a.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await a.getByText("Identité enregistrée.", { exact: true }).waitFor();
  if (desktopViewport) await a.setViewportSize(desktopViewport);
  if ((await a.title()) !== "DahDah Relecture — Organisation navigateur")
    throw Error("Titre administrateur non personnalisé");
  await a
    .locator(".sidebar .brand-name")
    .filter({ hasText: "DahDah Relecture" })
    .waitFor();
  await c.reload();
  if ((await c.title()) !== "DahDah Relecture — Organisation navigateur")
    throw Error("Nom client non personnalisé");
  await a.locator('.nav-btn[data-action="dashboard"]').click();
  await a.locator(".proj").filter({ hasText: "Projet navigateur" }).click();
  await a
    .locator(".doc-row")
    .filter({ hasText: "Plan UI" })
    .getByRole("button", { name: "Modifier le document" })
    .click();
  await a.getByRole("button", { name: "Supprimer le document" }).click();
  await a.locator("dialog input[name=confirmation]").fill("SUPPRIMER");
  await a.getByRole("button", { name: "Supprimer définitivement" }).click();
  await a.getByText("Suppression effectuée.", { exact: true }).waitFor();
  await a.locator('[data-action="project-edit"]').click();
  await a.getByRole("button", { name: "Supprimer le projet" }).click();
  await a.locator("dialog input[name=confirmation]").fill("SUPPRIMER");
  await a.getByRole("button", { name: "Supprimer définitivement" }).click();
  await a.getByRole("heading", { name: "Vos projets" }).waitFor();
  if (await a.locator(".proj").filter({ hasText: "Projet navigateur" }).count())
    throw Error("Le projet supprimé reste visible");
  console.log("Changement administrateur dans le navigateur : OK");
  console.log(
    "Tests navigateur : OK (connexion admin/client, création projet, régénération du lien, upload, verrouillage, PDF multipage, marqueur, confirmation unique et verrouillage définitif, masquage des phases traitées)",
  );
} finally {
  await browser.close();
}
