#!/bin/bash
# 撸毛助手 Mac 安装（终端机一行指令用）：从 GitHub 下载（或解压） → 没有 Node.js 22 就自动下载官方版（核对 SHA256，不用管理员密码）→ 执行安装
set -euo pipefail
ZIP="${1:-}"   # 只有明确传入压缩档才用压缩档；不传就从 GitHub 下载最新版
WORK="$HOME/Library/Application Support/lumao-setup"
NODEDIR="$HOME/Library/Application Support/lumao-node"
# 先算出脚本自己所在的资料夹（必须在 cd 之前，用相对路径执行才不会找错）；用 curl | bash 执行时没有这个档
SELF="${BASH_SOURCE[0]:-}"; HERE=""
if [ -n "$SELF" ] && [ -f "$SELF" ]; then HERE="$(cd "$(dirname "$SELF")" 2>/dev/null && pwd || true)"; fi
mkdir -p "$WORK"; cd "$WORK"
# 来源三选一：①在解压好的资料夹里执行 ②明确传入的压缩档（用 ditto 解，中文档名不会出错）③从 GitHub 下载 tar.gz
if [ -n "$HERE" ] && [ -f "$HERE/install.mjs" ]; then
  SRC="$HERE"
elif [ -n "$ZIP" ] && [ -f "$ZIP" ]; then
  rm -rf "撸毛助手"; /usr/bin/ditto -x -k "$ZIP" .; SRC="$WORK/撸毛助手"
else
  echo "⬇️  从 GitHub 下载撸毛助手…"
  rm -rf airdrop-farmer-main gh.tgz
  /usr/bin/curl -fsSL "https://github.com/nancyc0813-maker/airdrop-farmer/archive/refs/heads/main.tar.gz" -o gh.tgz
  /usr/bin/tar -xzf gh.tgz; rm -f gh.tgz; SRC="$WORK/airdrop-farmer-main"
fi
[ -f "$SRC/install.mjs" ] || { echo "❌ 找不到安装档（$SRC）"; exit 1; }
ok() { [ -x "$1" ] && [ "$("$1" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -ge 22 ]; }
NODE=""
for n in "$NODEDIR/bin/node" "$(command -v node || true)" /opt/homebrew/bin/node /usr/local/bin/node; do if [ -n "$n" ] && ok "$n"; then NODE="$n"; break; fi; done
if [ -z "$NODE" ]; then
  ARCH=$(uname -m); [ "$ARCH" = arm64 ] || ARCH=x64
  BASE="https://nodejs.org/dist/latest-v22.x"
  LINE=$(/usr/bin/curl -fsSL "$BASE/SHASUMS256.txt" | grep "darwin-$ARCH.tar.gz$")
  SUM=${LINE%% *}; FILE=${LINE##* }
  echo "⬇️  下载 Node.js（$FILE）…"
  /usr/bin/curl -fsSL "$BASE/$FILE" -o "$WORK/node.tgz"
  [ "$(/usr/bin/shasum -a 256 "$WORK/node.tgz" | cut -d' ' -f1)" = "$SUM" ] || { echo "❌ Node.js 档案核对失败，已停止"; rm -f "$WORK/node.tgz"; exit 1; }
  rm -rf "$NODEDIR"; mkdir -p "$NODEDIR"; tar -xzf "$WORK/node.tgz" -C "$NODEDIR" --strip-components 1; rm -f "$WORK/node.tgz"
  NODE="$NODEDIR/bin/node"
fi
cd "$SRC"; LUMAO_NODE="$NODE" "$NODE" install.mjs
echo "📦 已安装版本：$(cat "$HOME/Library/Application Support/lumao/version.json" 2>/dev/null)"
