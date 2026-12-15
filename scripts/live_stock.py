#!/usr/bin/env python3
"""장중 실시간 시세 수집기.

네이버 금융 실시간 시세와 당일 1분봉을 받아 live.json 하나로 만든다.
  python3 scripts/live_stock.py once  OUT.json          # 한 번만 받기
  python3 scripts/live_stock.py loop  OUT.json  CMD...  # 장 마감까지 60초마다 받고, 받을 때마다 CMD 실행(업로드)
표준 라이브러리만 쓴다.
"""
import json
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone

STOCKS = {"005930": "삼성전자", "000660": "SK하이닉스"}
UA = {"User-Agent": "Mozilla/5.0 (stock-signal-bot)"}
KST = timezone(timedelta(hours=9))
INTERVAL = 60
MAX_RUN = 5 * 3600 + 50 * 60   # GitHub Actions 한 작업은 6시간이 한도


def get_json(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read().decode("utf-8"))


def num(s):
    s = str(s).replace(",", "").replace("+", "").strip()
    try:
        return float(s)
    except ValueError:
        return 0.0


def snapshot():
    now = datetime.now(KST)
    codes = ",".join(STOCKS)
    rt = get_json(f"https://polling.finance.naver.com/api/realtime/domestic/stock/{codes}")
    out = {"updated": now.strftime("%Y-%m-%d %H:%M:%S"), "stocks": {}}
    for d in rt.get("datas", []):
        code = d["itemCode"]
        price = num(d.get("closePrice"))
        info = {
            "name": STOCKS.get(code, d.get("stockName")),
            "price": price,
            "chg": abs(num(d.get("compareToPreviousClosePrice"))) * (-1 if num(d.get("fluctuationsRatio")) < 0 else 1),
            "rate": num(d.get("fluctuationsRatio")),
            "status": d.get("marketStatus"),
            "time": d.get("localTradedAt"),
        }
        # 마지막 체결일 기준 (장 시작 전에는 전 거래일 분봉을 보여 준다)
        day = (d.get("localTradedAt") or now.isoformat())[:10].replace("-", "")
        try:
            mins = get_json(
                f"https://api.stock.naver.com/chart/domestic/item/{code}/minute"
                f"?startDateTime={day}0900&endDateTime={day}1530")
        except Exception as e:
            print(f"{code} 분봉 실패: {e}", file=sys.stderr)
            mins = []
        rows = [[m["localDateTime"][8:12], m["openPrice"], m["highPrice"], m["lowPrice"],
                 m["currentPrice"], m["accumulatedTradingVolume"]] for m in mins
                if m["localDateTime"].startswith(day)]
        info["minutes"] = rows
        if rows:
            info["day"] = {
                "t": f"{day[:4]}-{day[4:6]}-{day[6:]}",
                "o": rows[0][1], "h": max(r[2] for r in rows + [[0, 0, price]]),
                "l": min(r[3] for r in rows + [[0, 0, 0, price]]), "c": price,
                "v": sum(r[5] for r in rows),
            }
        out["stocks"][code] = info
    return out


def write(path, doc):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))


def main():
    mode, path, cmd = sys.argv[1], sys.argv[2], sys.argv[3:]
    if mode == "once":
        write(path, snapshot())
        return
    start = time.time()
    while time.time() - start < MAX_RUN:
        now = datetime.now(KST)
        hm = now.hour * 100 + now.minute
        closed = hm > 1540 or now.weekday() >= 5
        first = time.time() - start < 5
        if closed and not first:
            print("장 마감, 종료")
            break
        if hm >= 855 or first:  # 처음 한 번은 장외 시간에도 받아 둔다(직전 거래일 표시용)
            try:
                write(path, snapshot())
                if cmd:
                    subprocess.run(cmd, check=False)
                print(now.strftime("%H:%M:%S"), "갱신")
            except Exception as e:  # 한 번 실패해도 다음 분에 다시
                print(f"실패: {e}", file=sys.stderr)
        if closed:
            break
        time.sleep(INTERVAL - (time.time() - start) % INTERVAL)


if __name__ == "__main__":
    main()
