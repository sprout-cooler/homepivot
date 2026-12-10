ARG BASE_IMAGE=node:22-bookworm-slim
FROM ${BASE_IMAGE}

ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json* ./
COPY apps ./apps
COPY packages ./packages
COPY tsconfig.json ./
RUN npm install --no-audit --no-fund && npm run build -w @homepivot/web

EXPOSE 8787
CMD ["node", "--import", "tsx", "apps/api/src/server.ts"]
