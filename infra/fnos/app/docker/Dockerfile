ARG BASE_IMAGE=node:22-bookworm-slim
FROM ${BASE_IMAGE} AS build

WORKDIR /src
COPY package.json package-lock.json* ./
COPY apps ./apps
COPY packages ./packages
COPY tsconfig.json ./
RUN npm install --no-audit --no-fund
RUN npm run build -w @homepivot/web

FROM ${BASE_IMAGE} AS runtime
ENV NODE_ENV=production
ENV NODE_OPTIONS=--enable-source-maps
WORKDIR /app
COPY --from=build /src/package.json ./
COPY --from=build /src/package-lock.json* ./
COPY --from=build /src/node_modules ./node_modules
COPY --from=build /src/apps ./apps
COPY --from=build /src/packages ./packages
COPY --from=build /src/tsconfig.json ./

EXPOSE 8787
CMD ["node", "--import", "tsx", "apps/api/src/server.ts"]
