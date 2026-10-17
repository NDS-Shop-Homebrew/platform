# NDS-Shop — Exports / artefacts dérivés

> ⚠️ Ce dossier ne fait **pas** partie du cœur du projet. Les artefacts qu'il
> contient (`.unistore`, atlas `.t3x`/`.tdx`, `.md`, `games.json`, `db.txt`)
> sont des **exports dérivés** générés depuis la base de données.

## Principe

La **base de données MySQL/MariaDB est la source de vérité unique**.
L'application 3DS n'utilise **pas** de fichier `.unistore` : elle interroge
directement l'API (`/v1/catalog`, `/v1/entries/:id`, `/v1/search`,
`/v1/download/:file`).

Les fichiers de ce dossier existent uniquement pour :

1. la **compatibilité** avec Universal-Updater (`.unistore` + atlas) ;
2. le **site web** / le SEO (`games.json`, `_ds/*.md`) ;
3. l'émulateur / la DSi (`db.txt`).

## Génération

- Un **générateur unique** (intégré à `apps/api`) produit tous les artefacts
  depuis la BDD.
- Il est déclenché sur l'événement **« jeu publié »** depuis l'admin (queue
  non bloquante), et incrémente la **révision** du catalogue.
- Le frontmatter des `.md` est du **YAML valide** (généré via `gray-matter`).

> À faire (Phase 3 de la refonte) : remplacer les deux scripts concurrents
> actuels (`apps/api/src/scripts/generate-full.ts` et `build.ts`) par ce
> générateur unique. Voir
> `/home/rinzler/.opencode/plan/NDS-Shop-refonte.md`.
