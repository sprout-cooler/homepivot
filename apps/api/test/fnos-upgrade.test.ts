import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(new URL("../../../infra/fnos/cmd/upgrade_callback", import.meta.url));

describe("fnOS 升级回调", () => {
  const bytes = readFileSync(scriptPath);
  const script = bytes.toString("utf8");

  it("是可执行的 bash 脚本且字节格式符合 Linux 要求", () => {
    expect(script.startsWith("#!/bin/bash")).toBe(true);
    expect(bytes[0]).not.toBe(0xef);
    expect(bytes.includes(0x0d)).toBe(false);
  });

  it("拉取版本化镜像并重建容器", () => {
    expect(script).toContain("docker pull \"${IMAGE_NAME}:${VERSION}\"");
    expect(script).toContain("docker rm -f \"$CONTAINER_NAME\"");
    expect(script).toContain("up -d --remove-orphans");
    expect(script).toContain("APP_VERSION");
    expect(script).toContain("manifest");
  });

  it("始终保留 TRIM_PKGVAR 数据目录，不做递归删除", () => {
    expect(script).toContain("TRIM_PKGVAR");
    expect(script).toContain("DATA_DIR=\"${VAR_DIR}/homepivot\"");
    expect(script).toContain("[ -d \"$DATA_DIR\" ]");
    expect(script).not.toMatch(/rm\s+-rf/);
    expect(script).not.toMatch(/docker\s+volume\s+rm/);
  });
});
