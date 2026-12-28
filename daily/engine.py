"""启动出刊程序，并给它加两道检查：数字要有出处，登过的不再登。

AI 会把 $6.3 billion 写成“630 亿美元”。这里要求成稿里每个带“万、亿、%”的数字和版本号都有出处：
标题和正文只认原文，检索结果只能支持背景和接下来，网址里的数字不算。
对不上时把原因退给 AI 重写一次，仍不对就不登这条。

入选的新闻还要和最近三天已登的比对，只是换家媒体再报一遍的去掉，有实质新进展的留下。
"""
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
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


LOOK_BACK = 3  # 天
AT_LEAST = 3  # 重复的太多时，按分数补回到这个条数，避免当天没有日报
STORY = re.compile(r"^### \[(.+?)\]\(.*?\)[^\n]*\n+([^\n]*)", re.M)
REPEATS = """You are the duty editor of a daily crypto newsletter. For each of today's candidates, check whether the very same event is already in the numbered list of published stories.

Go through the candidates one by one. A candidate is a repeat only when you can point to one published story about the same event, with the same main party, and the candidate adds only another outlet's wording, more detail, a recap, reactions, or a slightly different estimate.

It is not a repeat when no published story names the same party or project; when only the topic is similar (two different hacks, two different ETF stories); or when something new has happened since: funds frozen or recovered, an arrest, a vote or ruling, a service halted or reopened, a new official figure. When unsure, it is not a repeat.

Respond with valid JSON only: {"repeats": [{"candidate": <index>, "published": <number>, "same_event": "<the shared party and event in a few words>"}, ...]}"""


def published(summaries: Path, today: str) -> list[str]:
    """最近几天已登的标题和第一段，不含今天，所以当天重跑不受影响。"""
    since = (datetime.fromisoformat(today) - timedelta(days=LOOK_BACK)).date().isoformat()
    files = [p for p in sorted(summaries.glob("horizon-*-zh.md")) if since <= p.name[8:18] < today]
    return [f"{p.name[8:18]} {title}：{text[:160]}" for p in files for title, text in STORY.findall(p.read_text("utf-8"))]


def skip_repeats(selection, summaries: Path, today: str) -> None:
    original = selection.DigestSelector.merge_topic_duplicates

    async def checked(self, items, *, log=True):
        items, old = await original(self, items, log=log), published(summaries, today)
        if not items or not old:
            return items
        listing = selection.deduplication.format_topic_items(items)
        try:
            answer = await self._get_analyzer().client.complete(system=REPEATS, user="# Published stories\n\n" + "\n".join(f"({n}) {line}" for n, line in enumerate(old)) + "\n\n# Today's candidates\n\n" + listing)
            found = {r["candidate"]: old[r["published"]] for r in json.loads(re.search(r"\{.*\}", answer, re.S)[0])["repeats"] if r["published"] in range(len(old))}
            drop = [i for i in range(len(items)) if i in found]
        except Exception as exc:  # 比对失败时照常出刊，最多重复几条
            print(f"::warning::没能和前几天比对：{type(exc).__name__}", flush=True)
            return items
        back = max(0, AT_LEAST - (len(items) - len(drop)))
        drop = drop[back:]  # 已按分数从高到低排好
        for i in drop:
            print(f"前几天登过：{items[i].title} ← {found[i][:60]}", flush=True)
        return [item for i, item in enumerate(items) if i not in drop]

    selection.DigestSelector.merge_topic_duplicates = checked


if __name__ == "__main__":
    from src.ai import enricher
    from src.main import main
    from src.processing import selection

    guard(enricher)
    skip_repeats(selection, Path(sys.argv[sys.argv.index("--data-dir") + 1]) / "summaries", datetime.now(timezone.utc).date().isoformat())
    sys.exit(main())
