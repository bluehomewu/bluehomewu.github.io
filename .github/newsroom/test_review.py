"""Offline NewsRoom conversion and review checks. No API keys or mail required."""

import json
import os
import tempfile
import unittest
from email.message import EmailMessage
from pathlib import Path
from unittest.mock import patch

import convert
import review
from pydantic import ValidationError

HEADER = '---\ntitle: "新產品"\ndate: "2026-10-30 10:00:00 +0800"\n---\n\n'


class ReviewTests(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(review, "ROOT", root))
        self.enterContext(patch.dict(os.environ, OPENAI_API_KEY="fake", OPENAI_MODEL=""))
        self.inbox = root / "newsroom-inbox" / "abcd1234"
        self.inbox.mkdir(parents=True)
        self.post = root / "_newsroom" / "2026-10-30-example.md"
        self.post.parent.mkdir()
        self.post.write_text(HEADER + "搭載AI晶片\n", encoding="utf-8")
        (self.inbox / "result.json").write_text(json.dumps({"post": str(self.post.relative_to(root))}))
        (self.inbox / "review-source.txt").write_text("搭載AI晶片", encoding="utf-8")
        client = self.enterContext(patch.object(review, "OpenAI"))
        self.parse = client.return_value.__enter__.return_value.responses.parse
        self.parse.return_value.status = "completed"
        self.parse.return_value.output_parsed = review.Review(findings=[])

    def findings(self, *items):
        self.parse.return_value.output_parsed = review.Review(
            findings=[review.Finding(line=line, kind=kind) for line, kind in items]
        )

    def test_no_key(self):
        os.environ["OPENAI_API_KEY"] = ""
        self.assertIsNone(review.review(self.inbox))
        self.parse.assert_not_called()

    def test_clean_and_model_override(self):
        for model in ("", " custom "):
            os.environ["OPENAI_MODEL"] = model
            self.assertIn("未發現", review.review(self.inbox))
            args = self.parse.call_args.kwargs
            self.assertEqual(args["model"], model.strip() or "gpt-6.1-terra")
            self.assertIs(args["store"], False)
            self.assertIs(args["text_format"], review.Review)

    def test_fixes_and_advice(self):
        self.post.write_text(HEADER + "新產品\n# 新亮點\n• 搭載AI晶片\n售價 300 元\n售價 300 元\n[^1]:規格\n")
        self.findings(
            (6, "duplicate"),
            (7, "heading"),
            (8, "spacing"),
            (8, "bullet"),
            (9, "price"),
            (10, "duplicate"),
            (11, "footnote"),
        )
        report = review.review(self.inbox)
        self.assertIn("已自動修正", report)
        self.assertIn("第 9 行", report)
        self.assertIn("請人工確認", report)
        self.assertNotIn("300", report)
        self.assertEqual(
            self.post.read_text(), HEADER + "\n## 新亮點\n- 搭載 AI 晶片\n售價 300 元\n\n[^1]: 規格\n"
        )

    def test_protected_content(self):
        original = HEADER + "「產品X」\n[產品X](https://example.org)\n{{產品X}}\n|產品X|\n"
        self.post.write_text(original)
        self.findings(*[(line, "spacing") for line in range(1, 10)], (6, "duplicate"))
        self.assertIn("請人工確認", review.review(self.inbox))
        self.assertEqual(self.post.read_text(), original)
        with self.assertRaises(ValidationError):
            review.Finding(kind="spacing", line=6, replacement="arbitrary text")

    def test_review_cannot_remove_the_entire_body(self):
        self.post.write_text(HEADER + "新產品\n")
        self.findings((6, "duplicate"))
        self.assertIn("未通過驗證", review.review(self.inbox))
        self.assertEqual(self.post.read_text(), HEADER + "新產品\n")

    def test_empty_reference_is_disclosed(self):
        (self.inbox / "review-source.txt").write_text("")
        self.assertIn("請對照原信", review.review(self.inbox))

    def test_invalid_line_discards_whole_review(self):
        self.findings((6, "spacing"), (900, "date"))
        self.assertIn("未通過驗證", review.review(self.inbox))
        self.assertEqual(self.post.read_text(), HEADER + "搭載AI晶片\n")

    def test_privacy_blocks_publication(self):
        self.findings((6, "spacing"), (0, "privacy"))
        with self.assertRaises(SystemExit):
            review.review(self.inbox)
        for sensitive in ("name@example.org", "https://drive.google.com/a", "0912-345-678", "(02) 2222-4444"):
            with self.assertRaises(ValueError):
                convert.check_public(sensitive)

    def test_failed_or_incomplete_review(self):
        self.findings((6, "spacing"))
        self.parse.return_value.status = "incomplete"
        self.assertIn("未完成", review.review(self.inbox))
        self.parse.side_effect = TimeoutError("private data")
        report = review.review(self.inbox)
        self.assertIn("未完成", report)
        self.assertNotIn("private data", report)
        self.assertEqual(self.post.read_text(), HEADER + "搭載AI晶片\n")

    def test_convert_then_review(self):
        mail = EmailMessage()
        mail["Subject"] = "新品發表"
        mail["From"] = "Secret Sender <private@example.org>"
        mail["Date"] = "Fri, 30 Oct 2026 10:00:00 +0800"
        mail.set_content("發表新品\nhttps://drive.google.com/private\n媒體聯絡人\n私人姓名\n0912-345-678")
        (self.inbox / "email.eml").write_bytes(mail.as_bytes())
        draft = {
            "is_press_release": True,
            "title": "新品發表",
            "slug": "new",
            "description": "新品",
            "tags": [],
            "source_name": "Example",
            "brand": "Example",
            "body_markdown": "發表新品",
            "images": [],
            "publish_at": "",
        }
        canned = self.inbox / "sample.json"
        canned.write_text(json.dumps(draft))
        with (
            patch.multiple(convert, ROOT=review.ROOT, POSTS_DIR=self.post.parent),
            patch.object(convert, "resolve_url", side_effect=lambda url: url),
        ):
            result = convert.process(self.inbox, canned)
        (self.inbox / "result.json").write_text(json.dumps(result))
        review.review(self.inbox)
        payload = json.loads(self.parse.call_args.kwargs["input"])
        self.assertEqual(payload["source"].strip(), "發表新品")
        self.assertIn("新品發表", payload["article"])
        self.assertNotIn("private", (self.inbox / "pr_body.md").read_text())


if __name__ == "__main__":
    unittest.main()
