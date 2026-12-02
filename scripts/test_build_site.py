"""build_site.py のテスト（python3 -m unittest scripts/test_build_site.py）。"""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_site  # noqa: E402

PRED = {
    "races": [
        {"date": "2026-11-01", "course": "京都", "no": 1, "start": "10:00", "predicted_at": "2026-11-01 09:00"},
        {"date": "2026-11-01", "course": "京都", "no": 2, "start": "10:30", "predicted_at": "2026-11-01 09:00"},
        {"date": "2026-11-01", "course": "京都", "no": 3, "start": "11:00", "predicted_at": "2026-11-01 09:00"},
        # 発走後の予想（集計から外す）
        {"date": "2026-11-01", "course": "東京", "no": 1, "start": "09:50", "predicted_at": "2026-11-01 10:03"},
    ]
}
RESULT = {
    "date": "2026-11-01",
    "picks": [
        {"race": "京都1R", "mark": "◎", "finish": 1},
        {"race": "京都1R", "mark": "○", "finish": 2},
        {"race": "京都2R", "mark": "◎", "finish": 3.0},
        {"race": "京都3R", "mark": "◎", "finish": None},
        {"race": "東京1R", "mark": "◎", "finish": 1},
    ],
    "tickets": [
        {"race": "京都1R", "kind": "ワイド", "payout_per_100": 250},
        {"race": "京都2R", "kind": "ワイド", "payout_per_100": 0},
        {"race": "京都2R", "kind": "三連複", "payout_per_100": "1,230"},
        {"race": "京都3R", "kind": "複勝", "payout_per_100": None},
        {"race": "東京1R", "kind": "ワイド", "payout_per_100": 900},
    ],
}


def write(root: Path, sub: str, date: str, data) -> None:
    d = root / sub
    d.mkdir(parents=True, exist_ok=True)
    text = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False)
    (d / f"{date}.json").write_text(text, encoding="utf-8")


class BuildSiteTest(unittest.TestCase):
    def test_summary(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            write(root, "predictions", "2026-11-01", PRED)
            write(root, "results", "2026-11-01", RESULT)
            out = build_site.build(root)
        day = out["days"][0]
        # 東京1R（発走後の予想）は外す。着順なしは◎のレースに数えない。3.0 は 3 着として数える。
        self.assertEqual((day["races"], day["honmei_wins"], day["honmei_top3"], day["honmei_no_finish"]), (2, 1, 2, 1))
        self.assertEqual(day["late_races"], 1)
        # 払戻 null は未確定として除き、"1,230" は数として読む。
        self.assertEqual((day["tickets"], day["tickets_unsettled"], day["ticket_hits"]), (3, 1, 2))
        self.assertEqual((day["cost"], day["payout"], day["max_payout"]), (300, 1480, 1230))
        self.assertEqual(day["by_kind"]["ワイド"], {"count": 2, "hits": 1, "payout": 250})
        # git の履歴が無いので、公開の区分は「要確認」。
        self.assertEqual(day["publication"], "unknown")
        self.assertEqual(day["first_start"], "2026-11-01T09:50:00+09:00")

    def test_publication_from_git(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            write(root, "predictions", "2026-11-01", PRED)
            write(root, "results", "2026-11-01", RESULT)
            env = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.com", "GIT_COMMITTER_NAME": "t",
                   "GIT_COMMITTER_EMAIL": "t@example.com", "GIT_COMMITTER_DATE": "2026-11-01T08:00:00+09:00",
                   "GIT_AUTHOR_DATE": "2026-11-01T08:00:00+09:00", "PATH": "/usr/bin:/bin"}
            run = lambda *a: subprocess.run(["git", "-C", str(root), *a], env=env, check=True, capture_output=True)  # noqa: E731
            run("init", "-q")
            run("add", ".")
            run("commit", "-q", "-m", "x")
            self.assertEqual(build_site.build(root)["days"][0]["publication"], "before")
            env["GIT_COMMITTER_DATE"] = "2026-11-01T12:00:00+09:00"
            (root / "predictions" / "2026-11-01.json").write_text(json.dumps(PRED) + "\n", encoding="utf-8")
            run("commit", "-q", "-am", "y")
            self.assertEqual(build_site.build(root)["days"][0]["publication"], "after")

    def test_broken_and_missing_files_do_not_stop_the_build(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            write(root, "predictions", "2026-11-01", PRED)
            write(root, "results", "2026-11-01", "{ 壊れた")
            write(root, "predictions", "2026-11-02", PRED)
            write(root, "results", "2026-11-02", {"picks": None, "tickets": None})
            write(root, "predictions", "2026-11-03", [1, 2])
            write(root, "results", "2026-11-03", RESULT)
            write(root, "results", "2026-11-04", RESULT)  # 予想ファイルが無い
            write(root, "predictions", "2026-11-05", PRED)  # 答え合わせ待ち
            out = build_site.build(root)
        self.assertEqual([d["date"] for d in out["pending"]], ["2026-11-05"])
        self.assertEqual(sorted(d["date"] for d in out["days"]), ["2026-11-03", "2026-11-04"])
        joined = "\n".join(out["warnings"])
        for needle in ["results/2026-11-01.json", "results/2026-11-02.json", "predictions/2026-11-03.json", "results/2026-11-04.json"]:
            self.assertIn(needle, joined)

    def test_int(self):
        self.assertEqual([build_site._int(v) for v in [1, 1.0, 1.5, "2,340", "", None, True, "x"]],
                         [1, 1, None, 2340, None, None, None, None])


if __name__ == "__main__":
    unittest.main()
