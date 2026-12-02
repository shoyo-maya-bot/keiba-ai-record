"""build_site.py のテスト（python3 -m unittest scripts/test_build_site.py）。"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_site  # noqa: E402


class BuildSiteTest(unittest.TestCase):
    def _write(self, root: Path, sub: str, date: str, data: dict) -> None:
        d = root / sub
        d.mkdir(parents=True, exist_ok=True)
        (d / f"{date}.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")

    def test_summary_and_pending(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self._write(root, "predictions", "2026-11-01", {"races": []})
            self._write(root, "predictions", "2026-11-29", {"races": []})
            self._write(root, "results", "2026-11-01", {
                "date": "2026-11-01",
                "picks": [
                    {"race": "A1R", "mark": "◎", "finish": 1},
                    {"race": "A1R", "mark": "○", "finish": 2},
                    {"race": "A2R", "mark": "◎", "finish": 3},
                    {"race": "A3R", "mark": "◎", "finish": None},
                ],
                "tickets": [
                    {"race": "A1R", "kind": "ワイド", "payout_per_100": 250},
                    {"race": "A2R", "kind": "ワイド", "payout_per_100": 0},
                    {"race": "A2R", "kind": "三連複", "payout_per_100": 0},
                ],
            })
            out = build_site.build(root)
        self.assertEqual([d["date"] for d in out["days"]], ["2026-11-01"])
        self.assertEqual([d["date"] for d in out["pending"]], ["2026-11-29"])
        day = out["days"][0]
        self.assertEqual((day["races"], day["honmei_wins"], day["honmei_top3"]), (3, 1, 2))
        self.assertEqual((day["tickets"], day["ticket_hits"], day["cost"], day["payout"]), (3, 1, 300, 250))
        self.assertEqual(day["by_kind"]["ワイド"], {"count": 2, "hits": 1, "payout": 250})
        self.assertFalse(day["published_before_race"])
        self.assertTrue(out["pending"][0]["published_before_race"])
        self.assertEqual(len(day["prediction_sha256"]), 16)

    def test_real_data_matches_readme_totals(self):
        out = build_site.build()
        days = {d["date"]: d for d in out["days"]}
        if "2026-11-28" in days:  # README の表の値と同じになること
            d = days["2026-11-28"]
            self.assertEqual((d["honmei_wins"], d["races"]), (6, 23))
            self.assertEqual(round(d["payout"] / d["cost"] * 100), 128)


if __name__ == "__main__":
    unittest.main()
