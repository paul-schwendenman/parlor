# syntax=docker/dockerfile:1
FROM node:22-alpine AS base
RUN corepack enable

# ── deps: download packages; the only stage CI exports to the build cache ─────
FROM base AS deps
WORKDIR /app
RUN apk add --no-cache python3 make g++

# Download dependencies from the lockfile alone, so this layer stays cached until
# dependencies change (editing source or a workspace package.json doesn't bust it).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch

# ── builder: link deps + build the app ────────────────────────────────────────
FROM deps AS builder

COPY . .
RUN pnpm install --frozen-lockfile --offline
# Parlor imports the games as source, so skip their standalone SvelteKit builds
# (--only). Vite still reads their tsconfigs, which extend files that sync generates.
RUN pnpm --filter './games/*' run sync
RUN pnpm turbo build --only --filter='./packages/*' --filter=@parlor/app

# Produce a self-contained deployment directory (prod deps only)
RUN pnpm --filter @parlor/app deploy --prod --legacy /standalone

# ── runner: minimal production image ─────────────────────────────────────────
# Plain node image (no corepack/pnpm needed at runtime).
FROM node:22-alpine AS runner
WORKDIR /app

# Self-contained app with resolved node_modules
COPY --from=builder --chown=node:node /standalone .

# SvelteKit build output (not copied by pnpm deploy since it's in .gitignore)
COPY --from=builder --chown=node:node /app/apps/parlor/build ./build

# Runtime TypeScript source (needed by tsx at startup; the game packages also
# export TS source, which tsx compiles on import)
COPY --from=builder --chown=node:node /app/apps/parlor/src ./src

COPY --from=builder --chown=node:node /app/apps/parlor/drizzle ./drizzle

ARG PARLOR_BUILD_VERSION=development
ENV PARLOR_BUILD_VERSION=${PARLOR_BUILD_VERSION}
EXPOSE 3010
ENV NODE_ENV=production
ENV PORT=3010

# Nothing writes to /app at runtime. tsx keeps its transform cache under the OS
# tmpdir (/tmp/tsx-<uid>), so the root filesystem can be mounted read-only as long
# as /tmp is writable (k8s mounts an emptyDir there).
ENV TMPDIR=/tmp

# Run as the unprivileged `node` user (uid/gid 1000) shipped with the image.
USER node

CMD ["node", "--import", "tsx", "server/index.ts"]
