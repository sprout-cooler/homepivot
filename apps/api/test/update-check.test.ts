import { afterEach, describe, expect, it, vi } from "vitest";
import { checkUpdate, compareVersion } from "../src/update-check";
import { APP_VERSION } from "../src/version";

/**
 * 「检查更新」· 负向单元测试
 *
 * 只打桩网络层（vi.stubGlobal("fetch")），不改生产函数签名，也不访问外网：
 * 上游 404 / 超时 / 网络错误 / 200 但无版本号，都必须「降级返回 ok:false」而不是抛异常。
 * 这是前端能把提示降级成「请到应用中心更新」的前提 —— 抛出去就变成 5xx，
 * 用户看到的是报错白屏而不是温和提示。
 */

/** 按被测代码的真实读法伪造 Response：只用到 status / ok / json() */
function fakeResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("checkUpdate 的降级契约（失败一律返回 ok:false，不抛异常）", () => {
  it("上游 404 → ok:false / reason=no-release，releaseUrl 非空", async () => {
    const fetchStub = vi.fn(async () => fakeResponse(404, { message: "Not Found" }));
    vi.stubGlobal("fetch", fetchStub);

    const result = await checkUpdate();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("no-release");
    expect(result.releaseUrl.length).toBeGreaterThan(0);
    expect(result.message.length).toBeGreaterThan(0);
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("上游超时（AbortSignal.timeout 触发）→ ok:false / reason=network", async () => {
    const timeoutError = Object.assign(new Error("The operation was aborted due to timeout"), {
      name: "TimeoutError",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw timeoutError;
      })
    );

    const result = await checkUpdate();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("network");
  });

  it("上游网络错误（fetch failed）→ ok:false / reason=network", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      })
    );

    const result = await checkUpdate();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("network");
  });

  it("上游 200 但返回空对象（无 tag_name / name）→ ok:false / reason=empty", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => fakeResponse(200, {})));

    const result = await checkUpdate();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("empty");
    expect(result.releaseUrl.length).toBeGreaterThan(0);
  });

  it("上游 200 且 tag_name 为空串 → ok:false / reason=empty", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => fakeResponse(200, { tag_name: "   " })));

    const result = await checkUpdate();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("empty");
  });

  it("对照：上游 200 且有更高 tag_name → ok:true / hasUpdate:true", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => fakeResponse(200, { tag_name: "v99.0.0", body: "notes" }))
    );

    const result = await checkUpdate();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.current).toBe(APP_VERSION);
    expect(result.latest).toBe("99.0.0");
    expect(result.hasUpdate).toBe(true);
    expect(result.notes).toBe("notes");
  });

  it("对照：上游 tag_name 低于当前版本 → ok:true / hasUpdate:false", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => fakeResponse(200, { tag_name: "v0.0.1" })));

    const result = await checkUpdate();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.hasUpdate).toBe(false);
  });

  it("上游 200 但不是合法 JSON（HTML 错误页）→ ok:false / reason=network", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError("Unexpected token '<'");
        },
      }))
    );

    const result = await checkUpdate();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("network");
  });
});

describe("compareVersion 边界（按数字段比较，不是字符串比较）", () => {
  it("1.0.10 > 1.0.9", () => {
    expect(compareVersion("1.0.10", "1.0.9")).toBe(1);
    expect(compareVersion("1.0.9", "1.0.10")).toBe(-1);
  });

  it("段数不同按缺省 0 补齐：0.2 == 0.2.0", () => {
    expect(compareVersion("0.2", "0.2.0")).toBe(0);
  });

  it("v 前缀与空白不影响结果", () => {
    expect(compareVersion(" v1.2.3 ", "1.2.3")).toBe(0);
    expect(compareVersion("V2.0.0", "1.9.9")).toBe(1);
  });
});
