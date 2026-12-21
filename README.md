<div align="center">

# ValiDahDah

**Portail privé de relecture et de validation PDF**

![Version](https://img.shields.io/badge/version-0.8.5-54714a)
![Plateforme](https://img.shields.io/badge/Linux-amd64%20%7C%20arm64-555)
![Architecture](https://img.shields.io/badge/Go%20%2B%20SQLite-autonome-008c95)

[Dernière version stable](https://github.com/Gegarf/ValiDahDah/releases/latest) · [Notes de version](CHANGELOG.md)

</div>

## Fonctionnement

| Administration | Client |
| --- | --- |
| Créer un projet avec l’e-mail du client | Ouvrir un lien privé réutilisable |
| Ajouter des phases puis des PDF de 50 Mo maximum | Lire, annoter et commenter |
| Envoyer un e-mail ou une relance avant validation | Valider le document une seule fois |
| Consulter les retours et répondre | Consulter les échanges en lecture seule |
| Exporter les PDF annotés et supprimer les documents | Télécharger les PDF annotés |

Après validation administrateur, les commentaires sont définitivement verrouillés pour les deux parties.

La dernière page consultée et le niveau de zoom de chaque PDF sont mémorisés dans le navigateur.

Le nom du portail, le nom de l’organisation, le logo et les modèles d’e-mails sont personnalisables dans les paramètres. Les e-mails sont envoyés uniquement à la demande via SMTP avec TLS.

## Installation

Linux avec systemd, sur un serveur x86-64 ou ARM64.

```bash
curl -fsSL https://github.com/Gegarf/ValiDahDah/releases/latest/download/validahdah-install.sh | bash
```

1. Choisissez le port local (8088), l’URL publique HTTPS et la rétention des copies techniques (14 jours).
2. Configurez votre proxy inverse HTTPS vers `http://127.0.0.1:8088`. Autorisez les téléversements d’au moins 51 Mio et masquez les chemins privés `/r/` dans les journaux.
3. Ouvrez l’URL publique immédiatement pour initialiser le mot de passe administrateur.
4. Configurez l’identité et les e-mails dans **Paramètres**.

L’exécutable intègre le frontend et SQLite. Aucun Docker, serveur SQL, Go ou Node.js n'est nécessaire en production.

## Maintenance

| Emplacement | Contenu |
| --- | --- |
| `/etc/validahdah-go/app.env` | Configuration serveur (privée) |
| `/var/lib/validahdah-go` | SQLite, PDF, SMTP et clé privée de partage |
| `/opt/validahdah-go/current` | Binaire actif |
| `/var/backups/validahdah-go` | Copies techniques |

Relancez l’installateur pour modifier le port, l’URL publique ou la rétention. Les paramètres avancés se trouvent dans `app.env`.

Dans **Paramètres > Mises à jour**, recherchez une version stable puis demandez son installation. Le superviseur vérifie les sommes de contrôle, sauvegarde les données et teste le nouveau binaire.

La version 0.8.5 utilise le schéma SQLite 11. Pour une première installation, utilisez un dossier de données neuf. Les bases incompatibles sont refusées sans modification.

Les copies techniques comprennent SQLite et les PDF référencés. Elles excluent la configuration serveur, le secret SMTP et la clé privée de partage. La restauration sur le serveur conserve ces secrets. Pour restaurer une copie vérifiée :

```bash
sudo /usr/local/lib/validahdah-go/restore.sh
```

État du service : `sudo systemctl status validahdah-go`.

## Développement

Go 1.26.12, SQLite pur Go, TypeScript strict, Vite et PDF.js.

```bash
npm ci
npm run dev
npm run check
```

La commande `check` construit l’interface et le binaire, puis vérifie Go, l’API, le navigateur et le superviseur. Les dépendances et leurs licences sont détaillées dans [THIRD_PARTY_LICENSES](THIRD_PARTY_LICENSES/README.md).
