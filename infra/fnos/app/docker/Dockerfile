ARG BASE_IMAGE=node:22-bookworm-slim
FROM ${BASE_IMAGE}

ENV NODE_ENV=production
WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY tsconfig.json ./
COPY server ./server
COPY packages ./packages
COPY web ./web

EXPOSE 8787
CMD ["node", "--import", "tsx", "server/server.ts"]
