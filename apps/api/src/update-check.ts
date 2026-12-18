import { APP_VERSION } from "./version.js";

/**
 * 「检查更新」服务端代理。
 *
 * 为什么必须走后端：前端页面在飞牛网关前缀下运行，浏览器里直连 gitee.com 会遇到 CORS，
 * 而且浏览器处在局域网 IP（非安全上下文）时还会有额外的混合内容限制。
 * 由服务端代取后，前端只发一个同源相对请求（api/v1/update-check）。
 *
 * 更新源：Gitee 开放 API（公开仓库免 token，实测 200）
 *   GET https://gitee.com/api/v5/repos/{owner}/{repo}/releases/latest
 *   → { tag_name, body, created_at, ... }
 * 选 Gitee 而不是 GitHub：国内 NAS 访问 Gitee 稳定，发行版也发布在 Gitee。
 *
 * 契约（GET /api/v1/update-check，永远 HTTP 200，body 为扁平对象）：
 *   成功 { ok:true,  current, latest, hasUpdate, releaseUrl, notes, publishedAt }
 *   失败 { ok:false, current, reason, message, releaseUrl }
 *         reason ∈ "network" | "no-release" | "empty"
 *
 * 为什么失败也回 200：前端据此把提示降级成「请到应用中心更新」。
 * 回 5xx 会被前端当成应用故障直接报错，用户看到的是红字/白屏而不是温和提示。
 */

const GITEE_OWNER = "cool_fashion_palace_2514978304";
const GITEE_REPO = "homepivot";
const RELEASES_URL = `https://gitee.com/${GITEE_OWNER}/${GITEE_REPO}/releases`;
const RELEASES_API = `https://gitee.com/api/v5/repos/${GITEE_OWNER}/${GITEE_REPO}/releases/latest`;

const TIMEOUT_MS = 6000;
const NOTES_LIMIT = 1500;

export interface UpdateCheckSuccess {
  ok: true;
  current: string;
  latest: string;
  hasUpdate: boolean;
  releaseUrl: string;
  notes: string;
  publishedAt: string;
}

export interface UpdateCheckFailure {
  ok: false;
  current: string;
  reason: "network" | "no-release" | "empty";
  message: string;
  releaseUrl: string;
}

export type UpdateCheckResult = UpdateCheckSuccess | UpdateCheckFailure;

interface GiteeRelease {
  tag_name?: unknown;
  name?: unknown;
  body?: unknown;
  created_at?: unknown;
  released_at?: unknown;
}

function normalize(value: unknown): string {
  // 顺序必须是「先 trim 再去 v 前缀」：反过来时 ' v1.2.3' 里的 v 还在，
  // 会被当成版本号第一段（解析成 0.2.3），并且 latest 会原样带着 v 回给前端（显示成 vv1.2.3）。
  return String(value ?? "")
    .trim()
    .replace(/^v/i, "");
}

/** 语义化版本比较：只比数字段，「-rc1」这类预发布后缀不参与（够用于「有没有新版」判断） */
export function compareVersion(a: string, b: string): number {
  const left = normalize(a).split(".");
  const right = normalize(b).split(".");
  const size = Math.max(left.length, right.length);
  for (let i = 0; i < size; i += 1) {
    const x = Number.parseInt(left[i] ?? "0", 10) || 0;
    const y = Number.parseInt(right[i] ?? "0", 10) || 0;
    if (x !== y) {
      return x > y ? 1 : -1;
    }
  }
  return 0;
}

function truncate(text: unknown): string {
  const value = String(text ?? "").trim();
  return value.length > NOTES_LIMIT ? `${value.slice(0, NOTES_LIMIT)}…` : value;
}

/** 查询最新发行版。永不抛异常 —— 任何失败都折叠成 ok:false 的业务对象。 */
export async function checkUpdate(): Promise<UpdateCheckResult> {
  const current = normalize(APP_VERSION);
  const releaseUrl = RELEASES_URL;
  try {
    const response = await fetch(RELEASES_API, {
      headers: { Accept: "application/json", "User-Agent": "homepivot-update-check" },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (response.status === 404) {
      return { ok: false, current, reason: "no-release", message: "更新源上还没有正式发布记录。", releaseUrl };
    }
    if (!response.ok) {
      return {
        ok: false,
        current,
        reason: "network",
        message: `无法连接更新服务（更新源返回 HTTP ${response.status}）。`,
        releaseUrl
      };
    }
    const payload = (await response.json()) as GiteeRelease | null;
    const latest = normalize(payload?.tag_name ?? payload?.name);
    if (!latest) {
      return { ok: false, current, reason: "empty", message: "更新源没有返回版本号。", releaseUrl };
    }
    return {
      ok: true,
      current,
      latest,
      hasUpdate: compareVersion(latest, current) > 0,
      releaseUrl,
      notes: truncate(payload?.body),
      publishedAt: String(payload?.created_at ?? payload?.released_at ?? "")
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      current,
      reason: "network",
      message: `无法连接更新服务（${detail || "网络不可用"}）。`,
      releaseUrl
    };
  }
}
