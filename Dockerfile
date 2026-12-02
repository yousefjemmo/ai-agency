# syntax=docker/dockerfile:1
# ---- dependencies --------------------------------------------------------
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---- tools: source + all dependencies (used for migrations and scripts) --
FROM deps AS tools
COPY . .

# ---- agents: the agent engine + Claude Code (headless) --------------------
FROM tools AS agents
ENV DISABLE_AUTOUPDATER=1 NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/ms-playwright FILES_DIR=/data/files
# Chromium (the version that matches playwright-core) renders the design mockups and PDFs.
RUN npx playwright-core install --with-deps chromium \
 && apt-get install -y --no-install-recommends fonts-noto-color-emoji fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/*
RUN npm install -g @anthropic-ai/claude-code@2.1.334 \
 && useradd --create-home --uid 1001 agency && mkdir -p /data/files && chown -R agency /app /data/files
USER agency
CMD ["npx", "tsx", "scripts/engine.ts"]

# ---- build ---------------------------------------------------------------
FROM tools AS build
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx next build

# ---- runtime: small image that only runs the web app ----------------------
FROM node:22-bookworm-slim AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 FILES_DIR=/data/files
RUN useradd --system --uid 1001 agency && mkdir -p /data/files && chown agency /data/files
COPY --from=build --chown=agency /app/.next/standalone ./
COPY --from=build --chown=agency /app/.next/static ./.next/static
COPY --from=build --chown=agency /app/public ./public
USER agency
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
