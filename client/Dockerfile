# syntax=docker/dockerfile:1
# React app: built once with Vite, then served by nginx (as a non-root user) which also forwards /api to the API container.

# ---- build ----
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# The browser calls /api on the same address the page came from (nginx forwards it to the API container).
# Do not put secrets here: everything VITE_* ends up in the public JavaScript.
ARG VITE_API_URL=/api
ARG VITE_COMPANY_NAME=
ARG VITE_COMPANY_LOGO=
ENV VITE_API_URL=$VITE_API_URL \
    VITE_COMPANY_NAME=$VITE_COMPANY_NAME \
    VITE_COMPANY_LOGO=$VITE_COMPANY_LOGO
RUN npm run build

# ---- serve ----
FROM nginxinc/nginx-unprivileged:stable-alpine
COPY --chmod=644 docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --chmod=644 docker/security-headers.conf /etc/nginx/conf.d/security-headers.inc
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
