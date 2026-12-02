"""predictions/ と results/ から、成績ページ用の site/data.json を作る（標準ライブラリだけ）。

使い方: python3 scripts/build_site.py [出力先]   （既定は site/data.json）
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# この日より前の予想は、リポジトリを作った後にまとめて登録したもの（README の「公開」欄と同じ扱い）
PUBLISHED_BEFORE_RACE_FROM = "2026-11-28"


def sha256_head(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


def summarize_day(result: dict) -> dict:
    honmei = [p for p in result.get("picks", []) if p.get("mark") == "◎"]
    tickets = result.get("tickets", [])
    by_kind: dict[str, dict] = {}
    for t in tickets:
        k = by_kind.setdefault(t["kind"], {"count": 0, "hits": 0, "payout": 0})
        pay = int(t.get("payout_per_100") or 0)
        k["count"] += 1
        k["hits"] += 1 if pay > 0 else 0
        k["payout"] += pay
    payout = sum(int(t.get("payout_per_100") or 0) for t in tickets)
    return {
        "races": len(honmei),
        "honmei_wins": sum(1 for p in honmei if p.get("finish") == 1),
        "honmei_top3": sum(1 for p in honmei if isinstance(p.get("finish"), int) and 1 <= p["finish"] <= 3),
        "tickets": len(tickets),
        "ticket_hits": sum(1 for t in tickets if int(t.get("payout_per_100") or 0) > 0),
        "cost": len(tickets) * 100,
        "payout": payout,
        "by_kind": by_kind,
    }


def build(root: Path = ROOT) -> dict:
    pred_dir, res_dir = root / "predictions", root / "results"
    days = []
    pending = []
    for pred in sorted(pred_dir.glob("*.json")):
        date = pred.stem
        res = res_dir / f"{date}.json"
        entry = {
            "date": date,
            "published_before_race": date >= PUBLISHED_BEFORE_RACE_FROM,
            "prediction_sha256": sha256_head(pred),
        }
        if res.exists():
            entry.update(summarize_day(json.loads(res.read_text(encoding="utf-8"))))
            days.append(entry)
        else:
            pending.append(entry)
    return {"days": days, "pending": pending}


def main(argv: list[str]) -> int:
    out = Path(argv[1]) if len(argv) > 1 else ROOT / "site" / "data.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(build(), ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"wrote {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
