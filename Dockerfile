# -----------------------------------------------------------------------------
# ZPowerTracking — multi-stage image
#   build   : compile the React/Vite frontend into frontend/dist
#   prod    : Node runtime + backend + built SPA (served on one origin)
#
# Runtime requires Node >= 22 for the built-in `node:sqlite` module.
# -----------------------------------------------------------------------------
FROM node:22-bookworm-slim AS build

WORKDIR /app/frontend
# Install deps first for better layer caching.
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# -----------------------------------------------------------------------------
# Production image
# -----------------------------------------------------------------------------
FROM node:22-bookworm-slim AS prod

ENV NODE_ENV=production
WORKDIR /app

# Backend deps (no dev deps in production).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# App source.
COPY src/ ./src/

# Built SPA from the build stage (Express serves it from frontend/dist).
COPY --from=build /app/frontend/dist ./frontend/dist

# Persist the SQLite DB and config.json here (mount a volume in compose).
VOLUME ["/app/data"]

EXPOSE 3000

# apcupsd data dir override (optional); defaults to ./data
ENV PT_DATA_DIR=/app/data
# Port the API/frontend listens on.
ENV PORT=3000

CMD ["node", "src/server.js"]
