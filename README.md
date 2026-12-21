<div align="center">

# ValiDahDah

**Portail privé de relecture et de validation PDF**

[![Version](https://img.shields.io/badge/version-0.8.6-a1732c?style=flat-square)](https://github.com/Gegarf/ValiDahDah/releases/latest)
![Plateforme](https://img.shields.io/badge/Linux-amd64%20%7C%20arm64-020202?style=flat-square)
![Architecture](https://img.shields.io/badge/Go%20%2B%20SQLite-autonome-020202?style=flat-square)

[Installation](#installation) · [Maintenance](#maintenance) · [Dernière version stable](https://github.com/Gegarf/ValiDahDah/releases/latest) · [Changelog](CHANGELOG.md)

</div>

---

## Fonctionnement

ValiDahDah centralise les échanges entre un studio et ses clients, du partage des documents à la validation définitive.

| Studio | Client |
| --- | --- |
| Organise les PDF par projet et par phase. | Accède aux documents par un lien privé réutilisable. |
| Envoie les e-mails et les relances. | Ajoute des remarques directement sur les pages du PDF. |
| Répond après le retour client et verrouille la relecture. | Valide définitivement le document avec un avis global facultatif. |
| Exporte les PDF annotés et le projet au format ZIP. | Consulte et télécharge les PDF après validation. |

**Documents** — PDF jusqu’à 50 Mo, annotations natives dans les exports, reprise de la page et du zoom.

**Personnalisation** — nom du portail, organisation, logo et modèles d’e-mails.

**Accès et notifications** — liens clients révocables, envoi à la demande via SMTP avec TLS et suivi des e-mails par document.

## Installation

Linux x86-64 ou ARM64 avec systemd et un proxy inverse HTTPS. Le binaire autonome embarque l’interface et SQLite.

### Installer la dernière version stable

```bash
curl -fsSL https://github.com/Gegarf/ValiDahDah/releases/latest/download/validahdah-install.sh | bash
```

### Configurer le portail

| Paramètre | Valeur par défaut |
| --- | --- |
| Port local | `8088` |
| Adresse du service | `http://127.0.0.1:8088` |
| Conservation des copies techniques | 14 jours |

1. Renseignez les paramètres de l’installation et l’URL publique HTTPS.
2. Configurez le proxy inverse vers l’adresse locale du service.
3. Ouvrez immédiatement le portail pour initialiser le mot de passe administrateur.
4. Configurez l’identité et le SMTP dans **Paramètres**.

> [!IMPORTANT]
> Le proxy doit autoriser les téléversements d’au moins 51 Mio et masquer les chemins privés `/r/` dans ses journaux.

Pour une première installation, utilisez un dossier de données neuf. La version 0.8.6 utilise le schéma SQLite 11. Les bases incompatibles sont refusées sans modification.

## Maintenance

### Mises à jour

Dans **Paramètres > Mises à jour**, recherchez une version stable et demandez son installation. Le superviseur vérifie les sommes de contrôle, réalise une copie technique et contrôle le démarrage du nouveau binaire.

Relancez l’installateur pour modifier le port, l’URL ou la rétention. Les paramètres avancés se trouvent dans `app.env`.

### Copies techniques et restauration

Les copies techniques sont créées avant les mises à jour et contiennent SQLite et les PDF référencés. La configuration et les secrets sont conservés séparément. Le studio conserve ses exports avant de supprimer définitivement les documents ou projets du portail. Les copies techniques antérieures suivent leur durée de conservation.

Pour restaurer une copie vérifiée sur le serveur, utilisez la commande suivante.

```bash
sudo /usr/local/lib/validahdah-go/restore.sh
```

### Emplacements et service

| Emplacement | Contenu |
| --- | --- |
| `/etc/validahdah-go/app.env` | Configuration serveur privée |
| `/var/lib/validahdah-go` | SQLite, PDF, SMTP et clé privée de partage |
| `/opt/validahdah-go/current` | Binaire actif |
| `/var/backups/validahdah-go` | Copies techniques |

Consultez l’état du service à l’aide de la commande suivante.

```bash
sudo systemctl status validahdah-go
```

---

<div align="center">

**DahDah Studio** · [Licences des dépendances](THIRD_PARTY_LICENSES/README.md)

</div>
