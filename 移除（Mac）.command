#!/bin/bash
# 双击移除：找安装时用的 Node.js（自动下载的那份优先），你的资料不会删
cd "$(dirname "$0")"
for n in "$HOME/Library/Application Support/lumao-node/bin/node" "$(command -v node || true)" /opt/homebrew/bin/node /usr/local/bin/node; do
  if [ -n "$n" ] && [ -x "$n" ]; then exec "$n" uninstall.mjs; fi
done
echo "找不到 Node.js，无法执行移除"; exit 1
