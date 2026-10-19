# syntax=docker/dockerfile:1

# Étape build : interface d'administration (Vite + React).
FROM node:22-alpine AS build
WORKDIR /app

# Vide par défaut : l'interface appelle /api/... en même origine, le reverse
# proxy route /api vers admin-backend (voir README, « Reverse proxy »).
ARG VITE_API_URL=
ENV VITE_API_URL=$VITE_API_URL

COPY package.json package-lock.json ./
COPY apps/admin/frontend/package.json apps/admin/frontend/
RUN npm ci --workspace nds-shop-admin-web --include-workspace-root

COPY apps/admin/frontend apps/admin/frontend
RUN npm run build -w nds-shop-admin-web

# Étape runtime : nginx (fichiers statiques, SPA).
FROM nginx:alpine AS runtime
COPY apps/admin/frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/admin/frontend/dist /usr/share/nginx/html
EXPOSE 80
