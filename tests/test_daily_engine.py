"""数字核对：写错单位的稿子不能发出去。"""
import asyncio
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
