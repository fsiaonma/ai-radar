#!/bin/zsh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
fi
if ! command -v node >/dev/null || [[ "$(node -p 'Number(process.versions.node.split(".")[0]) > 22 || (Number(process.versions.node.split(".")[0]) === 22 && Number(process.versions.node.split(".")[1]) >= 12)')" != "true" ]]; then
  echo "请安装 Node.js 22.12 或更新版本。已为你打开最近快照。"
  open public/index.html
  exit 1
fi
export PORT="${PORT:-4187}"
if ! curl --silent --max-time 2 --fail "http://127.0.0.1:$PORT/api/status" | grep -q lastAttempt; then
  if ! node -e 'process.exitCode = typeof require("@fsiaonma/elpis").jobStart === "function" ? 0 : 1' 2>/dev/null || ! npm run build:modules; then
    echo "请在 AI Radar 目录运行 npm ci 安装依赖，并检查构建结果。已打开最近快照。"
    open public/index.html
    exit 1
  fi
  node server.mjs &
  pid=$!
  trap 'kill "$pid" 2>/dev/null' EXIT
  for i in {1..30}; do
    curl --silent --fail "http://127.0.0.1:$PORT/api/status" | grep -q lastAttempt && break
    sleep 0.25
  done
  kill -0 $pid 2>/dev/null || exit 1
fi
open "http://127.0.0.1:$PORT"
if [[ -n "$pid" ]]; then
 echo "保留此窗口以持续更新，按 Control+C 停止。"
 wait "$pid"
fi
