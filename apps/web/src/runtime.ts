/**
 * 运行期基址解析。
 *
 * 应用同时跑在两种形态下：
 * - 普通 Docker 部署：页面在 `/`，接口在 `/api/v1`，WebSocket 在 `/ws/events`；
 * - fnOS 网关部署：页面在 `/app/homepivot`（网关可能带前缀转发，也可能剥掉前缀再转发）。
 *
 * 浏览器端不能假设接口一定是相对路径 `api/v1/...`：页面路径少一个尾部斜杠时，
 * 相对路径会被解析成 `/app/api/v1/...`，在网关前缀下必然 404。
 * 这里在启动时用公开的健康检查接口逐个试探候选基址，命中第一个可用前缀，
 * 之后所有请求与 WebSocket 都基于该基址拼装。
 */

let basePath = "";
let resolving: Promise<string> | null = null;

function candidateBasePaths(): string[] {
  const pathname = window.location.pathname || "/";
  const trimmed = pathname.replace(/\/+$/, "");
  const candidates: string[] = [];
  if (trimmed) {
    candidates.push(trimmed);
    const index = trimmed.lastIndexOf("/");
    if (index > 0) {
      candidates.push(trimmed.slice(0, index));
    }
  }
  candidates.push("");
  return [...new Set(candidates)];
}

export async function resolveBasePath(): Promise<string> {
  for (const candidate of candidateBasePaths()) {
    try {
      const response = await fetch(`${candidate}/api/v1/health`, {
        headers: { Accept: "application/json" }
      });
      if (!response.ok) {
        continue;
      }
      const payload = (await response.json()) as { status?: unknown };
      if (payload && typeof payload.status === "string") {
        basePath = candidate;
        return basePath;
      }
    } catch {
      // 该候选路径不可用，继续尝试下一个。
    }
  }
  basePath = "";
  return basePath;
}

/**
 * 保证基址已解析。
 *
 * 首次渲染时 App 会立刻请求 /auth/me，此时若还没解析网关前缀，
 * 请求会落到站点根路径 `/api/v1/...`，在 fnOS 上返回的是 HTML 页面，
 * 前端再按 JSON 解析就报 `Unexpected token '<'`。
 * 所有接口调用都必须先等这一步完成。
 */
export function ensureBasePath(): Promise<string> {
  if (!resolving) {
    resolving = resolveBasePath();
  }
  return resolving;
}

export function getBasePath(): string {
  return basePath;
}

export function apiUrl(path: string): string {
  return `${basePath}/api/v1${path}`;
}

export function wsUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${basePath}/ws/events`;
}
