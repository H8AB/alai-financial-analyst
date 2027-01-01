"""Run with python3 -B tests/test_brief.py. No network or third-party packages."""
import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / ".github/skills/alai-financial-analyst/scripts"))
from visual_brief import DEMO, render


class BriefTests(unittest.TestCase):
    def test_inference(self):
        for key in ("title", "decision", "reason", "next", "limit"):
            for claim in ("若终端销量未同步增长、退货或期后回款走弱，则属渠道压货而非需求回暖",
                          "回款下滑，说明收入增长来自渠道压货", "应收增长证明压货"):
                with self.subTest(key=key, claim=claim), self.assertRaisesRegex(ValueError, key):
                    render(dict(DEMO, **{key: claim}))

    def test_uncertainty(self):
        for text in ("动销弱不能证明渠道压货", "应收增长可能是渠道压货，也可能是账期延长",
                     "应收增长，不能据此认定渠道压货", "终端销量下降是否意味着渠道压货？",
                     "回款下降，不等于压货", "有强制提货文件且经销商证实存在渠道压货，终端销量另核"):
            self.assertIn(text, render(dict(DEMO, reason=text)))

    def test_missing_is_not_zero(self):
        page=render(dict(DEMO, pairs=[["经营现金流出", "万元", None, None]]))
        self.assertEqual(page.count("两期均未披露"), 1)
        self.assertNotIn('class="track"', page)


if __name__ == "__main__":
    unittest.main()
