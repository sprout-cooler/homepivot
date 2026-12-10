#!/usr/bin/env node
/**
 * create-repos.mjs —— 在 Gitee / GitCode / GitHub 创建项目仓库（幂等）
 *
 * 用法：node scripts/create-repos.mjs [--dry-run]
 *
 * · 仓库归属与名称取自 release.config.json（每个项目独立，不跨项目复用）；
 * · 令牌只从 release-tokens.mjs 读取（环境变量优先，其次用户级加密令牌文件）；
 * · 令牌不出现在命令行参数与日志里；
 * · 已存在的仓库直接跳过，不重复创建；
 * · 鉴权方式与 publish-release.mjs 保持一致：
 *   Gitee / GitCode 用 ?access_token= 查询参数，GitHub 用 Authorization: Bearer。
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getToken } from "./release-tokens.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(fs.readFileSync(path.join(root, "release.config.json"), "utf8"));
const dryRun = process.argv.includes("--dry-run");

async function api(platform, method, url, token, body) {
  const target = new URL(url);
  const headers = { Accept: "application/json", "User-Agent": "homepivot-release" };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (platform === "github") {
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } else if (token) {
    target.searchParams.set("access_token", token);
  }
  const response = await fetch(target.toString(), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, text, json };
}

function log(platform, message) {
  console.log(`[${platform}] ${message}`);
}

async function ensure(platform, options) {
  const { owner, repo, base, createEndpoint, payload } = options;
  const token = getToken(platform)?.value ?? null;
  if (!token) {
    log(platform, "缺少令牌，跳过（node scripts/release.mjs --set-token " + platform + " <令牌> 写入）");
    return false;
  }
  const exists = await api(platform, "GET", `${base}/repos/${owner}/${repo}`, token);
  if (exists.status === 200) {
    log(platform, `仓库已存在：${owner}/${repo}`);
    return true;
  }
  if (dryRun) {
    log(platform, `[dry-run] 将创建：${owner}/${repo}`);
    return true;
  }
  const created = await api(platform, "POST", createEndpoint, token, payload);
  if (created.status === 201 || created.status === 200) {
    log(platform, `创建成功：${owner}/${repo}（HTTP ${created.status}）`);
    return true;
  }
  log(platform, `创建失败（HTTP ${created.status}）：${created.text.slice(0, 300).replace(/\s+/g, " ")}`);
  return false;
}

const description = "家枢 HomePivot：运行在 fnOS 上的独立家庭设备编排台";

const results = [];

results.push(["gitee", await ensure("gitee", {
  owner: config.gitee.owner,
  repo: config.gitee.repo,
  base: process.env.GITEE_API_BASE || "https://gitee.com/api/v5",
  createEndpoint: `${process.env.GITEE_API_BASE || "https://gitee.com/api/v5"}/user/repos`,
  payload: {
    name: config.gitee.repo,
    path: config.gitee.repo,
    description,
    private: false,
    auto_init: false,
    has_issues: true,
    has_wiki: false
  }
})]);

results.push(["gitcode", await ensure("gitcode", {
  owner: config.gitcode.owner,
  repo: config.gitcode.repo,
  base: process.env.GITCODE_API_BASE || "https://api.gitcode.com/api/v5",
  createEndpoint: `${process.env.GITCODE_API_BASE || "https://api.gitcode.com/api/v5"}/user/repos`,
  payload: {
    name: config.gitcode.repo,
    path: config.gitcode.repo,
    description,
    public: true,
    default_branch: "main"
  }
})]);

results.push(["github", await ensure("github", {
  owner: config.github.owner,
  repo: config.github.repo,
  base: process.env.GITHUB_API_BASE || "https://api.github.com",
  createEndpoint: `${process.env.GITHUB_API_BASE || "https://api.github.com"}/user/repos`,
  payload: {
    name: config.github.repo,
    description,
    private: false,
    auto_init: false,
    has_issues: true,
    has_wiki: false
  }
})]);

const failed = results.filter(([, ok]) => !ok).map(([platform]) => platform);
if (failed.length > 0) {
  console.error(`\n以下平台未创建成功：${failed.join(", ")}`);
  process.exitCode = 1;
} else {
  console.log("\n三平台仓库均已就绪");
}
