#!/usr/bin/env python3
"""삼성전자·SK하이닉스 일봉과 투자자별 수급을 받아 stock/data/*.json 으로 저장한다.

표준 라이브러리만 쓴다. GitHub Actions(평일 장 마감 후)와 로컬에서 같은 방식으로 실행한다.
  python3 scripts/fetch_stock.py
"""
import json
import os
import re
import sys
import time
import urllib.request
from datetime import datetime, timezone, timedelta

STOCKS = {"005930": "삼성전자", "000660": "SK하이닉스"}
DAYS = 750          # 약 3년치 일봉
FLOW_PAGES = 5      # 수급 60일 x 5 = 약 300거래일
UA = {"User-Agent": "Mozilla/5.0 (stock-signal-bot)"}
OUT = os.path.join(os.path.dirname(__file__), "..", "stock", "data")
KST = timezone(timedelta(hours=9))


def get(url, encoding="utf-8", tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.read().decode(encoding, "replace")
        except Exception as e:  # 네트워크 일시 오류는 재시도
            if i == tries - 1:
                raise
            print(f"retry {i+1}: {e}", file=sys.stderr)
            time.sleep(2 ** i)


def num(s):
    if s is None:
        return 0
    s = str(s).replace(",", "").replace("+", "").replace("%", "").strip()
    try:
        return float(s) if "." in s else int(s)
    except ValueError:
        return 0


def fetch_candles(code):
    url = (f"https://fchart.stock.naver.com/sise.nhn?symbol={code}"
           f"&timeframe=day&count={DAYS}&requestType=0")
    xml = get(url, "euc-kr")
    rows = []
    for d, o, h, l, c, v in re.findall(r'data="(\d{8})\|(\d+)\|(\d+)\|(\d+)\|(\d+)\|(\d+)"', xml):
        if int(o) == 0:  # 거래정지 등 시가 0인 날은 종가로 채움
            o = h = l = c
        rows.append({"t": f"{d[:4]}-{d[4:6]}-{d[6:]}", "o": int(o), "h": int(h),
                     "l": int(l), "c": int(c), "v": int(v)})
    return rows


def fetch_flows(code):
    flows, bizdate = {}, None
    for _ in range(FLOW_PAGES):
        url = f"https://m.stock.naver.com/api/stock/{code}/trend?pageSize=60"
        if bizdate:
            url += f"&bizdate={bizdate}"
        page = json.loads(get(url))
        if not page:
            break
        for r in page:
            d = r["bizdate"]
            flows[f"{d[:4]}-{d[4:6]}-{d[6:]}"] = {
                "f": num(r.get("foreignerPureBuyQuant")),
                "i": num(r.get("organPureBuyQuant")),
                "p": num(r.get("individualPureBuyQuant")),
                "fr": num(r.get("foreignerHoldRatio")),
            }
        last = page[-1]["bizdate"]
        prev = datetime.strptime(last, "%Y%m%d") - timedelta(days=1)
        bizdate = prev.strftime("%Y%m%d")
        time.sleep(0.5)
    return flows


def main():
    os.makedirs(OUT, exist_ok=True)
    for code, name in STOCKS.items():
        path = os.path.join(OUT, f"{code}.json")
        old_flows = {}
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                old_flows = {r["t"]: r for r in json.load(f).get("candles", []) if "f" in r}
        candles = fetch_candles(code)
        if len(candles) < 200:
            raise SystemExit(f"{name}: 일봉이 {len(candles)}개뿐이라 저장하지 않음")
        try:
            flows = fetch_flows(code)
        except Exception as e:
            print(f"{name}: 수급 조회 실패, 기존 값 유지 ({e})", file=sys.stderr)
            flows = {}
        for c in candles:
            fl = flows.get(c["t"])
            if fl:
                c.update(fl)
            elif c["t"] in old_flows:  # 예전에 받아 둔 수급은 계속 보존
                o = old_flows[c["t"]]
                c.update({k: o[k] for k in ("f", "i", "p", "fr") if k in o})
        doc = {
            "code": code,
            "name": name,
            "updated": datetime.now(KST).strftime("%Y-%m-%d %H:%M"),
            "candles": candles,
        }
        with open(path, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
        print(f"{name}: {len(candles)}일, 마지막 {candles[-1]['t']} 종가 {candles[-1]['c']:,}")


if __name__ == "__main__":
    main()
