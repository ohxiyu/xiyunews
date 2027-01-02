"""数字核对：写错单位的稿子不能发出去。"""
import asyncio
from datetime import datetime, timezone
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
            return rest["draft"]

    engine.guard(SimpleNamespace(ContentEnricher=Enricher, GeneratedArtifact=Artifact))
    user = "Title: x\n\n# Source content\n\n约 63 亿美元\n\n# Tool results\n\n[a](https://a.com/45000000000): 另一案涉及 630 亿美元"

    def run(text):
        draft = Artifact(title="x", blocks=[SimpleNamespace(id=block, content=text)])
        return "ok" if asyncio.run(Enricher()._complete_model(Artifact, user=user, draft=draft)) is draft else ""

    assert run("约 63 亿美元") == "ok"
    with pytest.raises(ValueError):
        run("约 450 亿美元")
    if allowed:
        assert run("约 630 亿美元") == "ok"
    else:
        with pytest.raises(ValueError):
            run("约 630 亿美元")


def checked(answer, **blocks):
    """让核对的模型回答 answer，返回剩下的内容。"""
    class Artifact(SimpleNamespace):
        pass

    class Enricher:
        asked = ""

        async def _complete_model(self, model, *, user, validator=None, **rest):
            return Artifact(title="比特币核心发布 v31.4 版本", blocks=[SimpleNamespace(id=k, content=v) for k, v in blocks.items()])

        async def _complete(self, *, system, user, temperature):
            Enricher.asked = user
            if isinstance(answer, Exception):
                raise answer
            return answer

    engine.guard(SimpleNamespace(ContentEnricher=Enricher, GeneratedArtifact=Artifact))
    result = asyncio.run(Enricher()._complete_model(Artifact, user="Title: x\nAnalysis summary: AI 写的\n\n# Source content\n\nBitcoin Core version 31.4 is now available"))
    return {b.id: b.content for b in result.blocks}, Enricher.asked


def claims(*found, quote=""):
    return "好的：" + json.dumps({"sentences": [{"block": b, "sentence": s, "quote": quote, "missing": "x"} for b, s in found]}, ensure_ascii=False)


def test_plain_large_numbers_need_a_source_too():
    assert engine.unsupported("为减半（区块高度 840,000）做准备", "Bitcoin Core version 31.4 is now available") == ["840,000"]
    assert engine.unsupported("区块 1050000，2028 年，转走 5951 枚", "block 1,050,000; 5,951 BTC") == []


def test_invented_background_and_predictions_are_removed_but_the_body_never_is(capsys):
    summary, watch = "比特币核心团队发布了 v31.4 版本。该版本是为即将到来的减半做准备。", "下一次减半预计将在 2028 年发生。"
    left, asked = checked(claims(("summary", "该版本是为即将到来的减半做准备。"), ("watch", watch), ("background", "第二句是编的")), summary=summary, background="上一版是 v31.3。第二句是编的。", watch=watch)
    assert left == {"summary": summary, "background": "上一版是 v31.3。"}
    log = capsys.readouterr().out
    assert "AI 写的" not in asked and watch in asked and "来源没写，已删" in log and "来源可能没写，没有删" in log


def test_a_sentence_with_a_source_quote_stays_and_errors_change_nothing(capsys):
    text = {"summary": "第一句话在这里。", "background": "发行量不超过 100 亿美元的可选州级监管。", "watch": "接下来的事情。"}
    for answer in (claims(("background", text["background"]), ("watch", text["watch"]), quote="no more than $10 billion"), claims(), claims(("watch", "对不上的句子")), "抱歉", '{"sentences": 3}', RuntimeError("boom")):
        assert checked(answer, **text)[0] == text
    assert "没能逐句核对" in capsys.readouterr().out


def test_the_exam_counts_both_kinds_of_mistake(capsys):
    cases = json.loads((Path(engine.__file__).parent / "claims.json").read_text("utf-8"))
    assert all(set(c["invented"]) <= {s for text in c["draft"].values() for s in engine.SENTENCE.findall(text)} for c in cases)
    bad = [s for c in cases for s in c["invented"]]

    def answering(*sentences):
        async def ask(**_):
            return claims(*(("watch", s) for s in sentences))
        return ask

    asyncio.run(engine.exam(answering(*bad)))
    assert "考题：错 0 句" in capsys.readouterr().out
    asyncio.run(engine.exam(answering()))
    assert f"考题：错 {len(bad)} 句" in capsys.readouterr().out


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
    return json.dumps({"repeats": [{"candidate": a, "published": b, "same_event": "x", "later": "", "repeat": True} for a, b in pairs]})


def pick(tmp_path, answer, count):
    for day in ("2026-12-24", "2026-12-25", "2026-12-27", "2026-12-28"):
        (tmp_path / f"horizon-{day}-zh.md").write_text(EDITION.format("新闻" + day), "utf-8")
    kind = type("Fresh", (Selector,), {"answer": answer, "asked": []})
    module = SimpleNamespace(DigestSelector=kind, deduplication=SimpleNamespace(format_topic_items=lambda items: "\n".join(i.title for i in items)))
    engine.skip_repeats(module, tmp_path, "2026-12-28")
    items = [SimpleNamespace(title=str(i), processing=SimpleNamespace(analysis=SimpleNamespace(summary="", tags=[]))) for i in range(count)]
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


OLD = ["2026-12-28 彭博社披露币安被盗细节：朝鲜黑客设假公司接触员工：彭博社披露，朝鲜黑客组织 TraderTraitor 设立虚假区块链公司接触币安员工。", "2026-12-29 eCash 警告 Cashtab 网页钱包遭攻击：eCash 警告其 Cashtab 网页钱包遭攻击，用户需将资金转移至新钱包。"] + [f"2026-12-29 第{n}条：某公司{n}发布公告。" for n in "一二三四五六七八九"]


def test_a_repeat_must_share_rare_words_with_the_old_story(capsys):
    texts = ["Bittensor co-founder pledges to repay users after $39M hack Bittensor 遭攻击，损失约 3900 万美元", "eCash Urges Users to Move Funds After Cashtab Breach eCash 呼吁用户转移资金"]

    async def ask(**_):
        return repeats((0, 0), (1, 1))

    assert asyncio.run(engine.repeated(ask, "", texts, OLD)) == {1: OLD[1]}
    assert "配错了旧闻，留下：Bittensor" in capsys.readouterr().out


def test_a_story_with_something_new_is_not_a_repeat():
    async def ask(**_):
        return json.dumps({"repeats": [{"candidate": 0, "published": 1, "same_event": "eCash", "later": "找回资金", "repeat": False}]})

    assert asyncio.run(engine.repeated(ask, "", [OLD[1]], OLD)) == {}


def test_the_repeat_exam_counts_mistakes(tmp_path, capsys):
    cases = json.loads((Path(engine.__file__).parent / "repeats.json").read_text("utf-8"))

    async def ask(**_):
        return repeats()

    asyncio.run(engine.exam_repeats(ask, tmp_path))
    assert f"去重考题：错 {sum(r['repeat'] for c in cases for r in c['candidates'])} 条" in capsys.readouterr().out


def story(title, score, length, hour=0):
    return SimpleNamespace(title=title, published_at=datetime(2027, 1, 1, hour, tzinfo=timezone.utc), content="字" * length, metadata={}, processing=SimpleNamespace(analysis=SimpleNamespace(score=score)))


def picker():
    class Picker:
        def balance(self, items, **rest):
            return items

    def merge(items, groups, *, log=None):  # 和原程序一样：留分数最高的，相同留靠前的
        drop = {i for g in groups for i in g if i != max(g, key=lambda n: (items[n].processing.analysis.score, -n))}
        return [x for i, x in enumerate(items) if i not in drop]

    module = SimpleNamespace(DigestSelector=Picker, deduplication=SimpleNamespace(merge_topic_groups=merge, _topic_clusters=lambda groups, size: groups))
    engine.prefer_full(module)
    return module


def test_a_full_report_leads_and_ties_go_to_widely_covered_stories(capsys):
    module = picker()
    items = [story("短 9", 9, 2000), story("只有一家，短", 7, 100), story("只有一家，全", 7, 3000), story("短讯", 7, 100), story("全文", 6, 5000), story("第三家", 6, 200)]
    left = module.deduplication.merge_topic_groups(items, [[3, 4, 5]])
    assert [i.title for i in left] == ["短 9", "只有一家，短", "只有一家，全", "全文"]
    assert [i.title for i in module.DigestSelector().balance(left)] == ["短 9", "全文", "只有一家，全", "只有一家，短"]
    assert "换成更合适的来源：短讯 → 全文" in capsys.readouterr().out


def test_the_best_scored_newest_full_report_leads_and_every_report_shows_its_time():
    items = [story("暂停服务", 7, 3000, 1), story("已恢复", 7, 2000, 9), story("短讯", 7, 100, 10), story("只讲侧面", 6, 9000, 12)]
    [left] = picker().deduplication.merge_topic_groups(items, [[0, 1, 2, 3]])
    assert left.title == "已恢复" and left.processing.analysis.score == 7
    table = left.content.partition("\n\n")[0]
    assert [line[2:22] for line in table.splitlines()[1:]] == [f"2027-01-01 {h} UTC" for h in ("12:00", "10:00", "09:00", "01:00")]
    assert "[Published 2027-01-01 01:00 UTC] 暂停服务" in items[1].content


def test_scoring_sees_the_publication_date_but_the_article_is_unchanged():
    seen = []

    class Analyzer:
        async def _analyze_item(self, item):
            seen.append(item.content)

    engine.show_date(SimpleNamespace(ContentAnalyzer=Analyzer))
    item = story("旧闻回顾", 0, 2, 8)
    asyncio.run(Analyzer()._analyze_item(item))
    assert seen == ["[Published 2027-01-01 08:00 UTC]\n字字"] and item.content == "字字"


def test_sources_are_english_and_known_to_give_article_text():
    config = json.loads((Path(engine.__file__).parent / "config.json").read_text("utf-8"))["sources"]
    names = [s["name"] for s in config["rss"]] + [c["channel"] for c in config["telegram"]["channels"]]
    text = json.dumps(config).lower()
    assert len(names) == len(set(names)) and all(n.isascii() for n in names)
    assert not any(x in text for x in ("panews", "chaincatcher", "bwenews", "wublock", "slowmist", "/zh", "upbit"))
