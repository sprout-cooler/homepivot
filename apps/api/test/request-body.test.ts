import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/app";
import { createContext } from "../src/context";

type Context = ReturnType<typeof createContext>;
type App = Awaited<ReturnType<typeof buildApp>>;
interface Instance { context: Context; app: App; dataDir: string }

const dirs: string[] = [];
const instances: Instance[] = [];

async function setup(): Promise<Instance> {
  const dataDir = mkdtempSync(join(tmpdir(), "homepivot-body-"));
  dirs.push(dataDir);
  const context = createContext({
    dataDir,
    gatewayMode: true,
    gatewayPrefix: "/app/homepivot",
    socketPath: ""
  });
  const app = await buildApp(context);
  const instance = { context, app, dataDir };
  instances.push(instance);
  return instance;
}

afterEach(async () => {
  while (instances.length > 0) {
    const instance = instances.pop() as Instance;
    await instance.app.close();
    instance.context.store.close();
  }
  while (dirs.length > 0) {
    rmSync(dirs.pop() as string, { recursive: true, force: true });
  }
});

const adminHeaders = {
  "x-trim-username": "admin",
  "x-trim-isadmin": "true",
  "x-trim-userid": "1000"
};

describe("空请求体", () => {
  it("声明 JSON 却发空 body 时给出明确错误，而不是框架级报错", async () => {
    const instance = await setup();
    const response = await instance.app.inject({
      method: "DELETE",
      url: "/api/v1/layout/image",
      headers: { ...adminHeaders, "content-type": "application/json" },
      payload: ""
    });
    expect(response.statusCode).toBe(400);
    const payload = response.json() as { error?: { code?: string; message?: string } };
    expect(payload.error?.code).toBe("EMPTY_JSON_BODY");
    expect(payload.error?.message).toContain("请求体为空");
    expect(payload.error?.message ?? "").not.toContain("Body cannot be empty");
  });

  it("不带 Content-Type 的空 body 删除请求正常执行", async () => {
    const instance = await setup();
    const response = await instance.app.inject({
      method: "DELETE",
      url: "/api/v1/layout/image",
      headers: adminHeaders
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
  });

  it("非法 JSON 给出可读错误", async () => {
    const instance = await setup();
    const response = await instance.app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: { ...adminHeaders, "content-type": "application/json" },
      payload: "{"
    });
    expect(response.statusCode).toBe(400);
    const payload = response.json() as { error?: { code?: string; message?: string } };
    expect(payload.error?.code).toBe("INVALID_JSON_BODY");
    expect(payload.error?.message).toContain("JSON");
  });
});
