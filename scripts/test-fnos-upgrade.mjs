import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/**
 * 在真实 Linux bash 中复现 fnOS 升级回调的版本解析、容器重建与失败保护。
 *
 * 本机（Windows）没有 bash，所以用 Docker 运行 bash:5，并在容器内用有状态的假 docker
 * 模拟容器、镜像、拉取与 compose 结果。覆盖：
 *   1. fnOS 注入 TRIM_APPVER（官方行为）
 *   2. callback 环境缺少 TRIM_APPVER，但 upgrade_init 状态文件可用
 *   3. 包根 manifest / /var/apps/<app>/manifest
 *   4. 新包 compose 镜像 tag 兜底
 *   5. 所有版本来源缺失时失败并输出诊断
 *   6. 镜像拉取失败：不删旧容器，旧版本继续运行
 *   7. 新容器启动失败：回滚旧镜像成功
 *   8. 回滚失败：旧镜像不可用，数据仍保留
 *   9. 重复执行：已在目标版本时直接成功退出，不触碰现场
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
  mkdir -p "$WORK/pkg/cmd" "$WORK/pkg/var/homepivot" "$WORK/pkg/target/docker" "$WORK/bin" "$WORK/state"
  cp "$SRC/upgrade_init" "$SRC/upgrade_callback" "$WORK/pkg/cmd/"
  printf 'keep-me' > "$WORK/pkg/var/homepivot/data.marker"
  set_state image "kwink/homepivot:0.3.0"
  set_state running "true"
  set_state health "healthy"
  set_state old_image_exists "1"
  set_state target_image_exists "0"
  set_state pull_mode "ok"
  set_state compose_target_mode "ok"
  set_state manifest_available "1"
  set_state network "trim-default"
  cat > "$WORK/bin/docker" <<'FAKE'
#!/bin/sh
LOG=/work/docker.log
STATE=/work/state
echo "$@" >> "$LOG"

st() { cat "$STATE/$1" 2>/dev/null || echo "$2"; }
setst() { printf '%s' "$2" > "$STATE/$1"; }

case "$1" in
  inspect)
    case "\${3:-}" in
      *State.Health*) st health "healthy" ;;
      *Config.Image*) st image "kwink/homepivot:0.3.0" ;;
      *State.Running*) st running "true" ;;
      *) echo "{}" ;;
    esac
    ;;
  image)
    img="\${3:-}"
    case "$img" in
      *:0.3.1) [ "$(st target_image_exists 0)" = "1" ] || exit 1 ;;
      *:0.3.0) [ "$(st old_image_exists 1)" = "1" ] || exit 1 ;;
    esac
    ;;
  manifest)
    [ "$(st manifest_available 1)" = "1" ] || exit 1
    ;;
  pull)
    [ "$(st pull_mode ok)" = "ok" ] || exit 1
    setst target_image_exists "1"
    ;;
  rm)
    setst running "false"
    ;;
  compose)
    if [ "\${2:-}" = "version" ]; then
      exit 0
    fi
    if [ "\${APP_VERSION:-}" = "0.3.1" ]; then
      [ "$(st compose_target_mode ok)" = "ok" ] || exit 1
      setst image "kwink/homepivot:0.3.1"
      setst target_image_exists "1"
      setst running "true"
    else
      [ "$(st old_image_exists 1)" = "1" ] || exit 1
      setst image "kwink/homepivot:\${APP_VERSION:-0.3.0}"
      setst running "true"
    fi
    ;;
  network)
    if [ "\${2:-}" = "inspect" ] && [ "\${3:-}" = "trim-default" ]; then
      [ "$(st network trim-default)" = "trim-default" ] || exit 1
    fi
    ;;
esac
exit 0
FAKE
  chmod +x "$WORK/bin/docker" "$WORK/pkg/cmd/upgrade_init" "$WORK/pkg/cmd/upgrade_callback"
  : > "$WORK/docker.log"
}

set_state() { printf '%s' "$2" > "$WORK/state/$1"; }
get_state() { cat "$WORK/state/$1" 2>/dev/null; }

write_compose() {
  cat > "$WORK/pkg/target/docker/docker-compose.yaml" <<'YAML'
services:
  homepivot-api:
    image: kwink/homepivot:\${APP_VERSION:-0.3.1}
YAML
}

run_init() {
  env -i PATH="/work/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" HOME=/root TRIM_APPNAME=homepivot TRIM_APPDEST="$WORK/pkg/target" TRIM_PKGVAR="$WORK/pkg/var" TRIM_TEMP_LOGFILE="$WORK/upgrade.log" "$@" bash "$WORK/pkg/cmd/upgrade_init"
}

run_callback() {
  env -i PATH="/work/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" HOME=/root TRIM_APPNAME=homepivot TRIM_APPDEST="$WORK/pkg/target" TRIM_PKGVAR="$WORK/pkg/var" TRIM_TEMP_LOGFILE="$WORK/upgrade.log" "$@" bash "$WORK/pkg/cmd/upgrade_callback"
}

logtail() {
  tr '\\n' ';' < "$WORK/upgrade.log" 2>/dev/null
}

calltail() {
  tr '\\n' ';' < "$WORK/docker.log" 2>/dev/null
}

check_success() {
  local name="$1"
  if grep -q 'pull kwink/homepivot:0.3.1' "$WORK/docker.log" \\
    && grep -q 'rm -f homepivot-api' "$WORK/docker.log" \\
    && [ -f "$WORK/pkg/var/homepivot/data.marker" ]; then
    ok "$name"
  else
    bad "$name（docker.log: $(calltail); 升级日志：$(logtail)）"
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

# 场景 3：包根目录 manifest
prepare
write_compose
printf 'version=0.3.1\\n' > "$WORK/pkg/manifest"
run_callback TRIM_OLD_APPVER=0.3.0
check_success "从包根 manifest 读取版本号"

# 场景 4：fnOS 固定安装路径 /var/apps/homepivot/manifest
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
run_callback TRIM_OLD_APPVER=0.3.0
CALLBACK_EXIT=$?
if [ "$CALLBACK_EXIT" -ne 0 ] \\
  && grep -q '版本解析失败，输出诊断信息' "$WORK/upgrade.log" \\
  && grep -q 'manifest 候选=' "$WORK/upgrade.log" \\
  && [ -f "$WORK/pkg/var/homepivot/data.marker" ] \\
  && ! grep -q 'pull ' "$WORK/docker.log"; then
  ok "版本缺失时失败并保留数据、输出诊断"
else
  bad "版本缺失时失败路径不符合预期（exit=$CALLBACK_EXIT; 日志：$(logtail)）"
fi

# 场景 7：目标镜像拉取失败，不删除旧容器，旧版本继续运行
prepare
write_compose
set_state pull_mode "fail"
run_callback TRIM_APPVER=0.3.1 TRIM_OLD_APPVER=0.3.0
CALLBACK_EXIT=$?
if [ "$CALLBACK_EXIT" -ne 0 ] \\
  && grep -q '拉取镜像 kwink/homepivot:0.3.1 失败' "$WORK/upgrade.log" \\
  && ! grep -q 'rm -f homepivot-api' "$WORK/docker.log" \\
  && [ "$(get_state running)" = "true" ] \\
  && [ "$(get_state image)" = "kwink/homepivot:0.3.0" ] \\
  && [ -f "$WORK/pkg/var/homepivot/data.marker" ]; then
  ok "拉取失败时旧容器保持运行、未删除数据"
else
  bad "拉取失败保护不符合预期（exit=$CALLBACK_EXIT; docker.log: $(calltail); 日志：$(logtail)）"
fi

# 场景 8：新版本重建失败，用旧镜像 tag 回滚成功
prepare
write_compose
set_state compose_target_mode "fail"
run_callback TRIM_APPVER=0.3.1 TRIM_OLD_APPVER=0.3.0
CALLBACK_EXIT=$?
if [ "$CALLBACK_EXIT" -ne 0 ] \\
  && grep -q '回滚成功：已恢复 kwink/homepivot:0.3.0' "$WORK/upgrade.log" \\
  && [ "$(get_state image)" = "kwink/homepivot:0.3.0" ] \\
  && [ "$(get_state running)" = "true" ] \\
  && [ -f "$WORK/pkg/var/homepivot/data.marker" ]; then
  ok "新容器启动失败时回滚旧版本成功"
else
  bad "回滚成功场景不符合预期（exit=$CALLBACK_EXIT; docker.log: $(calltail); 日志：$(logtail)）"
fi

# 场景 9：回滚也失败（旧镜像不可用），数据仍保留
prepare
write_compose
set_state compose_target_mode "fail"
set_state old_image_exists "0"
run_callback TRIM_APPVER=0.3.1 TRIM_OLD_APPVER=0.3.0
CALLBACK_EXIT=$?
if [ "$CALLBACK_EXIT" -ne 0 ] \\
  && grep -q '回滚失败：旧镜像 kwink/homepivot:0.3.0 不在本地' "$WORK/upgrade.log" \\
  && [ -f "$WORK/pkg/var/homepivot/data.marker" ]; then
  ok "回滚失败时明确报错且数据未被删除"
else
  bad "回滚失败场景不符合预期（exit=$CALLBACK_EXIT; docker.log: $(calltail); 日志：$(logtail)）"
fi

# 场景 10：重复执行 callback，已在目标版本时幂等退出
prepare
write_compose
set_state image "kwink/homepivot:0.3.1"
set_state running "true"
set_state target_image_exists "1"
run_callback TRIM_APPVER=0.3.1 TRIM_OLD_APPVER=0.3.0
CALLBACK_EXIT=$?
if [ "$CALLBACK_EXIT" -eq 0 ] \\
  && grep -q '幂等退出' "$WORK/upgrade.log" \\
  && ! grep -q 'pull ' "$WORK/docker.log" \\
  && ! grep -q 'rm -f' "$WORK/docker.log" \\
  && ! grep -q 'compose -f' "$WORK/docker.log" \\
  && [ "$(get_state image)" = "kwink/homepivot:0.3.1" ] \\
  && [ "$(get_state running)" = "true" ] \\
  && [ -f "$WORK/pkg/var/homepivot/data.marker" ]; then
  ok "重复执行时幂等成功，不触碰现场"
else
  bad "幂等场景不符合预期（exit=$CALLBACK_EXIT; docker.log: $(calltail); 日志：$(logtail)）"
fi

# 场景 11：系统没有 trim-default，升级回退 Docker 内置 bridge
prepare
write_compose
set_state network "missing"
run_callback TRIM_APPVER=0.3.1 TRIM_OLD_APPVER=0.3.0
CALLBACK_EXIT=$?
if [ "$CALLBACK_EXIT" -eq 0 ] \\
  && grep -q 'trim-default 不存在，回退 Docker 内置 bridge' "$WORK/upgrade.log" \\
  && grep -q 'HOMEPIVOT_DOCKER_NETWORK=bridge' "$WORK/pkg/target/docker/.env" \\
  && [ -f "$WORK/pkg/var/homepivot/data.marker" ]; then
  ok "trim-default 缺失时回退内置 bridge"
else
  bad "网络回退场景不符合预期（exit=$CALLBACK_EXIT; docker.log: $(calltail); 日志：$(logtail)）"
fi

# 场景 12：系统存在 trim-default，升级复用系统网络
prepare
write_compose
run_callback TRIM_APPVER=0.3.1 TRIM_OLD_APPVER=0.3.0
CALLBACK_EXIT=$?
if [ "$CALLBACK_EXIT" -eq 0 ] \\
  && grep -q 'Docker 网络：trim-default' "$WORK/upgrade.log" \\
  && grep -q 'HOMEPIVOT_DOCKER_NETWORK=trim-default' "$WORK/pkg/target/docker/.env"; then
  ok "trim-default 存在时复用系统网络"
else
  bad "系统网络场景不符合预期（exit=$CALLBACK_EXIT; docker.log: $(calltail); 日志：$(logtail)）"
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
