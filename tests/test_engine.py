"""数字核对：写错单位的稿子不能发出去。"""
import asyncio
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from daily import engine

SOURCE = "Hackers stole $6.3 billion on Oct. 29. 约 63.4 亿美元。损失 1,358 万美元，占 48.64%。Lazarus moved 806.85 万. $13.6M; 5,951 BTC; ₩1.2 trillion"


@pytest.mark.parametrize("text", [
    "币安被盗约 63 亿美元", "损失 1358 万美元", "约 1360 万美元", "占比 48.6%", "1.2 万亿韩元", "转走 5951 枚 BTC", "2026 年 10 月 29 日", "37 分钟内完成",
])
def test_figures_found_in_the_source_pass(text):
    assert engine.unsupported(text, SOURCE) == []


@pytest.mark.parametrize("text, bad", [
    ("币安被盗约 630 亿美元", ["630 亿"]), ("被盗 6.3 亿美元", ["6.3 亿"]), ("损失 1.358 亿美元", ["1.358 亿"]), ("占比 84.6%", ["84.6%"]), ("折合约 450 亿元人民币", ["450 亿"]),
])
def test_wrong_units_and_invented_figures_are_caught(text, bad):
    assert engine.unsupported(text, SOURCE) == bad


def test_version_numbers_must_match_exactly():
    assert engine.unsupported("发布 v26.12.1 版本", "Teku v26.12.1 is out") == []
    assert engine.unsupported("发布 1.27.0 版本", "Teku v26.12.1 is out") == ["1.27.0"]


def test_the_writer_is_asked_again_and_ai_summaries_are_not_evidence(capsys):
    class Artifact(SimpleNamespace):
        pass

    class Enricher:
        async def _complete_model(self, model, *, user, validator=None, **rest):
            drafts = [Artifact(title="币安被盗 630 亿美元", blocks=[]), Artifact(title="币安被盗 63 亿美元", blocks=[])]
            for draft in drafts:
                try:
                    validator(draft)
                    return draft
                except ValueError as exc:
                    assert "1 billion = 10 亿" in str(exc)

    module = SimpleNamespace(ContentEnricher=Enricher, GeneratedArtifact=Artifact)
    engine.guard(module)
    user = "Title: x\nAnalysis summary: 被盗 630 亿美元\nTags: a\n\n# Source content\n\n$6.3 billion"
    result = asyncio.run(Enricher()._complete_model(Artifact, system="", user=user, error_message=""))
    assert result.title == "币安被盗 63 亿美元" and "核对未通过" in capsys.readouterr().out


@pytest.mark.parametrize("block, allowed", [("summary", False), ("background", True)])
def test_search_results_support_background_only_and_urls_never_count(block, allowed):
    class Artifact(SimpleNamespace):
        pass

    class Enricher:
        async def _complete_model(self, model, *, user, validator=None, **rest):
            validator(rest["draft"])
            return "ok"

    engine.guard(SimpleNamespace(ContentEnricher=Enricher, GeneratedArtifact=Artifact))
    user = "Title: x\n\n# Source content\n\n约 63 亿美元\n\n# Tool results\n\n[a](https://a.com/45000000000): 另一案涉及 630 亿美元"

    def run(text):
        draft = Artifact(title="x", blocks=[SimpleNamespace(id=block, content=text)])
        return asyncio.run(Enricher()._complete_model(Artifact, user=user, draft=draft))

    assert run("约 63 亿美元") == "ok"
    with pytest.raises(ValueError):
        run("约 450 亿美元")
    if allowed:
        assert run("约 630 亿美元") == "ok"
    else:
        with pytest.raises(ValueError):
            run("约 630 亿美元")


EDITION = "## 加密\n\n### [{0}](https://a.com/x) ⭐️ 9.0/10\n\n{0}的正文\n\nrss · A\n"


class Selector:
    answer = ""
    asked = []

    async def merge_topic_duplicates(self, items, *, log=True):
        return items

    def _get_analyzer(self):
        async def complete(*, system, user):
            self.asked.append(user)
            return self.answer
        return SimpleNamespace(client=SimpleNamespace(complete=complete))


def repeats(*pairs):
    return json.dumps({"repeats": [{"candidate": a, "published": b, "same_event": "x"} for a, b in pairs]})


def pick(tmp_path, answer, count):
    for day in ("2026-12-24", "2026-12-25", "2026-12-27", "2026-12-28"):
        (tmp_path / f"horizon-{day}-zh.md").write_text(EDITION.format("新闻" + day), "utf-8")
    kind = type("Fresh", (Selector,), {"answer": answer, "asked": []})
    module = SimpleNamespace(DigestSelector=kind, deduplication=SimpleNamespace(format_topic_items=lambda items: "\n".join(i.title for i in items)))
    engine.skip_repeats(module, tmp_path, "2026-12-28")
    items = [SimpleNamespace(title=str(i)) for i in range(count)]
    return [i.title for i in asyncio.run(kind().merge_topic_duplicates(items))], kind.asked


def test_stories_published_in_the_last_three_days_are_not_repeated(tmp_path):
    kept, asked = pick(tmp_path, repeats((0, 1), (2, 0)), 6)
    assert kept == ["1", "3", "4", "5"]
    assert "新闻2026-12-25的正文" in asked[0] and "新闻2026-12-27" in asked[0]
    assert "新闻2026-12-24" not in asked[0] and "新闻2026-12-28" not in asked[0]


def test_a_quiet_day_still_has_an_edition_and_a_bad_answer_changes_nothing(tmp_path):
    assert pick(tmp_path, repeats((0, 0), (1, 0), (2, 0), (3, 0)), 4)[0] == ["0", "1", "2"]
    assert pick(tmp_path, "sorry", 4)[0] == ["0", "1", "2", "3"]
    # 指不出是哪条已登新闻，或编号对不上，就保留
    assert pick(tmp_path, repeats((9, 0), (0, 7), (1, None)), 4)[0] == ["0", "1", "2", "3"]
    assert pick(tmp_path, '{"repeats": [0, 1]}', 4)[0] == ["0", "1", "2", "3"]


def test_sources_are_english_and_known_to_give_article_text():
    config = json.loads((Path(engine.__file__).parent / "config.json").read_text("utf-8"))["sources"]
    names = [s["name"] for s in config["rss"]] + [c["channel"] for c in config["telegram"]["channels"]]
    text = json.dumps(config).lower()
    assert len(names) == len(set(names)) and all(n.isascii() for n in names)
    assert not any(x in text for x in ("panews", "chaincatcher", "bwenews", "wublock", "slowmist", "/zh", "upbit"))
