# ValiDahDah 0.6.1

Portail privé de relecture et de validation PDF de DahDah Studio. Un exécutable autonome Linux (x86-64 ou ARM64), avec SQLite intégré. Aucun Docker, Node.js, Go ou serveur SQL à installer en production.

## Essai local

Téléchargez le binaire adapté à votre machine et `SHA256SUMS` depuis les [Releases GitHub](https://github.com/Gegarf/ValiDahDah/releases). Vérifiez son empreinte et lancez-le :

```bash
grep '  validahdah-linux-amd64$' SHA256SUMS | sha256sum -c - &&
chmod +x validahdah-linux-amd64 &&
./validahdah-linux-amd64
```

Sur ARM64, remplacez `amd64` par `arm64`. Ouvrez **http://localhost:8088**. À la première visite, choisissez et confirmez votre mot de passe administrateur (12 caractères minimum). Les PDF et la base sont enregistrés dans `data/`. Pour personnaliser l'écoute ou le dossier de données, copiez `.env.example` en `.env`.

## Installation sur un serveur Linux

Avec systemd et un accès SSH, installez les prérequis (exemple Debian/Ubuntu) :

```bash
sudo apt install curl jq ca-certificates iproute2
```

Téléchargez `validahdah-install.tar.gz` et `SHA256SUMS` depuis la dernière [release stable](https://github.com/Gegarf/ValiDahDah/releases/latest), puis lancez :

```bash
grep '  validahdah-install.tar.gz$' SHA256SUMS | sha256sum -c - &&
tar -xzf validahdah-install.tar.gz &&
sudo bash deploy/install.sh
```

L'installateur télécharge la dernière version stable, vérifie SHA-256, crée le service et démarre le portail sur `127.0.0.1:8088`. Le port peut être personnalisé avec `sudo bash deploy/install.sh Gegarf/ValiDahDah 8089`.

### Accès public HTTPS

Modifiez `/etc/validahdah-go/app.env` avec `sudoedit` :

```dotenv
PUBLIC_URL=https://vali.dahdahstudio.com
SECURE_COOKIE=1
```

Redémarrez avec `sudo systemctl restart validahdah-go`. Configurez DNS et le proxy inverse HTTPS vers `http://127.0.0.1:8088`. Autorisez les uploads d'au moins 105 Mio et masquez les secrets des chemins `/r/` dans les journaux du proxy. Le portail reste indépendant de WordPress.

Ouvrez directement **https://vali.dahdahstudio.com** et choisissez puis confirmez votre mot de passe administrateur. Le formulaire est disponible jusqu'à la première initialisation réussie. Effectuez cette opération dès la mise en ligne, car le premier visiteur qui valide le formulaire devient administrateur. Vous pouvez aussi définir facultativement `ADMIN_PASSWORD` avant le tout premier démarrage. Relancer l’installateur conserve le mot de passe et les données d’une installation actuelle.

### Mises à jour

Dans **Paramètres > Mises à jour**, cliquez sur **Rechercher une mise à jour**, puis sur **Installer la dernière version** si une version stable est disponible. La recherche est manuelle. Le superviseur vérifie le téléchargement, crée une copie technique de SQLite et des PDF, bascule le binaire et vérifie son démarrage. Il peut revenir au binaire précédent en cas d'échec.

## Utilisation

- Créez un projet, ses phases et déposez les PDF. Partagez le lien privé client, valable jusqu'à révocation ou régénération manuelle.
- Dans **Paramètres > E-mails**, configurez SMTP (TLS requis) et personnalisez les modèles Nouveau document et Relance. Sur le document, cliquez sur **E-mail** pour envoyer le modèle choisi. Le suivi des e-mails se trouve dans le projet. Les PDF déposés et les validations ne déclenchent aucun envoi automatique. Les retours clients sont signalés dans les projets et en bas à gauche.
- Le client dispose d'un commentaire général par révision et de repères sur le PDF. Il confirme sa relecture une seule fois et peut continuer à modifier ses commentaires jusqu’au verrouillage par le studio. Une nouvelle révision ouvre une nouvelle relecture.
- Exportez les PDF annotés ou le ZIP du projet pour votre classement. La suppression définitive exige une confirmation explicite.

## Maintenance serveur

| Emplacement | Contenu |
|---|---|
| `/etc/validahdah-go/app.env` | Configuration privée |
| `/etc/validahdah-go/deploy.conf` | Dépôt, port et rétention des copies |
| `/var/lib/validahdah-go` | SQLite, PDF et SMTP privé |
| `/opt/validahdah-go/current` | Binaire actif |
| `/var/backups/validahdah-go` | Copies techniques avant mise à jour |

État du service : `sudo systemctl status validahdah-go`. Journal de maintenance : `sudo journalctl -u validahdah-go-maintenance.service`.

Les copies techniques sont vérifiées par restauration isolée et conservées selon `KEEP_BACKUP_DAYS`. Elles excluent les secrets SMTP et la configuration serveur. Une restauration réelle se réalise service arrêté vers un dossier vide, après vérification de l'archive. La version actuelle utilise le schéma SQLite initial 9. Utilisez un dossier de données neuf pour une première installation. Les bases incompatibles sont refusées sans modification.

Si le mot de passe est perdu, arrêtez le service et utilisez la commande de récupération hors ligne `reset-admin` :

```bash
sudo systemctl stop validahdah-go
read -rsp 'Nouveau mot de passe : ' PW; echo
printf '%s\n' "$PW" | sudo -u validahdah-go env DATA_DIR=/var/lib/validahdah-go /opt/validahdah-go/current/validahdah reset-admin
unset PW
sudo systemctl start validahdah-go
```

Les sessions administrateur sont révoquées. Les accès clients restent valides.
