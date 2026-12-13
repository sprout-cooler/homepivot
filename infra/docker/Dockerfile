ARG BASE_IMAGE=node:22-bookworm-slim
FROM ${BASE_IMAGE}

# 诊断包里展示镜像标签；构建时用 --build-arg IMAGE_TAG=0.8.0 注入，未注入时为空。
ARG IMAGE_TAG=""
ENV HOMEPIVOT_IMAGE_TAG=${IMAGE_TAG}

ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json* ./
COPY apps ./apps
COPY packages ./packages
COPY tsconfig.json ./
# NODE_ENV=production 会让 npm 跳过 devDependencies，而前端构建需要 vite、
# 运行期入口又依赖 tsx，因此这里显式包含 devDependencies。
RUN npm install --include=dev --no-audit --no-fund && npm run build -w @homepivot/web

EXPOSE 8787
CMD ["node", "--import", "tsx", "apps/api/src/server.ts"]
