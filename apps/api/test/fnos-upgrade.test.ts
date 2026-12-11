import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(new URL("../../../infra/fnos/cmd/upgrade_callback", import.meta.url));
const initPath = fileURLToPath(new URL("../../../infra/fnos/cmd/upgrade_init", import.meta.url));

describe("fnOS 升级回调", () => {
  const bytes = readFileSync(scriptPath);
  const script = bytes.toString("utf8");
  const init = readFileSync(initPath, "utf8");

  it("是可执行的 bash 脚本且字节格式符合 Linux 要求", () => {
    expect(script.startsWith("#!/bin/bash")).toBe(true);
    expect(bytes[0]).not.toBe(0xef);
    expect(bytes.includes(0x0d)).toBe(false);
  });

  it("优先使用 fnOS 官方 TRIM_APPVER，APP_VERSION 仅作兼容兜底", () => {
    // 真机失败原因：fnOS 注入的是 TRIM_APPVER，不是 APP_VERSION。
    expect(script).toContain("TRIM_APPVER");
    expect(script.indexOf("TRIM_APPVER")).toBeLessThan(script.indexOf("APP_VERSION"));
    expect(script).toContain("TRIM_OLD_APPVER");
    expect(init).toContain("TRIM_APPVER");
    expect(init).toContain("STATE_FILE");
    expect(init).toContain("upgrade.env");
  });

  it("manifest 从包根目录等候选路径读取，并保留 compose/package.json 兜底", () => {
    expect(script).toContain("\"${PKG_ROOT}/manifest\"");
    expect(script).toContain("\"/var/apps/${APP_NAME}/manifest\"");
    expect(script).toContain("\"${APP_DIR}/../manifest\"");
    expect(script).toContain("compose_version");
    expect(script).toContain("package_version");
    expect(script).toContain("MANIFEST_CANDIDATES");
  });

  it("失败时输出诊断信息，便于真机定位版本来源", () => {
    expect(script).toContain("版本解析失败，输出诊断信息");
    expect(script).toContain("manifest 候选=");
    expect(script).toContain("target 内容");
  });

  it("拉取版本化镜像并重建容器，兼容 PATH 中缺少 docker 的现场", () => {
    expect(script).toContain("\"$DOCKER\" pull \"${IMAGE_NAME}:${VERSION}\"");
    expect(script).toContain("\"$DOCKER\" rm -f \"$CONTAINER_NAME\"");
    expect(script).toContain("up -d --remove-orphans");
    expect(script).toContain("command -v docker");
    expect(script).toContain("/usr/bin/docker");
  });

  it("始终保留 TRIM_PKGVAR 数据目录，不做递归删除", () => {
    expect(script).toContain("TRIM_PKGVAR");
    expect(script).toContain("DATA_DIR=\"${VAR_DIR}/homepivot\"");
    expect(script).toContain("[ -d \"$DATA_DIR\" ]");
    expect(script).not.toMatch(/rm\s+-rf/);
    expect(script).not.toMatch(/docker\s+volume\s+rm/);
  });
});
