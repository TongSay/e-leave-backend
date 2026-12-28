FROM node:26.15.0-bookworm-slim
WORKDIR /srv
RUN npm install --global pnpm@10.33.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/backend/package.json ./apps/backend/
COPY apps/frontend/package.json ./apps/frontend/
RUN pnpm --filter backend install --frozen-lockfile
COPY apps/backend/ ./apps/backend/
RUN pnpm --filter backend build
USER node
WORKDIR /srv/apps/backend
EXPOSE 3000
CMD ["node","dist/main.js"]
