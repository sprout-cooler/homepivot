import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AppContext } from "./context.js";

export const MAX_LAYOUT_IMAGE_BYTES = 5 * 1024 * 1024;
export const LAYOUT_IMAGE_SETTING = "layoutImage";

export const LAYOUT_IMAGE_TYPES: Record<string, { ext: string; matches: (buffer: Buffer) => boolean }> = {
  "image/png": {
    ext: "png",
    matches: (buffer) => buffer.length >= 8
      && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  },
  "image/jpeg": {
    ext: "jpg",
    matches: (buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  },
  "image/webp": {
    ext: "webp",
    matches: (buffer) => buffer.length >= 12
      && buffer.toString("ascii", 0, 4) === "RIFF"
      && buffer.toString("ascii", 8, 12) === "WEBP"
  }
};

export interface LayoutImageMeta {
  file: string;
  contentType: string;
  size: number;
  revision: string;
  updatedAt: string;
}

function imageError(code: string, message: string): Error {
  return Object.assign(new Error(message), { statusCode: 400, code });
}

export function layoutImageDir(context: AppContext): string {
  return join(context.options.dataDir, "layout");
}

export function readLayoutImageMeta(context: AppContext): LayoutImageMeta | null {
  return context.store.getSetting<LayoutImageMeta | null>(LAYOUT_IMAGE_SETTING, null) ?? null;
}

/** 校验并解码前端提交的 base64 图片，返回可直接落盘的字节与扩展名。 */
export function validateLayoutImagePayload(contentType: string, encoded: string): {
  buffer: Buffer;
  contentType: string;
  ext: string;
} {
  const definition = LAYOUT_IMAGE_TYPES[contentType];
  if (!definition) {
    throw imageError("UNSUPPORTED_IMAGE_TYPE", "底图仅支持 PNG / JPEG / WebP 图片");
  }
  const buffer = Buffer.from(encoded, "base64");
  if (buffer.length === 0) {
    throw imageError("INVALID_IMAGE", "图片内容为空");
  }
  if (buffer.length > MAX_LAYOUT_IMAGE_BYTES) {
    throw imageError("IMAGE_TOO_LARGE", "底图不能超过 5MB");
  }
  if (!definition.matches(buffer)) {
    throw imageError("INVALID_IMAGE", "图片内容与声明的类型不符");
  }
  return { buffer, contentType, ext: definition.ext };
}

/**
 * 固定文件名 + 清理旧扩展名，切换图片格式时不会残留旧文件。
 * 写入成功后更新 settings 中的修订元数据，供读取接口判断缓存与对齐参数是否过期。
 */
export function replaceLayoutImage(context: AppContext, buffer: Buffer, contentType: string, ext: string): LayoutImageMeta {
  const dir = layoutImageDir(context);
  mkdirSync(dir, { recursive: true });
  for (const name of readdirSync(dir)) {
    if (name.startsWith("floorplan.")) {
      rmSync(join(dir, name), { force: true });
    }
  }
  const file = `floorplan.${ext}`;
  writeFileSync(join(dir, file), buffer);
  const meta: LayoutImageMeta = {
    file,
    contentType,
    size: buffer.length,
    revision: `${Date.now()}-${buffer.length}`,
    updatedAt: new Date().toISOString()
  };
  context.store.setSetting(LAYOUT_IMAGE_SETTING, meta);
  return meta;
}

/** 删除底图文件与元数据；不存在时也保持幂等。 */
export function removeLayoutImage(context: AppContext): boolean {
  const meta = readLayoutImageMeta(context);
  if (!meta) {
    context.store.db.prepare("DELETE FROM settings WHERE key = ?").run(LAYOUT_IMAGE_SETTING);
    return false;
  }
  rmSync(join(layoutImageDir(context), meta.file), { force: true });
  context.store.db.prepare("DELETE FROM settings WHERE key = ?").run(LAYOUT_IMAGE_SETTING);
  return true;
}

export function readLayoutImageBytes(context: AppContext, meta: LayoutImageMeta): Buffer | null {
  try {
    return readFileSync(join(layoutImageDir(context), meta.file));
  } catch {
    return null;
  }
}
