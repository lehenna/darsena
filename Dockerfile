# The panel is JavaScript: it is compiled on the building machine, for any architecture.
FROM --platform=$BUILDPLATFORM node:26-alpine AS build
RUN npm install -g pnpm@12.31.0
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
# The panel builds images with buildx through the Docker socket.
RUN apk add --no-cache docker-cli docker-cli-buildx
WORKDIR /app
ENV NODE_ENV=production WEB_ROOT=apps/web/dist DATABASE_PATH=/data/dashboard.db
COPY --from=build /app /app
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s \
  CMD wget -qO /dev/null "http://$BIND_ADDR:${PORT:-38472}/api/v1/setup/status" || exit 1
CMD ["node", "apps/server/src/main.ts"]
