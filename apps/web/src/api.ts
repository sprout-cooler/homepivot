import { apiUrl, ensureBasePath } from "./runtime";

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  await ensureBasePath();
  // 只有真的带 body 时才声明 JSON：DELETE 之类的空 body 请求若带上
  // Content-Type: application/json，服务端会按空 JSON 解析并报框架级错误
  // 「Body cannot be empty when content-type is set to 'application/json'」。
  const hasBody = init.body !== undefined && init.body !== null && init.body !== "";
  const response = await fetch(apiUrl(path), {
    credentials: "same-origin",
    ...init,
    headers: {
      ...(hasBody ? { "Content-Type": "application/json" } : {}),
      ...(init.headers ?? {})
    }
  });
  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const error = payload?.error ?? {};
    throw new ApiError(response.status, error.code ?? "REQUEST_FAILED", error.message ?? `请求失败：${response.status}`);
  }
  return payload as T;
}
