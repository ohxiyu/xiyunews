"""启动出刊程序，并给它加一道数字核对。

AI 会把 $6.3 billion 写成“630 亿美元”。这里要求成稿里每个带“万、亿、%”的数字和版本号都有出处：
标题和正文只认原文，检索结果只能支持背景和接下来，网址里的数字不算。
对不上时把原因退给 AI 重写一次，仍不对就不登这条。
"""
import re
import sys

ZH = {"万亿": 1e12, "千亿": 1e11, "百亿": 1e10, "亿": 1e8, "千万": 1e7, "百万": 1e6, "万": 1e4}
EN = {"trillion": 1e12, "tn": 1e12, "t": 1e12, "billion": 1e9, "bn": 1e9, "b": 1e9, "million": 1e6, "mn": 1e6, "m": 1e6, "thousand": 1e3, "k": 1e3}
AMOUNT = re.compile(r"(?<![\w.])(?:[$€£¥₩]\s*)?(\d[\d,]*(?:\.\d+)?)\s*(?:(" + "|".join(ZH) + r")|(" + "|".join(EN) + r")(?![a-z]))?", re.I)
VERSION = re.compile(r"\d+(?:\.\d+){2,}")
PERCENT = re.compile(r"(\d[\d,]*(?:\.\d+)?)\s*(?:%|％|percent|per cent)", re.I)


def number(text: str) -> float:
    return float(text.replace(",", ""))


def amounts(text: str) -> list[tuple[str, float, bool]]:
    """返回（原样文字，数值，是否带单位）。"""
    found = []
    for m in AMOUNT.finditer(text):
        unit = ZH.get(m[2] or "") or EN.get((m[3] or "").lower())
        found.append((m[0].strip(), number(m[1]) * (unit or 1), bool(unit)))
    return found


def unsupported(written: str, evidence: str) -> list[str]:
    """成稿里找不到出处的数字。允许 5% 以内的四舍五入。"""
    known = [value for _, value, _ in amounts(evidence)]
    rates = [number(m[1]) for m in PERCENT.finditer(evidence)]
    bad = [raw for raw, value, unit in amounts(written) if unit and not any(abs(value - k) <= 0.05 * value for k in known)]
    bad += [v for v in VERSION.findall(written) if v not in evidence]
    return bad + [m[0] for m in PERCENT.finditer(written) if not any(abs(number(m[1]) - r) <= max(0.06, 0.01 * r) for r in rates)]


def guard(enricher) -> None:
    original = enricher.ContentEnricher._complete_model

    async def checked(self, model, *, user, validator=None, **rest):
        if model is not enricher.GeneratedArtifact:
            return await original(self, model, user=user, validator=validator, **rest)
        # 打分阶段的摘要也是 AI 写的，不能当出处
        evidence = re.sub(r"^(?:Analysis summary|Analysis reason|Tags):.*$", "", user, flags=re.M)
        evidence = re.sub(r"https?://[^\s)\]>\"']+", " ", evidence)
        source = evidence.partition("\n# Tool results\n")[0]

        def validate(artifact):
            try:
                if validator:
                    validator(artifact)
                bad = unsupported(artifact.title, source)
                for block in artifact.blocks:
                    bad += unsupported(block.content, source if block.id == "summary" else evidence)
                if bad:
                    raise ValueError(f"these numbers are not in the source content: {', '.join(bad)}. Copy each figure from the source and convert units carefully (1 billion = 10 亿, 1 million = 100 万), or leave it out")
            except ValueError as exc:
                print(f"核对未通过：{artifact.title}：{exc}", flush=True)
                raise

        return await original(self, model, user=user, validator=validate, **rest)

    enricher.ContentEnricher._complete_model = checked


if __name__ == "__main__":
    from src.ai import enricher
    from src.main import main

    guard(enricher)
    sys.exit(main())
