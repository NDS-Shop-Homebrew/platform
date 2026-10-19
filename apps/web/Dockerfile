# syntax=docker/dockerfile:1

# Étape build
FROM node:22-alpine AS build
WORKDIR /app

# URL de l'API injectée à la compilation (Vite)
ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL

COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
RUN npm ci --workspace nds-shop-web --include-workspace-root

COPY apps/web apps/web
RUN npm run build -w nds-shop-web

# Étape runtime (nginx, SPA)
FROM nginx:alpine AS runtime
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html

# Fichiers statiques de la coquille SPA (non copiés par Vite : copyPublicDir=false).
# Les données générées (jeux, QR, atlas, Markdown) sont servies par l'API, et le
# sitemap / le flux RSS sont générés par l'API (voir README, « Reverse proxy »).
COPY --from=build \
  /app/apps/web/public/favicon.ico \
  /app/apps/web/public/icon-192.png \
  /app/apps/web/public/icon-512.png \
  /app/apps/web/public/logo.png \
  /app/apps/web/public/manifest.webmanifest \
  /app/apps/web/public/robots.txt \
  /app/apps/web/public/sw.js \
  /usr/share/nginx/html/
EXPOSE 80
