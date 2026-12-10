import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../src/api";

describe("网关前缀下的接口地址", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("首次调用接口前先解析前缀，认证请求不会落到站点根路径", async () => {
    vi.stubGlobal("window", {
      location: { pathname: "/app/homepivot", protocol: "http:", host: "nas.local" }
    });

    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith("/api/v1/health")) {
        return new Response(JSON.stringify({ status: "ok" }), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      }
      return new Response(JSON.stringify({ user: { username: "admin" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await api<{ user: { username: string } }>("/auth/init", {
      method: "POST",
      body: "{}"
    });

    expect(calls[0]).toBe("/app/homepivot/api/v1/health");
    expect(calls[1]).toBe("/app/homepivot/api/v1/auth/init");
    expect(result.user.username).toBe("admin");
  });
});
