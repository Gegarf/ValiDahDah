# ValiDahDah v0.4.1 — Go + TypeScript

Portail de relecture et de validation PDF de DahDah Studio. Backend Go, frontend TypeScript/Vite, lecteur PDF.js, SQLite intégré. **Un exécutable autonome Linux, sans Docker, sans Node.js, sans compilateur ni serveur SQL sur le serveur de production.** Node.js et Go servent uniquement au développement et à la compilation sur GitHub Actions.

Les styles, logo et écrans existants sont conservés. Les polices Europa/Report sont chargées via les kits Adobe de l'agence (polices de secours en cas d'indisponibilité).

## 1. Essai immédiat avec le binaire fourni

Sur Linux 64 bits, décompressez l'archive des exécutables. Choisissez `validahdah-linux-amd64` pour x86-64 ou `validahdah-linux-arm64` pour ARM 64 bits (vérifiez avec `uname -m`).

```bash
sha256sum -c SHA256SUMS
cp .env.example .env
# Facultatif : modifiez .env pour personnaliser l’adresse ou le mot de passe.
chmod +x validahdah-linux-amd64
./validahdah-linux-amd64
```

Ouvrez **http://localhost:8088**. Le mot de passe administrateur initial est `ValiDahDah!!`. Le serveur écoute par défaut sur localhost : changez le mot de passe dans Paramètres avant d’autoriser des connexions extérieures. Pour un accès depuis un autre poste, configurez ensuite HOST=0.0.0.0 et PUBLIC_URL avec l’adresse IP et le port, puis redémarrez. Le port 8088 et l'adresse d'écoute sont configurables dans .env. Si WordPress ou une ancienne installation utilise déjà ce port, choisissez un autre port.

Les PDF et SQLite sont créés dans `data/`, distincts de l'exécutable. Pour arrêter un processus de développement, utilisez Ctrl+C. Dans ce mode autonome, le superviseur de mises à jour et les sauvegardes quotidiennes ne sont pas actifs. Le binaire contient une commande de sauvegarde manuelle (`./validahdah-linux-amd64 backup /chemin/backup.tar.gz`).

Ne publiez jamais des dossiers clients réels en HTTP non chiffré sur Internet. Pour la production, préférez la procédure systemd ci-dessous.

## 2. Développer avec VS Code / Codex

Prérequis de développement : Node.js 24 et Go 1.26.12 (version de compilation testée), Git. Ouvrez le dossier source dans VS Code, installez les extensions recommandées (Go, Codex, Prettier), puis :

```bash
npm ci
cp .env.example .env
# ADMIN_PASSWORD est facultatif : par défaut ValiDahDah!! ; configurez SMTP si nécessaire.
npm run build:web
CGO_ENABLED=0 go build -buildvcs=false -trimpath -o bin/validahdah .
./bin/validahdah
```

Le build embarque l'interface et ses ressources dans le binaire. Après changement du frontend : reconstruire avec `npm run build:web`, puis compiler Go. `npm run build` effectue les deux étapes (sur Linux avec Go installé). `npm run dev` reconstruit puis lance la source Go pour un essai; relancez après modification. Le port reste 8088. Pour développer sur Windows, conservez VS Code/Go/Node ; les scripts de déploiement fournis sont réservés au serveur Linux.

```bash
npm run typecheck
go vet -buildvcs=false ./...
CGO_ENABLED=0 go test -buildvcs=false ./...
npm test
npx playwright install chromium
npm run test:browser
npm run test:supervisor
```

Les tests démarrent un serveur isolé, utilisent des documents fictifs et une base temporaire, testent les autorisations, les deux types de décision et la sauvegarde. Aucun test ne touche le serveur réel. Pour modifier ce projet, suivez `AGENTS.md`.

## 3. Publier sur GitHub

Créez un dépôt GitHub public, par exemple `VOTRE-COMPTE/validahdah`. Publiez le contenu du dossier source, pas les binaires locaux ni les fichiers de données.

```bash
git init -b main
git add .
git commit -m "ValiDahDah 0.4.1 - Go autonome"
git remote add origin https://github.com/VOTRE-COMPTE/validahdah.git
git push -u origin main
```

GitHub Actions teste chaque modification de main et chaque pull request. **Un push sur main ne déploie rien en production.** Pour publier une version stable :

```bash
git tag v0.4.1
git push origin v0.4.1
```

Le workflow vérifie les versions, compile les exécutables Linux x86-64 et ARM64 (CGO désactivé), génère les empreintes SHA-256 et publie automatiquement une GitHub Release stable (avec notes générées). Elle contient :

- `validahdah-linux-amd64`
- `validahdah-linux-arm64`
- `validahdah-install.tar.gz` (scripts et guide)
- `SHA256SUMS`

Attendez le succès du workflow. Pour une nouvelle version, modifiez le numéro dans package.json (et le défaut `version` dans main.go pour les tests locaux), mettez à jour package-lock.json avec `npm install --package-lock-only`, créez un nouveau tag vX.Y.Z. Ne réutilisez jamais un numéro de version publié. Protégez vos identifiants GitHub et la création des tags. Le superviseur ne prend en charge que les publications publiques stables, jamais les préversions ni les commits de développement.

Laissez .env, données et sauvegardes hors dépôt (.gitignore les exclut). Choisissez votre licence de code avant publication si vous souhaitez autoriser la redistribution. Les licences tierces sont incluses; le logo et les polices commerciales restent soumis à leurs droits propres.

## 4. Installation supervisée sur Linux (une seule fois)

Prérequis du serveur : Linux avec systemd, curl, jq, sha256sum, flock, runuser, useradd, accès HTTPS à GitHub. Par exemple sur Debian/Ubuntu, installez `curl jq ca-certificates` si nécessaire; Git seulement si vous récupérez les scripts par clone. **Pas de Docker, pas de Go, pas de Node.js à installer sur le serveur.**

Une fois la première GitHub Release publique disponible, récupérez le dépôt (ou l'archive installateur vérifiée par SHA256SUMS) :

```bash
git clone https://github.com/VOTRE-COMPTE/validahdah.git
cd validahdah
sudo bash deploy/install.sh VOTRE-COMPTE/validahdah 8088
```

L'installateur vérifie l'architecture et la présence de la publication, propose un mot de passe administrateur personnalisé (Entrée pour utiliser le mot de passe intégré) et demande l'URL publique, crée un utilisateur système dédié, installe les unités systemd, télécharge et vérifie le binaire puis démarre le portail. Le service écoute par défaut sur localhost, notamment pour un proxy inverse sur le même serveur. Vous pouvez préciser cette adresse explicitement :

```bash
sudo bash deploy/install.sh VOTRE-COMPTE/validahdah 8088 127.0.0.1
```

Pour votre futur domaine vali.dahdahstudio.com : paramétrez DNS, HTTPS et virtual host distinct de WordPress vers http://127.0.0.1:8088; choisissez PUBLIC_URL=https://vali.dahdahstudio.com et SECURE_COOKIE=1. L'installateur ne modifie pas la configuration WordPress, DNS ou TLS. Autorisez les uploads jusqu'à au moins 105 Mio et prévoyez un délai de requête adapté dans le proxy.

Les fichiers sont isolés ainsi :

| Chemin | Usage |
|---|---|
| /opt/validahdah-go/releases/vX.Y.Z/validahdah | Exécutables immuables détenus par root |
| /opt/validahdah-go/current | Lien atomique vers la version en cours |
| /etc/validahdah-go/app.env | Configuration privée de service (root) |
| /etc/validahdah-go/deploy.conf | Dépôt de confiance, architecture, port, conservation |
| /var/lib/validahdah-go | Base et PDF privés détenus par le service |
| /var/lib/validahdah-go-control | État non secret, écrit par le superviseur root |
| /var/backups/validahdah-go | Sauvegardes complètes, accessibles en lecture seule au portail |

**Première connexion :** le mot de passe initial intégré est `ValiDahDah!!` si ADMIN_PASSWORD est absent/vide. Depuis un ordinateur distant, utilisez un tunnel SSH (par exemple `ssh -L 8088:127.0.0.1:8088 utilisateur@serveur`) pour vous connecter à http://localhost:8088. Changez immédiatement le mot de passe avant de rendre le portail accessible via le proxy public ou le réseau. Le mot de passe initial n'est appliqué qu'à une nouvelle base : aucune mise à jour ne réinitialise un compte existant.

Unités : `validahdah-go.service` et `validahdah-go-maintenance.timer`. Après premier démarrage, vous pouvez supprimer la ligne ADMIN_PASSWORD de app.env (et de .env en local) : le mot de passe est stocké **haché** dans la base. Les modifications de cette variable ne modifient jamais un compte existant.

## 5. Mettre à jour depuis ValiDahDah

Ouvrez **Paramètres > Mises à jour**. Toutes les dix minutes, le superviseur recherche la dernière GitHub Release stable. Vous pouvez déclencher une vérification immédiate. Si une version est disponible, ses notes, le numéro installé et le numéro stable sont affichés. L'installation est uniquement sur confirmation.

Le superviseur :
1. Vérifie le dépôt public configuré par root, refuse les versions inférieures.
2. Télécharge l'actif correspondant à l'architecture et SHA256SUMS via HTTPS.
3. Vérifie l'empreinte SHA-256 et le numéro de l'exécutable (sous le compte dédié).
4. Prend une sauvegarde complète de SQLite et des PDF avant toute bascule.
5. Bascule atomiquement le lien current et redémarre le service.
6. Contrôle le processus et l'en-tête de version de /health. Si l'installation échoue, tente de rétablir l'exécutable précédent et conserve la sauvegarde.

Le portail n'exécute jamais de commande du système et ne peut pas modifier le dépôt de confiance, les services, les binaires ni les fichiers du superviseur. Il écrit seulement des fichiers-signaux vides dans son répertoire de données. Le superviseur indépendant applique les opérations privilégiées. Les mises à jour du superviseur lui-même se font manuellement avec SSH. Les SHA-256 détectent les téléchargements corrompus ou non conformes à l'empreinte publiée; ce n'est pas une signature indépendante du compte GitHub.

Le retour automatique porte sur l'exécutable. **Il ne restaure pas automatiquement une base**, afin de ne pas perdre de nouvelles données créées entre le redémarrage et la détection d'un échec. Les migrations futures doivent rester rétrocompatibles. Une sauvegarde de la base et des PDF est conservée pour une restauration explicite si nécessaire.

Diagnostic :
```bash
sudo systemctl status validahdah-go.service
sudo journalctl -u validahdah-go.service -n 100 --no-pager
sudo journalctl -u validahdah-go-maintenance.service -n 100 --no-pager
sudo cat /var/lib/validahdah-go-control/status.json
```

En cas d'échec de la première installation, corrigez la cause et redemandez l'installation via SSH :
```bash
sudo -u validahdah-go touch /var/lib/validahdah-go/update-request
sudo systemctl start validahdah-go-maintenance.service
```

## 6. Administration et relecture

- Créez des projets, clients, phases librement nommables et numérotables, plusieurs PDFs multipages. Par défaut : Esquisse, Avant-projet, Projet, Administratif, Consultation des entreprises, Chantier, Réception.
- Partagez un lien privé durable et un mot de passe généré ou personnalisé. Réinitialisez le mot de passe client sans changer son lien; les anciennes sessions client du projet sont révoquées.
- **Paramètres > Compte administrateur > Modifier le mot de passe administrateur** : mot de passe actuel, nouveau mot de passe (12 à 256 caractères), confirmation. La modification révoque toutes les sessions d'administration, mais laisse les sessions client inchangées. Le nouveau mot de passe est haché et n'apparaît ni dans les journaux ni les historiques.
- Après réception d'un PDF (100 Mio, 5 000 pages maximum, non chiffré), une notification SMTP est mise en file. Le client voit seulement les phases contenant des PDF à réviser, non verrouillés et non archivés.
- Cliquez sur une page pour créer un marqueur associé à une remarque datée. Les clients ne peuvent ni modifier ni supprimer une remarque publiée. L'administration peut commenter, traiter ou rouvrir des remarques sans modifier leur texte.
- Le bouton Terminer la relecture permet de valider ou demander des modifications, avec précision facultative. Chaque décision est conservée. Les documents traités ne restent plus dans la liste des clients. Les archives restent consultables par l'administrateur.
- Verrouillez les PDF à volonté; le serveur refuse toute modification cliente ultérieure sur un document verrouillé ou traité. Admin peut rouvrir la relecture.

La traçabilité interne repose sur le nom saisi et le mot de passe de projet; elle n'est pas une signature électronique certifiée. Actuellement un accès administrateur commun à l'agence (pas encore trois comptes nominatifs).

### Mot de passe administrateur oublié : récupération hors ligne

Si le mot de passe actuel est perdu et que vous avez accès SSH root, arrêtez le service et utilisez la commande intégrée. Le mot de passe est lu sur l'entrée standard, pas exposé comme argument :

```bash
sudo systemctl stop validahdah-go.service
read -rsp 'Nouveau mot de passe administrateur : ' PW; echo
printf '%s\n' "$PW" | sudo -u validahdah-go env DATA_DIR=/var/lib/validahdah-go /opt/validahdah-go/current/validahdah reset-admin
unset PW
sudo systemctl start validahdah-go.service
```

Les sessions administrateur sont révoquées; aucun accès client n'est modifié.

## 7. SMTP

Configurez le fichier root /etc/validahdah-go/app.env (ou .env en local) :

```dotenv
SMTP_HOST=smtp.votre-fournisseur.fr
SMTP_PORT=587
SMTP_MODE=starttls
SMTP_USER=notifications@votre-domaine.fr
SMTP_PASSWORD=mot_de_passe_fourni
SMTP_FROM="ValiDahDah <notifications@votre-domaine.fr>"
```

Pour TLS implicite : SMTP_MODE=tls, port 465. TLS et certificats sont vérifiés. Redémarrez ensuite le service (`sudo systemctl restart validahdah-go.service`). La file d'e-mails est persistante, avec nouvelles tentatives différées en cas d'échec. Ne sont marqués envoyés que les courriels acceptés par le serveur SMTP. Sans SMTP, la notification reste en attente. L'e-mail renvoie au document, sans mot de passe.

## 8. Sauvegardes

**Paramètres > Sauvegardes** affiche les archives et permet de demander une sauvegarde en un clic et de télécharger les fichiers par session administrateur. Le superviseur sauvegarde chaque jour, avant chaque mise à jour et sur demande. Par défaut les archives anciennes sont supprimées après environ 14 jours; configurez KEEP_BACKUP_DAYS dans deploy.conf (root).

Chaque archive contient une base SQLite cohérente (VACUUM INTO) et tous les PDF référencés, y compris les archives. Les documents sont immuables; une sauvegarde en cours n'interrompt pas les relectures. Les fonctionnalités de sauvegarde manuelle, quotidienne et de téléchargement sont activées par l'installateur systemd. Stockez régulièrement des copies chiffrées hors serveur et testez une restauration. Les archives comprennent des données confidentielles et des hachages de mots de passe; ne les publiez jamais.

Restauration : volontairement réservée au serveur, pas au navigateur. Arrêtez ValiDahDah, suspendez le timer de maintenance, conservez une copie complète du répertoire actuel, vérifiez l'archive de confiance, extrayez-la dans **un nouveau dossier vide** avec propriétaire validahdah-go, remplacez le dossier de données après validation. Ne restaurez jamais sur un dossier contenant des fichiers SQLite WAL/SHM existants. Avant redémarrage, invalidez toutes les sessions du snapshot :

```bash
sudo -u validahdah-go env DATA_DIR=/var/lib/validahdah-go /opt/validahdah-go/current/validahdah invalidate-sessions
sudo systemctl start validahdah-go.service
sudo systemctl start validahdah-go-maintenance.timer
```

Une ancienne sauvegarde peut contenir un ancien mot de passe : utilisez la procédure de récupération hors ligne si nécessaire. Conservez un exemplaire de la version applicative compatible avec la sauvegarde.

## 9. Données et versions antérieures

Go utilise `validahdah-go.sqlite3`, dans un répertoire indépendant. Les précédents projets Rust et TypeScript ne sont pas modifiés ni supprimés. Pas de migration automatique. Le schéma SQLite et le format scrypt de v0.3 TypeScript sont compatibles en principe, mais si des dossiers doivent être conservés, arrêtez l'ancienne application, sauvegardez intégralement, copiez la base cohérente sous le nouveau nom et les PDF dans le nouveau répertoire de données, puis invalidez les sessions et testez les accès avant utilisation. Ne copiez jamais une base active WAL seule. La version Rust exige une migration spécifique des mots de passe. Le port ne peut être utilisé que par un service à la fois.

## 10. Structure et validation

```
main.go            serveur HTTP et CLI, interface embarquée
config.go          configuration
db.go / schema.sql SQLite + validation + transactions
auth.go            sessions, permissions et mots de passe
projects.go        projets, phases et journal
documents.go       PDF multipage, remarques et décisions
mail.go            file SMTP TLS
backup.go          création d’archive cohérente
settings.go        mises à jour, sauvegardes, notifications
web/               TypeScript strict + Vite
public/assets/     style, logo et PDF.js
deploy/            installateur et superviseur systemd
tests/             tests API, navigateur et simulateur de maintenance
.github/workflows/ CI et GitHub Releases
AGENTS.md          consignes Codex
```

Tests de compilation Go et TypeScript, fichiers autonomes, API et navigateur Chromium (annotations, validations, reset client et changement admin), intégrité SQLite, sauvegarde/restauration de test, téléchargement protégé, requêtes PDF par plages, simulateur du superviseur (SHA-256 et échec/retour arrière). Le serveur réel, les publications GitHub Releases, SMTP avec vos identifiants et systemd sur votre distribution restent à valider avant mise en production. Les polices Adobe nécessitent un service accessible et une autorisation du domaine.
