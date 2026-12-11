import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/**
 * 在真实 Linux bash 中复现 fnOS 升级回调的版本解析与容器重建。
 *
 * 本机（Windows）没有 bash，所以用 Docker 运行 bash:5，并在容器内用假的 docker
 * 记录调用参数。覆盖四种真实现场：
 *   1. fnOS 注入 TRIM_APPVER（官方行为）
 *   2. callback 环境缺少 TRIM_APPVER，但 upgrade_init 状态文件/manifest 可用
 *   3. 只有新包 compose 的镜像默认 tag 可用
 *   4. 所有版本来源都缺失时，明确失败并输出诊断，不删除数据
 */

const repo = resolve(import.meta.dirname, "..").replace(/\\/g, "/");
const temp = mkdtempSync(join(tmpdir(), "homepivot-fnos-upgrade-"));
const harnessPath = join(temp, "harness.sh");

const harness = `#!/bin/bash
set -u

SRC=/src/infra/fnos/cmd
WORK=/work
PASS=0
FAIL=0

ok() { PASS=$((PASS + 1)); echo "PASS: $*"; }
bad() { FAIL=$((FAIL + 1)); echo "FAIL: $*"; }

prepare() {
  rm -rf "$WORK"
  mkdir -p "$WORK/pkg/cmd" "$WORK/pkg/var/homepivot" "$WORK/pkg/target/docker" "$WORK/bin"
  cp "$SRC/upgrade_init" "$SRC/upgrade_callback" "$WORK/pkg/cmd/"
  printf 'keep-me' > "$WORK/pkg/var/homepivot/data.marker"
  cat > "$WORK/bin/docker" <<'FAKE'
#!/bin/sh
echo "$@" >> /work/docker.log
case "\${1:-}" in
  pull|rm) exit 0 ;;
  inspect) echo true; exit 0 ;;
  compose) exit 0 ;;
esac
exit 0
FAKE
  chmod +x "$WORK/bin/docker" "$WORK/pkg/cmd/upgrade_init" "$WORK/pkg/cmd/upgrade_callback"
  : > "$WORK/docker.log"
}

write_compose() {
  cat > "$WORK/pkg/target/docker/docker-compose.yaml" <<'YAML'
services:
  homepivot-api:
    image: kwink/homepivot:\${APP_VERSION:-0.3.1}
YAML
}

run_init() {
  env -i PATH="/work/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" HOME=/root \
    TRIM_APPNAME=homepivot TRIM_APPDEST="$WORK/pkg/target" TRIM_PKGVAR="$WORK/pkg/var" \
    TRIM_TEMP_LOGFILE="$WORK/upgrade.log" "$@" \
    bash "$WORK/pkg/cmd/upgrade_init"
}

run_callback() {
  env -i PATH="/work/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" HOME=/root \
    TRIM_APPNAME=homepivot TRIM_APPDEST="$WORK/pkg/target" TRIM_PKGVAR="$WORK/pkg/var" \
    TRIM_TEMP_LOGFILE="$WORK/upgrade.log" "$@" \
    bash "$WORK/pkg/cmd/upgrade_callback"
}

check_success() {
  local name="$1"
  if grep -q 'pull kwink/homepivot:0.3.1' "$WORK/docker.log" \\
    && grep -q 'rm -f homepivot-api' "$WORK/docker.log" \\
    && [ -f "$WORK/pkg/var/homepivot/data.marker" ]; then
    ok "$name"
  else
    local calls logtail
    calls=$(tr '\\n' ';' < "$WORK/docker.log")
    logtail=$(tr '\\n' ';' < "$WORK/upgrade.log" 2>/dev/null)
    bad "$name（docker.log: $calls; 升级日志：$logtail）"
  fi
}

# 场景 1：fnOS 官方注入 TRIM_APPVER
prepare
write_compose
run_init TRIM_APPVER=0.3.1 TRIM_OLD_APPVER=0.3.0
run_callback TRIM_APPVER=0.3.1 TRIM_OLD_APPVER=0.3.0
check_success "TRIM_APPVER 可用时直接使用官方版本号"

# 场景 2：callback 没有 TRIM_APPVER，但 upgrade_init 状态文件可用
prepare
write_compose
run_init TRIM_APPVER=0.3.1 TRIM_OLD_APPVER=0.3.0
run_callback TRIM_OLD_APPVER=0.3.0
check_success "缺少 TRIM_APPVER 时从 upgrade_init 状态文件读取"

# 场景 3：没有状态文件，但新包根目录（/var/apps/homepivot/manifest）有 manifest
prepare
write_compose
printf 'version=0.3.1\\n' > "$WORK/pkg/manifest"
run_callback TRIM_OLD_APPVER=0.3.0
check_success "从包根 manifest 读取版本号"

# 场景 4：使用 fnOS 固定安装路径 /var/apps/homepivot/manifest
prepare
write_compose
mkdir -p /var/apps/homepivot
printf 'version=0.3.1\\n' > /var/apps/homepivot/manifest
run_callback TRIM_OLD_APPVER=0.3.0
check_success "从 /var/apps/<app>/manifest 读取版本号"
rm -rf /var/apps/homepivot

# 场景 5：没有状态文件/manifest，只有新包 compose 的镜像 tag
prepare
write_compose
run_callback TRIM_OLD_APPVER=0.3.0
check_success "最后从新包 compose 镜像 tag 兜底"

# 场景 6：所有来源缺失，必须失败且给出诊断，不删除数据
prepare
run_init
run_callback TRIM_OLD_APPVER=0.3.0
CALLBACK_EXIT=$?
if [ "$CALLBACK_EXIT" -ne 0 ] \\
  && grep -q '版本解析失败，输出诊断信息' "$WORK/upgrade.log" \\
  && grep -q 'manifest 候选=' "$WORK/upgrade.log" \\
  && [ -f "$WORK/pkg/var/homepivot/data.marker" ] \\
  && ! grep -q 'pull ' "$WORK/docker.log"; then
  ok "版本缺失时失败并保留数据、输出诊断"
else
  LOGTAIL=$(tr '\\n' ';' < "$WORK/upgrade.log" 2>/dev/null)
  bad "版本缺失时的失败路径不符合预期（exit=$CALLBACK_EXIT; 日志：$LOGTAIL）"
fi

echo "结果：PASS=$PASS FAIL=$FAIL"
[ "$FAIL" -eq 0 ]
`;

writeFileSync(harnessPath, harness.replace(/\r\n/g, "\n"), "utf8");
if (process.env.KEEP_HARNESS === "1") {
  console.log(`harness: ${harnessPath}`);
}

try {
  const result = spawnSync(
    "docker",
    [
      "run",
      "--rm",
      "-v", `${repo}:/src:ro`,
      "-v", `${temp.replace(/\\/g, "/")}:/test`,
      "bash:5",
      "bash", "/test/harness.sh"
    ],
    { stdio: "inherit" }
  );
  if (result.error) {
    throw result.error;
  }
  process.exit(result.status ?? 1);
} finally {
  if (process.env.KEEP_HARNESS === "1") {
    console.log(`保留现场：${harnessPath}`);
  } else {
    rmSync(temp, { recursive: true, force: true });
  }
}
