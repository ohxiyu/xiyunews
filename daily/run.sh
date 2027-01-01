#!/usr/bin/env bash
# 出一期日报：取固定版本的开源出刊程序，抓取、打分、写稿，结果写进 <数据目录>/summaries。
set -euo pipefail
data=$(realpath "${1:?用法: daily/run.sh <数据目录>}")
cd "$(dirname "$0")"
engine=${DAILY_ENGINE_DIR:-$PWD/../.daily-engine}
# 升级时换成新的提交号，跑通再留用
revision=adff6117df6539c257cfd2233d6a3477e657a52d
if [ -z "${SILICONFLOW_API_KEY:-}" ]; then echo "::error::缺少 SILICONFLOW_API_KEY"; exit 1; fi
if [ ! -d "$engine/.git" ]; then
  git init -q "$engine"
  git -C "$engine" fetch -q --depth 1 https://github.com/Thysrael/Horizon "$revision"
  git -C "$engine" checkout -q FETCH_HEAD
fi
[ "$(git -C "$engine" rev-parse HEAD)" = "$revision" ] || { echo "::error::出刊程序版本不符"; exit 1; }
uv sync --project "$engine" --frozen --extra dev
if [ "${EXAM:-}" = true ]; then PYTHONPATH="$engine" uv run --project "$engine" --no-sync python engine.py --exam --config config.json --data-dir "$data" || echo "::warning::考题没跑成"; fi
PYTHONPATH="$engine" uv run --project "$engine" --no-sync python engine.py --config config.json --data-dir "$data"
# 试跑时把成稿也打在日志里，不用下载就能看
if [ "${EXAM:-}" = true ]; then cat "$data/summaries/"*-"$(date -u +%F)"-zh.md; fi
