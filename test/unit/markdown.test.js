import assert from "node:assert/strict";
import { test } from "node:test";
import { markdownLink } from "../../extension/lib/markdown.js";

test("題名と URL を、Markdown のリンクにする", () => {
  assert.equal(markdownLink("題名", "https://example.com/a?b=1#c"), "[題名](https://example.com/a?b=1#c)");
});

test("題名の角括弧とバックスラッシュ、URL の丸括弧で、リンクが切れない", () => {
  assert.equal(markdownLink("[1] a\\b", "https://example.com/A_(b)"), "[\\[1\\] a\\\\b](https://example.com/A_%28b%29)");
});

test("題名の改行は空白にし、題名が無ければ URL を使う", () => {
  assert.equal(markdownLink(" 1 行目\n 2 行目 ", "https://example.com/"), "[1 行目 2 行目](https://example.com/)");
  assert.equal(markdownLink("", "https://example.com/"), "[https://example.com/](https://example.com/)");
});
