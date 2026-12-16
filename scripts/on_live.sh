#!/usr/bin/env bash
# 수집기가 1분마다 부른다: 신호 일지 기록 → live-data 브랜치에 올리기
set -u
live="$1"; state="$(dirname "$live")/alert_state.json"
node scripts/journal.js "$live" "$state" || echo "일지 기록 실패" >&2
bash scripts/push_live.sh "$live" "$state"
