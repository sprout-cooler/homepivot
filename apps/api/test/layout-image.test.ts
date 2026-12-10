import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/app";
import { createContext } from "../src/context";

type Context = ReturnType<typeof createContext>;
type App = Awaited<ReturnType<typeof buildApp>>;
interface Instance { context: Context; app: App; dataDir: string; closed: boolean }

const dirs: string[] = [];
const instances: Instance[] = [];

async function setup(existingDataDir?: string): Promise<Instance> {
  const dataDir = existingDataDir ?? mkdtempSync(join(tmpdir(), "homepivot-layout-"));
  if (!existingDataDir) {
    dirs.push(dataDir);
  }
  const context = createContext({
    dataDir,
    gatewayMode: true,
    gatewayPrefix: "/app/homepivot",
    socketPath: ""
  });
  const app = await buildApp(context);
  const instance: Instance = { context, app, dataDir, closed: false };
  instances.push(instance);
  return instance;
}

async function close(instance: Instance): Promise<void> {
  if (instance.closed) {
    return;
  }
  instance.closed = true;
  await instance.app.close();
  instance.context.store.close();
}

afterEach(async () => {
  while (instances.length > 0) {
    await close(instances.pop() as Instance);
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

const memberHeaders = {
  "x-trim-username": "viewer",
  "x-trim-isadmin": "false"
};

// 1×1 透明 PNG，仅用于验证上传、读取与哈希一致的字节流。
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==",
  "base64"
);

function uploadPayload(data: Buffer, type = "image/png") {
  return { type, data: data.toString("base64") };
}

describe("2D 户型底图", () => {
  it("管理员上传后成员可读取，服务重启后底图仍在", async () => {
    const first = await setup();
    const uploaded = await first.app.inject({
      method: "POST",
      url: "/api/v1/layout/image",
      headers: adminHeaders,
      payload: uploadPayload(PNG)
    });
    expect(uploaded.statusCode).toBe(200);
    const revision = uploaded.json().image as string;
    expect(revision.length).toBeGreaterThan(0);

    const layout = await first.app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(layout.json().image).toBe(revision);

    const memberImage = await first.app.inject({ method: "GET", url: "/api/v1/layout/image", headers: memberHeaders });
    expect(memberImage.statusCode).toBe(200);
    expect(memberImage.headers["content-type"]).toContain("image/png");
    expect(memberImage.rawPayload.equals(PNG)).toBe(true);

    const dataDir = first.dataDir;
    await close(first);

    // 模拟容器重启：同一数据目录重新创建上下文，底图与修订号必须保留。
    const second = await setup(dataDir);
    const restoredLayout = await second.app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(restoredLayout.json().image).toBe(revision);

    const restoredImage = await second.app.inject({ method: "GET", url: "/api/v1/layout/image", headers: adminHeaders });
    expect(restoredImage.statusCode).toBe(200);
    expect(restoredImage.headers["content-type"]).toContain("image/png");
    expect(restoredImage.rawPayload.equals(PNG)).toBe(true);
  });

  it("服务端拒绝不支持的类型、伪造内容和超过 5MB 的图片", async () => {
    const { app } = await setup();

    const unsupported = await app.inject({
      method: "POST",
      url: "/api/v1/layout/image",
      headers: adminHeaders,
      payload: uploadPayload(PNG, "image/gif")
    });
    expect(unsupported.statusCode).toBe(400);
    expect(unsupported.json().error.code).toBe("UNSUPPORTED_IMAGE_TYPE");

    const forged = await app.inject({
      method: "POST",
      url: "/api/v1/layout/image",
      headers: adminHeaders,
      payload: uploadPayload(Buffer.from("this is not an image"))
    });
    expect(forged.statusCode).toBe(400);
    expect(forged.json().error.code).toBe("INVALID_IMAGE");

    const oversize = Buffer.alloc(5 * 1024 * 1024 + 1);
    PNG.copy(oversize);
    const tooLarge = await app.inject({
      method: "POST",
      url: "/api/v1/layout/image",
      headers: adminHeaders,
      payload: uploadPayload(oversize)
    });
    expect(tooLarge.statusCode).toBe(400);
    expect(tooLarge.json().error.code).toBe("IMAGE_TOO_LARGE");
  });

  it("成员不能上传或删除底图", async () => {
    const { app } = await setup();
    const uploaded = await app.inject({
      method: "POST",
      url: "/api/v1/layout/image",
      headers: adminHeaders,
      payload: uploadPayload(PNG)
    });
    expect(uploaded.statusCode).toBe(200);

    const deniedUpload = await app.inject({
      method: "POST",
      url: "/api/v1/layout/image",
      headers: memberHeaders,
      payload: uploadPayload(PNG)
    });
    expect(deniedUpload.statusCode).toBe(403);

    const deniedDelete = await app.inject({
      method: "DELETE",
      url: "/api/v1/layout/image",
      headers: memberHeaders
    });
    expect(deniedDelete.statusCode).toBe(403);
  });

  it("保存布局持久化对齐参数，图片修订号只由服务端决定，删除后清空", async () => {
    const { app } = await setup();
    const uploaded = await app.inject({
      method: "POST",
      url: "/api/v1/layout/image",
      headers: adminHeaders,
      payload: uploadPayload(PNG)
    });
    const revision = uploaded.json().image as string;

    const saved = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: {
        id: "main",
        name: "默认户型",
        image: "https://evil.example/forged.png",
        imageOpacity: 0.4,
        imageX: 120,
        imageY: -40,
        imageScale: 1.6,
        width: 1000,
        height: 700,
        scale: null,
        rooms: [],
        devices: []
      }
    });
    expect(saved.statusCode).toBe(200);
    const body = saved.json();
    expect(body.image).toBe(revision);
    expect(body.imageOpacity).toBe(0.4);
    expect(body.imageX).toBe(120);
    expect(body.imageY).toBe(-40);
    expect(body.imageScale).toBe(1.6);

    const deleted = await app.inject({
      method: "DELETE",
      url: "/api/v1/layout/image",
      headers: adminHeaders
    });
    expect(deleted.statusCode).toBe(200);

    const layout = await app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(layout.json().image).toBeNull();

    const image = await app.inject({ method: "GET", url: "/api/v1/layout/image", headers: adminHeaders });
    expect(image.statusCode).toBe(404);
    expect(image.json().error.code).toBe("IMAGE_NOT_FOUND");
  });

  it("保存房间位置与尺寸后读回一致", async () => {
    const { app } = await setup();
    const rooms = [
      { id: "room-living", name: "客厅", x: 120, y: 80, width: 300, height: 200 },
      { id: "room-bed", name: "卧室", x: 460, y: 90, width: 240, height: 180 }
    ];

    const saved = await app.inject({
      method: "PUT",
      url: "/api/v1/layout",
      headers: adminHeaders,
      payload: {
        id: "main",
        name: "默认户型",
        image: null,
        imageOpacity: 0.85,
        imageX: 0,
        imageY: 0,
        imageScale: 1,
        width: 1000,
        height: 700,
        scale: null,
        calibration: null,
        rooms,
        devices: []
      }
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().rooms).toEqual(rooms);

    const read = await app.inject({ method: "GET", url: "/api/v1/layout", headers: adminHeaders });
    expect(read.json().rooms).toEqual(rooms);
  });
});
