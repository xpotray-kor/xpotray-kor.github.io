# 쌈박물건 → 모의입찰 노트 자동 동기화

스피드옥션 마이페이지 › 관심경매물건 › ★쌈박물건★ / ★종료 쌈박물건★ 폴더를 읽어
"경매·공매 모의입찰 노트" 앱(artifact `cd5d77f4-5554-4528-9ef5-761bcef140a6`)의 DB를 갱신한다.

## 매일 실행 순서
1. `node /root/.claude/speedauction/login.js` → `LOGIN_OK` 확인 (계정 값은 출력·커밋 금지)
2. `node tools/auction-sync/speedauction-sync.js /tmp/auction-sync/items.json`
3. 앱 DB에서 `meta/sync` 문서(db_get)와 `items` 컬렉션(db_list)을 읽어
   `/tmp/auction-sync/state.json`을 만든다:
   `{"versions": {"문서id": 버전, ...}, "hashes": meta/sync.hashes, "metaVersion": meta/sync 버전}`
4. `node tools/auction-sync/plan.js /tmp/auction-sync/items.json /tmp/auction-sync/state.json /tmp/auction-sync/ops`
5. `ops-*.json` 파일 내용을 각각 db_write ops로 그대로 보내고, 마지막에 `meta.json`을 보낸다.

바뀐 물건만 쓰므로 보통 몇 건이다. 앱에서 사용자가 쓰는 칸(myBid, myBidAt, myReason, memo, div, tracks, hidden)은 건드리지 않는다.
폴더에서 빠진 물건은 지우지 않고 `removed: true`로 표시한다.
