ARG BASE_IMAGE=node:22-bookworm-slim
FROM ${BASE_IMAGE}

# 诊断包里展示镜像标签；构建时用 --build-arg IMAGE_TAG=0.8.0 注入，未注入时为空。
ARG IMAGE_TAG=""
ENV HOMEPIVOT_IMAGE_TAG=${IMAGE_TAG}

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
