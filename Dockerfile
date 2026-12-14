# Jedan Dockerfile za api i worker: docker build --build-arg APP=api .
FROM node:20-alpine AS build
ARG APP
WORKDIR /repo
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @radar/${APP} build

FROM node:20-alpine
ARG APP
WORKDIR /app
ENV NODE_ENV=production \
    MIGRATIONS_DIR=/app/migrations
COPY --from=build /repo/apps/${APP}/dist ./dist
COPY --from=build /repo/packages/db/migrations ./migrations
# API: Claude Agent SDK (agenti, Faza 20) nije u dist/ — instalira se sa Claude Code programom za ovu platformu (musl),
# u verziji iz apps/api/package.json
COPY --from=build /repo/apps/${APP}/package.json ./app-package.json
RUN if [ "$APP" = "api" ]; then \
      V=$(node -p "require('./app-package.json').dependencies['@anthropic-ai/claude-agent-sdk']") && \
      Z=$(node -p "require('./app-package.json').dependencies['zod']") && \
      echo '{"type":"module","private":true}' > package.json && \
      npm install --omit=dev --no-audit --no-fund "@anthropic-ai/claude-agent-sdk@$V" "zod@$Z" && npm cache clean --force; \
    fi
USER node
CMD ["node", "dist/index.js"]
