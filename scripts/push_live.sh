#!/usr/bin/env bash
# live.json(과 신호 일지 상태 파일)을 live-data 브랜치에 커밋 하나짜리로 덮어 올린다 (기록이 쌓이지 않게).
set -u
src="$1"
dir="${RUNNER_TEMP:-/tmp}/live-data"
if [ ! -d "$dir/.git" ]; then
  git init -q "$dir"
  git -C "$dir" remote add origin "$(git remote get-url origin)"
  # actions/checkout 이 저장해 둔 인증 헤더를 그대로 쓴다
  auth=$(git config --get http.https://github.com/.extraheader || true)
  [ -n "$auth" ] && git -C "$dir" config http.https://github.com/.extraheader "$auth"
  git -C "$dir" config user.name "stock-live-bot"
  git -C "$dir" config user.email "41898282+github-actions[bot]@users.noreply.github.com"
fi
cp "$src" "$dir/live.json"
[ -n "${2:-}" ] && [ -f "$2" ] && cp "$2" "$dir/alert_state.json"
cd "$dir"
git checkout -q --orphan tmp 2>/dev/null || git checkout -q tmp
git add live.json $( [ -f alert_state.json ] && echo alert_state.json )
git commit -q -m "실시간 시세 $(TZ=Asia/Seoul date '+%F %T')" || true
git push -q -f origin HEAD:live-data || echo "push 실패" >&2
# 다음 커밋도 부모 없이 만들기 위해 브랜치를 지운다
git checkout -q --detach && git branch -q -D tmp
