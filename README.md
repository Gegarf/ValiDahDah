# ValiDahDah 0.7.0

Portail privé de relecture et de validation PDF de DahDah Studio. Un exécutable autonome Linux (x86-64 ou ARM64), avec SQLite intégré. Aucun Docker, Node.js, Go ou serveur SQL à installer en production.

## Installation sur un serveur Linux

Depuis un terminal SSH sur un serveur Linux avec systemd et curl, lancez cette commande :

```bash
curl -fsSL https://github.com/Gegarf/ValiDahDah/releases/latest/download/validahdah-install.sh | bash
```

Le script installe les prérequis manquants si APT ou DNF est disponible, télécharge et vérifie l'archive de la dernière [version stable](https://github.com/Gegarf/ValiDahDah/releases/latest), puis demande :

- Le port local, par défaut **8088**.
- L'URL publique, par exemple **https://vali.dahdahstudio.com**. La valeur par défaut est l'adresse locale.
- La durée de rétention des copies techniques, par défaut **14 jours**.

Appuyez sur Entrée pour accepter les valeurs proposées. L'installateur crée le service systemd et démarre le portail sur l'adresse locale affichée.

### Modifier les paramètres

Relancez la même commande. Les valeurs actuelles sont proposées et vous pouvez les modifier. Le serveur redémarre avec la nouvelle configuration, les données et le compte administrateur sont conservés. Une installation de la dernière version est proposée séparément. Si vous modifiez le port, adaptez la cible du proxy inverse.

### Fichier de configuration serveur

L'installateur regroupe les paramètres du portail et du superviseur dans **`/etc/validahdah-go/app.env`**, un fichier privé réservé à root (permissions `600`). Relancer l'installateur consolide automatiquement les configurations des installations qui utilisaient deux fichiers.

Exemple pour un serveur x86-64 derrière un proxy inverse HTTPS :

```dotenv
HOST=127.0.0.1
PORT=8088
PUBLIC_URL=https://vali.dahdahstudio.com
SECURE_COOKIE=1
DATA_DIR=/var/lib/validahdah-go
UPDATE_ENABLED=1
UPDATE_STATUS_PATH=/var/lib/validahdah-go-control/status.json
REPOSITORY=Gegarf/ValiDahDah
ARCH=amd64
KEEP_BACKUP_DAYS=14
```

| Paramètre | Rôle |
|---|---|
| `HOST` | Adresse d'écoute du portail, fixée à `127.0.0.1` pour le proxy inverse et le contrôle de santé. |
| `PORT` | Port local du portail et du contrôle de santé du superviseur. Par défaut `8088`. |
| `PUBLIC_URL` | Adresse utilisée dans les liens clients et les e-mails. Par défaut `http://localhost:8088`, à remplacer par l'adresse HTTPS publique du portail. |
| `SECURE_COOKIE` | `1` active les cookies sécurisés. L'installateur le déduit de l'URL publique. |
| `DATA_DIR` | Dossier SQLite, PDF et SMTP. Chemin technique fixé par l'installateur. |
| `UPDATE_ENABLED` | `1` active les commandes de mise à jour dans l'interface d'administration. |
| `UPDATE_STATUS_PATH` | Fichier de suivi des mises à jour produit par le superviseur. Chemin technique fixé par l'installateur. |
| `REPOSITORY` | Dépôt GitHub utilisé pour télécharger les versions stables. |
| `ARCH` | Architecture du binaire, `amd64` ou `arm64`, détectée automatiquement. |
| `KEEP_BACKUP_DAYS` | Durée de rétention des copies techniques, en jours. La valeur par défaut est `14`. La purge intervient lors d'une mise à jour. |
| `ADMIN_PASSWORD` | Facultatif, absent par défaut. Une valeur explicite initialise le compte uniquement à la création d'une base neuve. En son absence, le mot de passe est choisi lors de la première visite. |

Pour modifier manuellement un paramètre avancé, utilisez `sudoedit /etc/validahdah-go/app.env`, puis `sudo systemctl restart validahdah-go`. Pour le port, l'URL publique et la rétention, privilégiez l'installateur qui vérifie la configuration et le redémarrage. Évitez les modifications pendant une mise à jour.

Le nom du portail et les modèles d'e-mails sont gérés depuis l'administration. La configuration SMTP est également gérée dans l'interface et son secret est conservé dans `smtp.json` dans le dossier de données.

### Accès public HTTPS

Configurez DNS et votre proxy inverse HTTPS vers l'adresse locale affichée par l'installateur (par défaut `http://127.0.0.1:8088`). Les cookies sécurisés sont activés automatiquement avec une URL HTTPS. Autorisez les uploads d'au moins 105 Mio et masquez les secrets des chemins `/r/` dans les journaux du proxy. Le portail reste indépendant de WordPress.

Ouvrez directement votre URL publique, puis choisissez et confirmez votre mot de passe administrateur. Effectuez cette opération dès la mise en ligne, car le premier visiteur qui valide le formulaire devient administrateur. L'initialisation est possible une seule fois.

### Mises à jour

Dans **Paramètres > Mises à jour**, cliquez sur **Rechercher une mise à jour**, puis sur **Installer la dernière version** si une version stable est disponible. La recherche est manuelle. Le superviseur vérifie le téléchargement, crée une copie technique de SQLite et des PDF, bascule le binaire et vérifie son démarrage. Il peut revenir au binaire précédent en cas d'échec.

## Utilisation

- Créez un projet, ses phases et déposez les PDF. Partagez le lien privé client, valable jusqu'à révocation ou régénération manuelle.
- Filtrez les projets à traiter, en attente du client ou archivés. Déposez plusieurs PDF dans une phase, avec progression du téléversement. Utilisez l'aperçu client en lecture seule pour vérifier le contenu partagé.
- Dans **Paramètres > E-mails**, configurez et testez SMTP (TLS requis) puis personnalisez les modèles Nouveau document et Relance. Sur le document, cliquez sur **E-mail** pour prévisualiser et envoyer le modèle choisi. Le suivi des e-mails se trouve dans le projet. Les PDF déposés et les validations ne déclenchent aucun envoi automatique. Les retours clients sont signalés dans les projets et en bas à gauche.
- Le client dispose d'un commentaire général par révision et de repères sur le PDF. Il confirme sa relecture une seule fois et peut continuer à modifier ses commentaires jusqu’au verrouillage par le studio. Une nouvelle révision ouvre une nouvelle relecture.
- Exportez les PDF annotés ou le ZIP du projet, organisé par phase, document et révision, pour votre classement. La suppression définitive exige une confirmation explicite.

## Maintenance serveur

| Emplacement | Contenu |
|---|---|
| `/etc/validahdah-go/app.env` | Configuration unique du portail et du superviseur |
| `/var/lib/validahdah-go` | SQLite, PDF et SMTP privé |
| `/opt/validahdah-go/current` | Binaire actif |
| `/var/backups/validahdah-go` | Copies techniques avant mise à jour |

État du service : `sudo systemctl status validahdah-go`. Journal de maintenance : `sudo journalctl -u validahdah-go-maintenance.service`.

Les copies techniques sont vérifiées par restauration isolée et conservées selon `KEEP_BACKUP_DAYS`. Elles excluent les secrets SMTP et la configuration serveur. La version actuelle utilise le schéma SQLite initial 10. Utilisez un dossier de données neuf pour la version 0.7.0. Les bases incompatibles sont refusées sans modification.

Pour restaurer une copie technique, lancez :

```bash
sudo /usr/local/lib/validahdah-go/restore.sh
```

Le script propose les copies disponibles, demande une confirmation, vérifie l'archive dans un dossier de préparation et redémarre le portail avec les données restaurées. Il conserve l'état précédent dans un dossier privé, ainsi que la configuration SMTP actuelle. La restauration rétablit les accès clients et les décisions dans l'état enregistré dans la copie.

Si le mot de passe est perdu, arrêtez le service et utilisez la commande de récupération hors ligne `reset-admin` :

```bash
sudo systemctl stop validahdah-go
read -rsp 'Nouveau mot de passe : ' PW; echo
printf '%s\n' "$PW" | sudo -u validahdah-go env DATA_DIR=/var/lib/validahdah-go /opt/validahdah-go/current/validahdah reset-admin
unset PW
sudo systemctl start validahdah-go
```

Les sessions administrateur sont révoquées. Les accès clients restent valides.

## Vérification d'une version

Avec Go et Node de développement installés et Chromium Playwright disponible, exécutez `npm run check`. Cette commande installe les dépendances, construit le portail, exécute les tests Go, API, navigateur et superviseur. GitHub exécute les mêmes vérifications sur les commits et avant de joindre les binaires d'une release.
