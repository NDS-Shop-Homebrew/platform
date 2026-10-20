# syntax=docker/dockerfile:1

# Note : image mono-étape pour rester robuste (le package `packages/db` a un
# `postinstall` prisma generate qui exige le schéma présent). L'optimisation
# de la taille (étages séparés + prune des devDependencies) est un TODO.

FROM node:22-bookworm-slim

# Base Debian (glibc) et non Alpine (musl) : les outils vendorisés
# `make_cia_linux` (forwarders .cia) et `tex3ds` (atlas .t3x) sont compilés
# pour glibc et ne s'exécutent pas de façon fiable via gcompat.
# `openssl` fournit libssl3, requis par le moteur Prisma
# (`debian-openssl-3.0.x`) ; `ca-certificates` pour les appels HTTPS sortants.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Contexte complet (respecte .dockerignore : pas de node_modules / dist / .git)
COPY . .

# Le bit exécutable vient de Git (100755) ; on le réaffirme au cas où l'arbre
# aurait été copié sans ses modes (sinon spawnSync échoue en EACCES).
RUN chmod +x apps/api/src/services/cia-builder/bin/make_cia_linux apps/api/src/services/cia-builder/bin/tex3ds

RUN npm ci
RUN npm run db:generate
RUN npm run build -w nds-shop-api

ENV NODE_ENV=production
WORKDIR /app/apps/api
EXPOSE 3000
CMD ["node", "dist/index.js"]
