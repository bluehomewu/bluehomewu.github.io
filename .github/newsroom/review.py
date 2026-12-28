"""Review one locally committed NewsRoom post before its first public push."""

import json
import os
import re
import sys
from pathlib import Path
from typing import Literal

from convert import ROOT, check_public, redact
from openai import OpenAI, OpenAIError
from pydantic import BaseModel, ConfigDict

PROMPT = Path(__file__).with_name("review_prompt.md")
DEFAULT_MODEL = "gpt-6.1-terra"
REPORT = "### OpenAI 新聞稿審查\n\n"
ADVICE = {
    "price": "請核對原稿的售價、幣別及優惠條件。",
    "spec": "請核對產品型號、規格和數字。",
    "date": "請核對發表、上市或解禁時間與時區。",
    "quote": "請比對引述、姓名及職稱是否忠於原稿。",
    "missing": "疑似遺漏內容，請與原稿比對。",
    "image": "請確認圖片位置、圖說及圖片引用。",
    "metadata": "請核對文章標頭與摘要。",
    "format": "請在預覽確認排版、表格或連結。",
    "spacing": "中英文或數字間距",
    "heading": "內文標題層級",
    "bullet": "Markdown 列點",
    "footnote": "註腳間距",
    "duplicate": "重複標題或段落",
}


class Finding(BaseModel):
    model_config = ConfigDict(extra="forbid")
    line: int
    kind: Literal[
        "privacy",
        "price",
        "spec",
        "date",
        "quote",
        "missing",
        "image",
        "metadata",
        "format",
        "spacing",
        "heading",
        "bullet",
        "footnote",
        "duplicate",
    ]


class Review(BaseModel):
    model_config = ConfigDict(extra="forbid")
    findings: list[Finding]


def request_review(source, article):
    numbered = "\n".join(f"{i}: {redact(line)}" for i, line in enumerate(article.split("\n"), 1))
    with OpenAI(timeout=90, max_retries=1) as client:
        response = client.responses.parse(
            model=os.getenv("OPENAI_MODEL", "").strip() or DEFAULT_MODEL,
            instructions=PROMPT.read_text(encoding="utf-8"),
            input=json.dumps({"source": source, "article": numbered}, ensure_ascii=False),
            text_format=Review,
            max_output_tokens=4096,
            store=False,
        )
    if response.status != "completed" or response.output_parsed is None:
        raise ValueError("Incomplete review")
    return response.output_parsed.findings


def fix_line(line, kind, previous, title):
    # Model output never supplies replacement text. Avoid inline markup, links and quotes.
    if kind == "footnote":
        return re.sub(r"^(\[\^[0-9]+\]:)(?=\S)", r"\1 ", line)
    if line.startswith(("    ", "\t")) or re.search(r'https?://|[\[\]`{}<>|「」『』"]', line, re.IGNORECASE):
        return line
    if kind == "heading":
        return re.sub(r"^# ", "## ", line)
    if kind == "bullet":
        return re.sub(r"^[•Ø§] +", "- ", line)
    if kind == "spacing":
        return re.sub(r"(?<=[一-鿿])(?=[a-zA-Z0-9])|(?<=[a-zA-Z0-9])(?=[一-鿿])", " ", line)
    if (
        kind == "duplicate"
        and line.strip()
        and (line == previous or (not previous and line.removeprefix("## ") == title))
    ):
        return ""
    return line


def apply_review(article, findings):
    lines = article.split("\n")
    header_end = lines.index("---", 1)
    title = json.loads(lines[1].removeprefix("title: "))
    fixed, pending = [], []
    # Do not modify code blocks or multi-line inline code.
    has_code = "`" in article or "~~~" in article
    by_line = {}
    for finding in findings:
        if not 0 <= finding.line <= len(lines) or finding.kind not in ADVICE:
            raise ValueError("Invalid finding")
        by_line.setdefault(finding.line, set()).add(finding.kind)
    for number, kinds in sorted(by_line.items()):
        for kind in sorted(kinds):
            label = f"第 {number} 行" if number else "全文"
            item = f"- {label} · {ADVICE[kind]}"
            if number > header_end + 1 and not has_code:
                index = number - 1
                previous = next((s for s in reversed(lines[header_end + 1 : index]) if s.strip()), "")
                line = lines[index]
                updated = fix_line(line, kind, previous, title)
                if updated != line:
                    lines[index] = updated
                    fixed.append(item)
                    continue
            pending.append(item)
    report = REPORT
    if fixed:
        report += "**已自動修正**\n\n" + "\n".join(fixed) + "\n\n"
    if pending:
        report += "**請人工確認**\n\n" + "\n".join(pending) + "\n"
    if not fixed and not pending:
        report += "未發現需修正的項目。\n"
    if fixed and not any(line.strip() for line in lines[header_end + 1 :]):
        raise ValueError("Empty post after review")
    return "\n".join(lines), report


def review(inbox):
    if not os.getenv("OPENAI_API_KEY", "").strip():
        return None
    result = json.loads((inbox / "result.json").read_text(encoding="utf-8"))
    post = ROOT / result["post"]
    if post.resolve().parent != ROOT / "_newsroom" or post.suffix != ".md" or post.is_symlink():
        raise ValueError("Invalid NewsRoom post path")
    article = post.read_text(encoding="utf-8")
    source = (inbox / "review-source.txt").read_text(encoding="utf-8")
    try:
        findings = request_review(source, article)
    except (OpenAIError, TimeoutError, ValueError):
        # Exceptions and refusal text may contain request data or credentials.
        return REPORT + "審查未完成，已保留 Claude 原稿。請人工核對文章及 API 設定。\n"
    if any(item.kind == "privacy" for item in findings):
        raise SystemExit("OpenAI 偵測到可能的私人資訊，已停止推送。請檢查原稿。")
    try:
        updated, report = apply_review(article, findings)
        if not source.strip():
            report += "\n原稿經過濾後沒有可供比對的文字，請對照原信確認。\n"
        check_public(updated)
    except (ValueError, IndexError):
        return REPORT + "審查結果未通過驗證，已保留 Claude 原稿。請人工確認。\n"
    if updated != article:
        post.write_text(updated, encoding="utf-8")
    return report


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    message = review(folder)
    if message:
        (folder / "review.md").write_text(message, encoding="utf-8")
