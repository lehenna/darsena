# El panel es JavaScript: se compila en la máquina que construye, para cualquier arquitectura.
FROM --platform=$BUILDPLATFORM node:26-alpine AS build
RUN npm install -g pnpm@12.25.1
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build \
 && rm -rf node_modules apps/*/node_modules packages/*/node_modules \
 && pnpm install --prod --frozen-lockfile

FROM node:26-alpine
ARG VERSION=dev
LABEL org.opencontainers.image.source=https://github.com/lehenna/darsena \
      org.opencontainers.image.description="Self-hosted deployment panel for Docker Swarm" \
      org.opencontainers.image.version=$VERSION \
      org.opencontainers.image.licenses=MIT
# El panel construye imágenes con buildx a través del socket de Docker.
RUN apk add --no-cache docker-cli docker-cli-buildx
WORKDIR /app
ENV NODE_ENV=production WEB_ROOT=apps/web/dist DATABASE_PATH=/data/dashboard.db
COPY --from=build /app /app
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s \
  CMD wget -qO /dev/null "http://$BIND_ADDR:${PORT:-38472}/api/v1/setup/status" || exit 1
CMD ["node", "apps/server/src/main.ts"]
