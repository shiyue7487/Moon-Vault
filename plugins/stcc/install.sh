#!/usr/bin/env bash
# STCC 服务端插件 · Linux / macOS / Android Termux 安装脚本
# 作用：把插件装进酒馆 plugins/stcc，并在征得你确认后才开启 enableServerPlugins。
# 本脚本不会在未经确认的情况下修改 config.yaml。
set -e

REPO_URL='https://github.com/shiyue7487/Moon-Vault.git'
BRANCH='stcc-server'
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

find_st_root() {
  local dir="$SCRIPT_DIR"
  for _ in 1 2 3 4 5 6 7 8; do
    if [ -f "$dir/config.yaml" ]; then printf '%s' "$dir"; return 0; fi
    dir="$(dirname "$dir")"
    [ "$dir" = "/" ] && break
  done
  return 1
}

echo '================ STCC 服务端插件安装 ================'
ST_ROOT="$(find_st_root)" || ST_ROOT=''
if [ -z "$ST_ROOT" ]; then
  printf '没有自动找到酒馆根目录（往上层找不到 config.yaml）。'
  read -r -p '请输入酒馆根目录路径（例如 ~/SillyTavern）: ' ST_ROOT
fi
if [ ! -f "$ST_ROOT/config.yaml" ]; then
  echo "路径不对：$ST_ROOT 里没有 config.yaml" >&2
  exit 1
fi
echo "酒馆根目录：$ST_ROOT"

# 1. 安装插件目录
PLUGIN_DIR="$ST_ROOT/plugins/stcc"
if [ "$SCRIPT_DIR" = "$PLUGIN_DIR" ]; then
  echo '插件已经在 plugins/stcc，跳过复制。'
elif [ -d "$PLUGIN_DIR" ]; then
  if command -v git >/dev/null 2>&1 && git -C "$PLUGIN_DIR" pull --ff-only; then
    :
  else
    echo '已存在 plugins/stcc 且未能 git 更新，保留现有文件。'
  fi
elif command -v git >/dev/null 2>&1; then
  echo '正在从 GitHub 克隆插件（之后酒馆每次启动会自动更新它）…'
  mkdir -p "$ST_ROOT/plugins"
  if ! git clone -b "$BRANCH" --depth 1 "$REPO_URL" "$PLUGIN_DIR"; then
    echo '克隆失败，改用复制本目录的方式安装（以后更新需重跑本脚本）。'
    mkdir -p "$PLUGIN_DIR"
    cp -r "$SCRIPT_DIR/." "$PLUGIN_DIR/"
  fi
else
  echo '本机没有 git，改用复制本目录的方式安装。'
  mkdir -p "$PLUGIN_DIR"
  cp -r "$SCRIPT_DIR/." "$PLUGIN_DIR/"
fi
echo "插件目录：$PLUGIN_DIR"

# 2. 检查 enableServerPlugins（未经确认不修改）
CONFIG="$ST_ROOT/config.yaml"
if grep -qE '^enableServerPlugins:[[:space:]]*true' "$CONFIG"; then
  echo 'enableServerPlugins 已开启。'
elif grep -qE '^enableServerPlugins:[[:space:]]*false' "$CONFIG"; then
  echo '检测到 enableServerPlugins: false —— 不开启的话插件不会加载。'
  if [ "$1" = "--auto" ]; then
    answer=y
    echo '（--auto 模式：自动确认开启，原文件会先备份。）'
  else
    read -r -p '要我帮你开启吗？会先把 config.yaml 备份一份 (y/N): ' answer
  fi
  case "$answer" in
    [yY]*)
      cp "$CONFIG" "$CONFIG.bak-stcc-$(date +%Y%m%d-%H%M%S)"
      sed -i 's/^enableServerPlugins:[[:space:]]*false/enableServerPlugins: true/' "$CONFIG"
      echo '已开启。'
      ;;
    *)
      echo '好的，没有改动。请之后手动把 config.yaml 里 enableServerPlugins 改成 true。'
      ;;
  esac
else
  echo 'config.yaml 里没找到 enableServerPlugins 这一行，请手动添加一行：enableServerPlugins: true'
fi

echo
echo '安装完成。最后两步：'
echo '  1. 重启酒馆（Ctrl+C 后重新 node server.js）。'
echo '  2. 打开藏宝阁 → STCC 插件管理器，概览右上角显示「已连接」即成功。'
command -v git >/dev/null 2>&1 || echo '提示：本机没有 git，插件不会自动更新；装好 git 后重跑本脚本即可切换成自动更新。'
