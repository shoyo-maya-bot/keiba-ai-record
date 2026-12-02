"""predictions/ と results/ から、成績ページ用の site/data.json を作る（標準ライブラリだけ）。

使い方: python3 scripts/build_site.py [出力先]   （既定は site/data.json）

公開の区分は、日付ではなく実際の記録から決める。
- その日の予想ファイルを最後に変更したコミットの時刻（git log。履歴が要る）と、
  その日の最初のレースの発走時刻を比べる。コミットが先なら「発走前」、後なら「後から登録」、
  分からなければ「要確認」。コミット時刻はコミットした側が設定する値で、証明ではない。
- レースごとに、予想の時刻（predicted_at）が発走時刻より後のものは「発走後の予想」として集計から外す。

壊れたファイルや欠けた値があっても止まらず、warnings に理由を残す。
"""
from __future__ import annotations

import hashlib
import json
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JST = timezone(timedelta(hours=9))


def _int(v):
    """着順・払戻を整数にする。数として読めなければ None。"""
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)) and float(v).is_integer():
        return int(v)
    if isinstance(v, str):
        s = v.replace(",", "").strip()
        if s.isdigit():
            return int(s)
    return None


def _dt(date: str, hhmm: str):
    try:
        return datetime.strptime(f"{date} {hhmm}", "%Y-%m-%d %H:%M").replace(tzinfo=JST)
    except (TypeError, ValueError):
        return None


def _load(path: Path, warnings: list[str]):
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        warnings.append(f"{path.parent.name}/{path.name}: 読めません（{e.__class__.__name__}）")
        return None
    if not isinstance(data, dict):
        warnings.append(f"{path.parent.name}/{path.name}: 形が違います（オブジェクトではない）")
        return None
    return data


def _list(v):
    return [x for x in v if isinstance(x, dict)] if isinstance(v, list) else []


def last_commit_time(root: Path, rel: str):
    """そのファイルを最後に変えたコミットの時刻。git が無い・履歴が無いときは None。"""
    try:
        out = subprocess.run(
            ["git", "-C", str(root), "log", "-1", "--format=%cI", "--", rel],
            capture_output=True, text=True, timeout=20, check=False,
        ).stdout.strip()
        return datetime.fromisoformat(out) if out else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def race_schedule(pred: dict, date: str) -> dict:
    """予想ファイルから「京都1R」→ {start, predicted_at} を作る。"""
    sched = {}
    for r in _list(pred.get("races")):
        if r.get("date", date) != date:
            continue
        key = f"{r.get('course')}{r.get('no')}R"
        start = _dt(date, r.get("start"))
        pa = r.get("predicted_at")
        try:
            predicted = datetime.strptime(pa, "%Y-%m-%d %H:%M").replace(tzinfo=JST) if pa else None
        except (TypeError, ValueError):
            predicted = None
        sched[key] = {"start": start, "predicted_at": predicted}
    return sched


def summarize_day(result: dict, sched: dict) -> dict:
    late = {k for k, v in sched.items() if v["start"] and v["predicted_at"] and v["predicted_at"] >= v["start"]}
    picks = [p for p in _list(result.get("picks")) if p.get("race") not in late]
    tickets = [t for t in _list(result.get("tickets")) if t.get("race") not in late]
    honmei = [p for p in picks if p.get("mark") == "◎"]
    placed = [(p, _int(p.get("finish"))) for p in honmei]
    ranked = [f for _, f in placed if f is not None and f >= 1]
    by_kind: dict[str, dict] = {}
    cost = payout = hits = settled = 0
    pays = []
    for t in tickets:
        pay = _int(t.get("payout_per_100"))
        if pay is None:  # 払戻が未確定・欠けている買い目は数えない
            continue
        settled += 1
        k = by_kind.setdefault(str(t.get("kind") or "不明"), {"count": 0, "hits": 0, "payout": 0})
        k["count"] += 1
        k["hits"] += 1 if pay > 0 else 0
        k["payout"] += pay
        cost += 100
        payout += pay
        hits += 1 if pay > 0 else 0
        pays.append(pay)
    return {
        "races": len(ranked),
        "honmei_wins": sum(1 for f in ranked if f == 1),
        "honmei_top3": sum(1 for f in ranked if f <= 3),
        "honmei_no_finish": len(placed) - len(ranked),
        "tickets": settled,
        "tickets_unsettled": len(tickets) - settled,
        "ticket_hits": hits,
        "cost": cost,
        "payout": payout,
        "max_payout": max(pays) if pays else 0,
        "by_kind": by_kind,
        "late_races": len(late & {p.get("race") for p in _list(result.get("picks"))} | late & {t.get("race") for t in _list(result.get("tickets"))}),
    }


def publication(root: Path, date: str, sched: dict):
    commit = last_commit_time(root, f"predictions/{date}.json")
    starts = [v["start"] for v in sched.values() if v["start"]]
    first = min(starts) if starts else None
    if commit is None or first is None:
        status = "unknown"
    else:
        status = "before" if commit < first else "after"
    return status, commit.isoformat() if commit else None, first.isoformat() if first else None


def build(root: Path = ROOT) -> dict:
    warnings: list[str] = []
    pred_dir, res_dir = root / "predictions", root / "results"
    dates = sorted({p.stem for p in pred_dir.glob("*.json")} | {p.stem for p in res_dir.glob("*.json")})
    days, pending = [], []
    for date in dates:
        pred_path, res_path = pred_dir / f"{date}.json", res_dir / f"{date}.json"
        pred = _load(pred_path, warnings) if pred_path.exists() else None
        if not pred_path.exists():
            warnings.append(f"results/{date}.json: 対応する予想ファイルがありません")
        sched = race_schedule(pred, date) if pred else {}
        status, committed_at, first_start = publication(root, date, sched) if pred else ("unknown", None, None)
        entry = {
            "date": date,
            "publication": status,
            "committed_at": committed_at,
            "first_start": first_start,
            "prediction_sha256": hashlib.sha256(pred_path.read_bytes()).hexdigest()[:16] if pred_path.exists() else None,
        }
        if not res_path.exists():
            pending.append(entry)
            continue
        result = _load(res_path, warnings)
        if result is None:
            continue
        entry.update(summarize_day(result, sched))
        if entry["races"] == 0 and entry["tickets"] == 0:
            warnings.append(f"results/{date}.json: 集計できる記録がありません")
            continue
        days.append(entry)
    return {"generated": datetime.now(JST).isoformat(timespec="minutes"), "days": days, "pending": pending, "warnings": warnings}


def main(argv: list[str]) -> int:
    out = Path(argv[1]) if len(argv) > 1 else ROOT / "site" / "data.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    data = build()
    out.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    for w in data["warnings"]:
        print(f"::warning::{w}")
    print(f"wrote {out}（{len(data['days'])} 日、答え合わせ待ち {len(data['pending'])} 日）")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
