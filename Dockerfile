# syntax=docker/dockerfile:1

FROM node:26-bookworm-slim AS builder
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@10.12.4 --activate

WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json ./packages/shared/
COPY apps/server/package.json apps/server/tsconfig.json ./apps/server/
COPY apps/web/package.json apps/web/tsconfig.json ./apps/web/

RUN pnpm install --frozen-lockfile

COPY packages/shared ./packages/shared
COPY apps/web ./apps/web
COPY apps/server ./apps/server

RUN pnpm build && pnpm --filter @testfed/server --prod deploy --legacy /prod/server

FROM node:26-bookworm-slim AS runner
WORKDIR /app

RUN groupadd --system --gid 1001 testfed \
  && useradd --system --uid 1001 --gid testfed testfed \
  && mkdir -p /data \
  && chown -R testfed:testfed /data

COPY --from=builder /prod/server /app/server
COPY --from=builder /app/apps/web/dist /app/web/dist
COPY --from=builder /app/packages/shared/dist /app/server/node_modules/@testfed/shared/dist
COPY scripts/testfed-playwright-upload.mjs /app/scripts/testfed-playwright-upload.mjs

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV DATA_DIR=/data

USER testfed
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "/app/server/dist/index.js"]
