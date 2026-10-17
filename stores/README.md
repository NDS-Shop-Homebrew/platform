# stores — artefacts générés

Ce dossier contient des fichiers générés à partir de la base de données. Il
n'est pas la source de vérité.

| Fichier | Usage |
|---|---|
| `_ds/*.md` | fiches Markdown avec frontmatter YAML |
| `games.json` | catalogue pour le site web |
| `*.unistore`, atlas `.t3x` / `.tdx` | format Universal-Updater |
| `db.txt` | format DSi |

L'application 3DS n'utilise pas ces fichiers : elle interroge directement
l'API. Les exports servent à la compatibilité Universal-Updater, au site web et
à l'émulation.

La génération est assurée par un script unique dans `apps/api`, déclenché à la
publication d'un jeu depuis l'admin.
