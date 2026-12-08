# syntax=docker/dockerfile:1
# Express API. The image's default command is the REAL server (src/server.js, needs a Supabase project).
# docker-compose.yml starts the fake-database demo server (src/demoServer.js) instead, with DEMO_FAKE_DATABASE=true.

# ---- production dependencies only ----
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# ---- runtime ----
FROM node:22-alpine
WORKDIR /app

# Not NODE_ENV=production here: that makes the login cookie "Secure", which browsers drop on http://localhost.
# Set NODE_ENV=production yourself when this runs behind HTTPS.
ENV PORT=8000

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src
COPY --chown=node:node scripts ./scripts

USER node
EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8000/api/health >/dev/null || exit 1

CMD ["node", "src/server.js"]
