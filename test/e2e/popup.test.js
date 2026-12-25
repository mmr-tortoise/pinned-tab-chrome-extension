import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, openFixedGroup, startSite } from "./chrome.js";

test("ポップアップの一覧を折りたたむと、開き直してもそのまま残る", { timeout: 30000 }, async (t) => {
  const site = await startSite();
  const chrome = await launch({ urls: [`${site.origin}/normal`] });
  t.after(async () => {
    await chrome.close();
    site.close();
  });
  await openFixedGroup(chrome, "仕事", [`${site.origin}/pin1`, `${site.origin}/pin2`]);
  await openFixedGroup(chrome, "開発", [`${site.origin}/pin3`]);
  const saved = () =>
    chrome.run(async () => {
      const { storage, tabGroups } = globalThis.chrome;
      const groups = await tabGroups.query({});
      return { config: (await storage.local.get("config")).config, folded: groups.map((group) => group.collapsed) };
    });
  /** ポップアップを開き、title の見出しがあれば押して、一覧の文を返す。 */
  const openPopup = (title) =>
    chrome.runInPopup(async (title) => {
      const until = async (get) => {
        for (;;) {
          const value = get();
          if (value) return value;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      };
      const heading = () => [...document.querySelectorAll(".fold")].find((button) => button.querySelector(".name").textContent === title);
      const texts = () => [...document.querySelectorAll(".fold, .pin")].map((button) => button.textContent.replace("題名 /", ""));
      await until(() => document.querySelector(".fold"));
      if (!title) return texts();
      const before = heading().ariaExpanded;
      heading().focus();
      heading().click();
      await until(() => heading().ariaExpanded !== before);
      if (document.activeElement !== heading()) throw new Error("キーボードの操作位置が失われた");
      return texts();
    }, title);

  const before = await saved();
  site.requests.length = 0;
  assert.deepEqual(await openPopup(), ["仕事", "pin1", "pin2", "開発", "pin3"]);
  assert.deepEqual(await openPopup("仕事"), ["仕事2", "開発", "pin3"], "折りたたむと、ピンの数だけを示す");
  assert.deepEqual(await openPopup(), ["仕事2", "開発", "pin3"], "開き直しても、折りたたんだまま");
  assert.deepEqual(await saved(), before, "構成と、タブの並びのグループの開閉は変わらない");
  assert.deepEqual(await openPopup("仕事"), ["仕事", "pin1", "pin2", "開発", "pin3"], "もう一度押すと開く");
  assert.deepEqual(site.requests, []);
});
