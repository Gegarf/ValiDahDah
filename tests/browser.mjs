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
  await a.locator("dialog input[name=client]").fill("Client interface");
  await a
    .locator("dialog input[name=email]")
    .fill("client-interface@example.com");
  await a.getByRole("checkbox", { name: "Réception", exact: true }).uncheck();
  await a.getByRole("button", { name: "Créer le projet", exact: true }).click();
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
  a.once("dialog", (dialog) => dialog.accept());
  await a
    .getByRole("button", { name: "Régénérer le lien", exact: true })
    .click();
  await a.getByRole("heading", { name: "Partager le projet" }).waitFor();
  const newLink = await a.locator("#shareUrl").innerText();
  if (!/\/r\/[A-Za-z0-9_-]{43}$/.test(newLink) || newLink === initialLink)
    throw Error("Lien régénéré incorrect");
  await a.getByRole("button", { name: "Fermer", exact: true }).click();
  a.once("dialog", (dialog) => dialog.dismiss());
  await a.getByRole("button", { name: "Couper l’accès", exact: true }).click();
  await a.getByText("Accès client actif", { exact: true }).waitFor();
  a.once("dialog", (dialog) => dialog.accept());
  await a.getByRole("button", { name: "Couper l’accès", exact: true }).click();
  await a.getByText("Accès client coupé", { exact: true }).waitFor();
  a.once("dialog", (dialog) => dialog.accept());
  await a
    .getByRole("button", { name: "Régénérer le lien", exact: true })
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
    .getByRole("button", { name: "Valider et verrouiller", exact: true })
    .click();
  await a
    .getByRole("button", { name: "Envoyer et verrouiller", exact: true })
    .click();
  await a.getByRole("button", { name: "Déverrouiller", exact: true }).waitFor();
  // Dépôt multiple, aperçu client sans changement de session, prévisualisation d'e-mail.
  await a.getByRole("button", { name: "Retour au projet" }).click();
  const dragFiles = await a.evaluateHandle((bytes) => {
    const data = new DataTransfer();
    for (const name of ["Détail A.pdf", "Détail B.pdf"])
      data.items.add(
        new File([new Uint8Array(bytes)], name, { type: "application/pdf" }),
      );
    return data;
  }, Array.from(samplePDF()));
  await a
    .locator(".phase")
    .first()
    .dispatchEvent("drop", { dataTransfer: dragFiles });
  await dragFiles.dispose();
  await a
    .getByRole("button", { name: "Téléverser le PDF", exact: true })
    .click();
  await a.locator(".doc-row").filter({ hasText: "Détail A" }).waitFor();
  await a.locator(".doc-row").filter({ hasText: "Détail B" }).waitFor();
  const previewPromise = a.context().waitForEvent("page");
  await a.getByRole("link", { name: "Aperçu client", exact: true }).click();
  const preview = await previewPromise;
  await preview.getByRole("heading", { name: "Documents partagés" }).waitFor();
  if (
    await preview
      .getByRole("heading", { name: "Réception", exact: true })
      .count()
  )
    throw Error("Une phase vide est visible dans l'aperçu");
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
  await a.getByRole("button", { name: "E-mail", exact: true }).click();
  await a.locator("#mailPreview strong").filter({ hasText: "Nouveau document" }).waitFor();
  await a.locator("dialog select[name=kind]").selectOption("reminder");
  await a.locator("#mailPreview strong").filter({ hasText: "Rappel Détail A" }).waitFor();
  await a.getByRole("button", { name: "Annuler", exact: true }).click();
  await a.getByRole("link", { name: "Retour à l’accueil" }).click();
  await a.locator("#projectFilter").selectOption("client");
  await a.locator(".proj").filter({ hasText: "Projet navigateur" }).waitFor();
  await a.locator("#projectFilter").selectOption("archived");
  if (await a.locator(".proj").filter({ hasText: "Projet navigateur" }).count())
    throw Error("Le filtre Archives affiche un projet actif");
  await a.locator("#projectFilter").selectOption("all");
  await a.locator(".proj").filter({ hasText: "Projet navigateur" }).click();
  await a.locator(".doc-row").filter({ hasText: "Plan UI" }).click();
  await a.getByRole("button", { name: "Déverrouiller", exact: true }).waitFor();
  console.log("Dépôt multiple, aperçu et aperçu d’e-mail : OK");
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
    .locator(".compose")
    .getByText("Commentaire général", { exact: true })
    .waitFor();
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
  await c.locator("#commentBody").fill("Avis sur le dossier");
  await c.getByRole("button", { name: "Envoyer", exact: true }).click();
  await c.getByText("Avis sur le dossier", { exact: true }).waitFor();
  await c.screenshot({
    path: (process.env.TEST_ARTIFACTS || "/tmp") + "/validah-viewer.png",
  });
  await c
    .getByRole("button", { name: "Valider la relecture", exact: true })
    .click();
  await c.getByRole("button", { name: "Annuler", exact: true }).click();
  await c.reload();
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
  const general = c
    .locator(".comment-card")
    .filter({ hasText: "Avis sur le dossier" });
  await general.getByRole("button", { name: "Modifier" }).click();
  await c.locator("#commentBody").fill("Avis corrigé");
  await c.getByRole("button", { name: "Enregistrer" }).click();
  await c.getByRole("button", { name: "Valider la relecture" }).click();
  await c.getByRole("button", { name: "Confirmer l’envoi" }).click();
  await c.getByText("Retour envoyé au studio.", { exact: true }).waitFor();
  await a
    .getByRole("button", { name: "1 retour client", exact: true })
    .waitFor();
  await a.getByRole("button", { name: "1 retour client", exact: true }).click();
  await a.getByRole("button", { name: "Ouvrir la relecture" }).click();
  await a.getByText("Avis corrigé", { exact: true }).waitFor();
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
  await c
    .locator(".comment-card")
    .filter({ hasText: "Avis corrigé" })
    .getByRole("button", { name: "Modifier" })
    .click();
  await c.locator("#commentBody").fill("Avis corrigé après validation");
  await c.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await c
    .locator(".comment-card")
    .filter({ hasText: "Avis corrigé après validation" })
    .waitFor();
  await c.locator("canvas.page-canvas").click({ position: { x: 40, y: 40 } });
  await c.locator("#commentBody").fill("Message à supprimer");
  await c.getByRole("button", { name: "Envoyer", exact: true }).click();
  const disposable = c
    .locator(".comment-card")
    .filter({ hasText: "Message à supprimer" });
  await disposable.waitFor();
  c.once("dialog", (dialog) => dialog.accept());
  await disposable
    .getByRole("button", { name: "Supprimer", exact: true })
    .click();
  await disposable.waitFor({ state: "detached" });
  if (await c.getByRole("button", { name: "Valider la relecture" }).count())
    throw Error("Le client peut valider une deuxième fois");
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
    .filter({ hasText: "Avis corrigé après validation" })
    .waitFor();
  await a.getByRole("button", { name: "E-mail", exact: true }).click();
  await a.locator("dialog select[name=kind]").selectOption("reminder");
  await a
    .locator("dialog")
    .getByRole("button", { name: "Envoyer", exact: true })
    .click();
  await a.getByText("E-mail mis en file d’envoi.", { exact: true }).waitFor();
  await a.getByRole("button", { name: "Retour au projet" }).click();
  await a.getByRole("button", { name: "Envois d’e-mails" }).click();
  await a
    .locator("dialog")
    .getByRole("heading", { name: "Envois d’e-mails" })
    .waitFor();
  await a.locator("dialog").getByText("Relance ·", { exact: false }).waitFor();
  await a
    .locator("dialog")
    .getByRole("button", { name: "Fermer", exact: true })
    .click();
  await a.locator(".doc-row").filter({ hasText: "Plans à réviser" }).click();
  await a.getByRole("button", { name: "Valider et verrouiller" }).click();
  await a
    .locator("dialog textarea[name=note]")
    .fill("Vos remarques sont prises en compte, nous préparons la V2.");
  await a.getByRole("button", { name: "Envoyer et verrouiller" }).click();
  await a.getByRole("button", { name: "Déverrouiller" }).waitFor();
  await a.locator("#reviewAlerts").waitFor({ state: "hidden" });
  await c.reload();
  await c
    .getByText("Vos remarques sont prises en compte, nous préparons la V2.", {
      exact: true,
    })
    .waitFor();
  if (await c.locator("#commentBody").count())
    throw Error("Le client peut encore commenter après verrouillage");
  if (await c.getByRole("button", { name: "Valider la relecture" }).count())
    throw Error("Le client peut valider après verrouillage");
  await a.getByRole("button", { name: "Déverrouiller" }).click();
  await a.getByRole("button", { name: "Valider et verrouiller" }).waitFor();
  await c.reload();
  await c
    .locator(".comment-card")
    .filter({ hasText: "Avis corrigé" })
    .waitFor();
  await a.getByRole("button", { name: "Nouvelle révision" }).click();
  await a.locator("dialog input[name=file]").setInputFiles({
    name: "revision.pdf",
    mimeType: "application/pdf",
    buffer: samplePDF(),
  });
  await a.getByRole("button", { name: "Téléverser le PDF" }).click();
  await a.getByText("Plans à réviser · R02", { exact: true }).first().waitFor();
  await a.getByRole("button", { name: "Révisions (2)" }).click();
  await a.getByRole("button", { name: "Ouvrir cette révision" }).click();
  await a
    .locator(".comment-card")
    .filter({ hasText: "Avis corrigé" })
    .waitFor();
  await a
    .getByRole("link", { name: "Retour à l’accueil", exact: true })
    .click();
  await a.getByRole("heading", { name: "Vos projets" }).waitFor();
  await a.locator(".nav-btn[data-action=settings]").click();
  await a.getByRole("heading", { name: "Mises à jour", exact: true }).waitFor();
  await a.getByText("Installation demandée", { exact: true }).waitFor();
  if (
    !(await a
      .getByRole("button", { name: "Installer la dernière version" })
      .isDisabled())
  )
    throw Error("Mise à jour déjà demandée devrait rester désactivée");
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
  await a.screenshot({
    path: (process.env.TEST_ARTIFACTS || "/tmp") + "/validah-go-settings.png",
  });
  await a.getByRole("button", { name: "Modifier le nom du portail" }).click();
  await a.locator("dialog input[name=name]").fill("DahDah Relecture");
  await a.getByRole("button", { name: "Enregistrer le nom" }).click();
  await a.getByText("Nom du portail enregistré.", { exact: true }).waitFor();
  if ((await a.title()) !== "DahDah Relecture — DahDah Studio")
    throw Error("Titre administrateur non personnalisé");
  await a
    .locator(".sidebar .brand-name")
    .filter({ hasText: "DahDah Relecture" })
    .waitFor();
  await c.reload();
  if ((await c.title()) !== "DahDah Relecture — DahDah Studio")
    throw Error("Nom client non personnalisé");
  await a.locator('.nav-btn[data-action="dashboard"]').click();
  await a.locator(".proj").filter({ hasText: "Projet navigateur" }).click();
  await a.locator(".doc-row").filter({ hasText: "Plan UI" }).click();
  await a.getByRole("button", { name: "Paramètres du document" }).click();
  await a
    .getByRole("button", { name: "Supprimer le document et ses révisions" })
    .click();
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
    "Tests navigateur : OK (connexion admin/client, création projet, régénération du lien, upload, verrouillage, PDF multipage, marqueur, confirmation unique et commentaires après validation, masquage des phases traitées)",
  );
} finally {
  await browser.close();
}
