import assert from "node:assert/strict";
import { test } from "node:test";
import { launch } from "./chrome.js";

test("画面の文言が、Chrome の表示言語で出る", { timeout: 30000 }, async (t) => {
  const chrome = await launch();
  t.after(() => chrome.close());
  const { name, description } = await chrome.run(() => globalThis.chrome.runtime.getManifest());
  assert.deepEqual({ name, description }, { name: chrome.msg("extName"), description: chrome.msg("extDescription") });

  for (const page of ["popup.html", "options.html"]) {
    const { lang, texts } = await chrome.runInExtensionPage(page, async () => {
      const nodes = [...document.querySelectorAll("[data-msg], [data-placeholder]")];
      const shown = (node) => (node.dataset.msg ? node.textContent : node.getAttribute("placeholder"));
      for (let i = 0; i < 100 && !shown(nodes[0]); i++) await new Promise((r) => setTimeout(r, 20));
      return { lang: document.documentElement.lang, texts: nodes.map((node) => [node.dataset.msg ?? node.dataset.placeholder, shown(node)]) };
    });
    assert.equal(lang, chrome.lang, page);
    assert.ok(texts.length > 5, page);
    for (const [key, text] of texts) assert.equal(text, chrome.msg(key), `${page} の ${key}`);
  }
});
