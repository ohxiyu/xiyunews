"""仓库：文档链接有效，工作流互相对得上，自动任务只写自己的分支。"""
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).parents[1]
FLOWS = {p.name: p.read_text("utf-8") for p in (ROOT / ".github/workflows").glob("*.yml")}


def test_document_links_point_to_real_files():
    names = subprocess.run(["git", "ls-files", "*.md"], cwd=ROOT, check=True, capture_output=True, text=True).stdout.split()
    for name in names:
        for link in re.findall(r"\]\((?!https?:|#|mailto:|/)([^)#\s]+)", (ROOT / name).read_text("utf-8")):
            assert (ROOT / name).parent.joinpath(link).exists(), f"{name}: {link}"


def test_every_started_workflow_and_input_exists():
    worker = (ROOT / "worker/src/schedule.ts").read_text("utf-8") + (ROOT / "worker/src/github.ts").read_text("utf-8")
    started = set(re.findall(r"[\w-]+\.yml", worker)) | set(re.findall(r"gh workflow run ([\w-]+\.yml)", "".join(FLOWS.values())))
    assert started == {"daily-cards.yml", "x-distribution.yml", "daily-watch.yml", "deploy.yml"} and started <= set(FLOWS)
    for name, field in (("daily-cards.yml", "if_missing"), ("x-distribution.yml", "publish_card"), ("x-distribution.yml", "publish_news")):
        assert f"      {field}:\n" in FLOWS[name]


def test_generated_branches_have_one_writer_each_and_main_has_none():
    pushes = {name: re.findall(r"git push[^\n]*", text) for name, text in FLOWS.items() if "git push" in text}
    assert pushes == {"daily-cards.yml": ["git push -q origin HEAD:daily-data"]}
    assert 'BRANCH = "x-queue"' in (ROOT / "x/receipts.py").read_text("utf-8")
    assert [name for name, text in FLOWS.items() if "wrangler deploy" in text] == ["deploy.yml"]


def test_old_site_data_is_never_dropped():
    config = (ROOT / "worker/wrangler.jsonc").read_text("utf-8")
    assert '"RecoveryGate"' in config and "xiyunews-recovery-transfer-20261003" in config and "deleted_classes" not in config
    assert "--keep-vars" in FLOWS["deploy.yml"]


def test_posting_steps_can_push_their_receipts():
    # gh 每次推送时才读取 GH_TOKEN，少了它回执存不进去，推文就不会发
    flow = FLOWS["x-distribution.yml"]
    assert "GH_TOKEN: ${{ github.token }}" in flow.split("env: &keys\n")[1].split("run:")[0]
    for command in ("x.card publish", "x.news"):
        step = next(part for part in flow.split("      - name: ") if f"python -m {command}" in part)
        assert "env: *keys" in step
