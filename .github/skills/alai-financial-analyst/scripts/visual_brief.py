"""Render a compact offline report. Use --demo only for the labeled example."""
import argparse
import json
from html import escape
from pathlib import Path

import math
import re

STYLE = """*{box-sizing:border-box}body{margin:0;padding:3.5vw 14px;background:#edf1f4;color:#16304a;font:16px/1.55 system-ui,"PingFang SC",sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
main{max-width:850px;margin:auto;background:white;border-radius:20px;overflow:hidden;box-shadow:0 10px 40px #152d4910}
header,section,footer{padding:26px clamp(18px,5vw,44px)}
header{background:#102b43;color:#fff;border-top:6px solid var(--bright)}
small,footer{font-size:13px;color:#52657b}header small{color:#bccee0}header strong{color:var(--bright);font-size:14px;letter-spacing:.08em}
h1{font-size:clamp(24px,4vw,34px);line-height:1.35;letter-spacing:-.02em;margin:14px 0 8px;text-wrap:balance}
h2{font-size:19px;line-height:1.4;margin:0 0 6px}p{margin:4px 0}
header p{color:#deebf5}section{padding-bottom:14px}footer{padding-top:8px}
.inset{background:#f0f6f8;border-left:4px solid var(--tone);padding:14px 18px;margin:20px 0 0}
.inset b{display:block;font-size:14px;color:var(--tone);margin-bottom:3px}
.row,.inset{break-inside:avoid}.line{display:flex;align-items:baseline;gap:6px 14px;justify-content:space-between;flex-wrap:wrap}
@media(max-width:540px){body{padding:0}main{border-radius:0}header,section{padding-top:20px}.line{gap:4px 10px}}
@media print{@page{margin:12mm}body{padding:0;background:white}main{box-shadow:none;border-radius:0}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
"""


DEMO = {
    "title": "家电厂季报  /  经营质量",
    "source": "虚构案例 · 上年同期与本季",
    "decision": "收入涨两成，需求回暖了吗？",
    "reason": "还不能确认。毛利率提高了 3 个百分点，但应收账款比收入涨得快，经营现金流入也在减少。",
    "next": "先查同款产品的终端销量和退货，再对应经销商库存与期后回款，区分消费者多买和渠道补货。",
    "limit": "经营现金流出未披露，无法推算经营现金流量净额。应收账款为各期末余额。",
    "periods": ["上年同期", "本季"],
    "pairs": [["营业收入", "万元", 1000, 1200], ["毛利率", "%", 18, 21],
              ["经营现金流入", "万元", 600, 200], ["应收账款", "万元", 300, 720]]
}

STYLE += """
:root{--bright:#7fe3cf;--tone:#00776c}
.row{display:grid;grid-template-columns:1fr 2.4fr;align-items:center;gap:14px;padding:16px 0;border-bottom:1px solid #dfe6ea}
.pair{display:grid;grid-template-columns:1fr auto;gap:6px 14px;align-items:center;font-size:14px;text-align:right}
.track{height:12px;background:#f1f4f7;position:relative}
.track i{display:block;height:100%;position:absolute;border-radius:2px}
.old{background:#91a5be}.new{background:var(--tone)}
.key{display:inline-block;width:10px;height:10px;margin:0 5px 0 12px}
.delta{font-weight:600;display:block;font-size:14px;color:#51637b}
@media(max-width:540px){.row{grid-template-columns:1fr;gap:8px}.metric{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap}.pair{gap:4px 8px}}
"""


def chart(data):
    a, b = (label(x, 14) for x in data["periods"])
    pairs = data["pairs"]
    if a == b or not 1 <= len(pairs) <= 6:
        raise ValueError("请提供两个不同期间与一至六个可比指标")
    out = [f'<div class="line"><h2>两期对照</h2><small><i class="key old"></i>{a}<i class="key new"></i>{b}</small></div>',
           '<small>每项独立刻度，条长只在同一指标内比较</small>']
    for name, unit, before, after in pairs:
        name, unit = label(name, 24), label(unit, 12)
        values = [before, after]
        valid = [v for v in values if v is not None]
        if any(type(v) not in (float, int) or not math.isfinite(v) or abs(v) > 1e15 for v in valid):
            raise ValueError("需有限数字或 null")
        if not valid:
            out.append(f'<div class="line row"><b>{name}</b><small>两期均未披露，无法比较</small></div>')
            continue
        left, right = min([0] + valid), max([0] + valid)
        span = right - left or 1
        delta = "缺少可比值"
        if len(valid) == 2:
            change = after - before
            suffix = " 个百分点" if unit == "%" else " " + unit
            delta = "持平" if not change else f"{change:+,.8g}{suffix}"
        parts = []
        for period, kind, value in zip((a, b), ("old", "new"), values):
            if value is None:
                parts.append(f'<span></span><span aria-label="{period} 未披露">未披露</span>')
                continue
            parts.append(f'<div class="track"><i class="{kind}" style="left:{(min(value,0)-left)/span*100:.4f}%;width:{abs(value)/span*100:.4f}%"></i>'
                         f'<i style="left:{-left/span*100:.4f}%;border-left:1px solid #53637b"></i></div>'
                         f'<span aria-label="{period} {value:,} {unit}">{value:,} {unit}</span>')
        out.append(f'<div class="row"><div class="metric"><b>{name}</b><span class="delta">{delta}</span></div>'
                   f'<div class="pair">{"".join(parts)}</div></div>')
    return "".join(out)


def label(value, maximum=96):
    if not isinstance(value, str) or not 0 < len(value.strip()) <= maximum:
        raise ValueError("请核对文字和长度")
    return escape(value.strip())


def check_claims(data):
    """Screen for common unsupported leaps from indirect metrics, not all causal errors."""
    signals = r"动销|销量|回款|应收|退货|现金流|收入|终端|出货"
    assertion = (r"(?:属于?|就是|意味着|说明|可见|证实|证明|表明|等于|确定|认定|确认|断定|存在|构成|"
                 r"导致|源于|来自|因为|系|是|可知|出现|判定为|实为|发生了?)"
                 r"[^，,。；！？]{0,16}?压货")
    caveat = r"不能|无法|不足以|难以|尚未|并非|并不|不宜|未能|不代表|不等于|不构成|不是|不可|不得|是否|可能|疑似|待核|风险|迹象|尚不|未必|不一定|不应|并无|不说明|不意味着|不证明|并未|尚无"
    direct = r"强制进货|强制提货|非自愿|违规认定|监管认定|经销商证实|调查确认|调查证实"
    for field in ("decision", "reason", "next", "limit", "title"):
        for sentence in re.split(r"[。！？；\n]", data[field]):
            if not re.search(signals, sentence) or re.search(direct, sentence):
                continue
            for part in re.split(r"[，,]", sentence):
                if re.search(assertion, part) and not re.search(caveat, part):
                    raise ValueError(f"{field} 的归因证据不足。请分开写明指标变化和直接证据，或改为核实经销商库存及订单条款。")


def render(data):
    title, source, decision, reason, action, limit = (
        label(data[k]) for k in ("title", "source", "decision", "reason", "next", "limit")
    )
    check_claims(data)
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none'">
<title>{title}</title><style>{STYLE}</style></head>
<body><main><header><div class="line"><strong>{title}</strong><small>{source}</small></div>
<h1>{decision}</h1><p>{reason}</p></header>
<section>{chart(data)}<div class="inset"><b>下一步核实</b>{action}</div></section>
<footer>{limit}</footer></main></body></html>"""


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("--demo", action="store_true")
    cli.add_argument("source", nargs="?", type=Path)
    cli.add_argument("output", type=Path)
    args = cli.parse_args()
    if args.demo == bool(args.source) or args.output.suffix.lower() != ".html":
        cli.error("请提供输入 JSON 或 --demo，并指定新 HTML 路径")
    data = DEMO if args.demo else json.loads(args.source.read_text(encoding="utf-8"))
    page = render(data)
    with args.output.open("x", encoding="utf-8") as f:
        f.write(page)


if __name__ == "__main__":
    main()
