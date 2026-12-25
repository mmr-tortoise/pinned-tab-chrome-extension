import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, openFixedGroup, startSite, until } from "./chrome.js";

/** url を開いているピンを閉じ、休止中になるまで待つ。 */
async function suspendByClosing(chrome, url) {
  const { id } = (await listTabs(chrome)).find((tab) => tab.url === url);
  await chrome.run((id) => globalThis.chrome.tabs.remove(id), id);
  await until(async () => !(await listTabs(chrome)).some((tab) => tab.url === url), "ピンの休止");
}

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
  assert.deepEqual(await openPopup(), ["仕事2/2", "pin1", "pin2", "開発1/1", "pin3"], "起動中の数とピンの数を示す");
  assert.deepEqual(await openPopup("仕事"), ["仕事2/2", "開発1/1", "pin3"], "折りたたむと、見出しだけになる");
  assert.deepEqual(await openPopup(), ["仕事2/2", "開発1/1", "pin3"], "開き直しても、折りたたんだまま");
  assert.deepEqual(await saved(), before, "構成と、タブの並びのグループの開閉は変わらない");
  assert.deepEqual(await openPopup("仕事"), ["仕事2/2", "pin1", "pin2", "開発1/1", "pin3"], "もう一度押すと開く");

  for (const path of ["/pin1", "/pin3"]) await suspendByClosing(chrome, site.origin + path);
  assert.deepEqual(await openPopup("仕事"), ["仕事1/2", "開発0/1", "pin3"], "休止中のピンは、起動中の数に入れない");
  assert.deepEqual(site.requests, []);
});

test("右クリックメニューからの依頼で、折りたたんだグループのピンでも編集欄が開く", { timeout: 30000 }, async (t) => {
  const site = await startSite();
  const chrome = await launch({ urls: [`${site.origin}/normal`] });
  t.after(async () => {
    await chrome.close();
    site.close();
  });
  await openFixedGroup(chrome, "仕事", [`${site.origin}/pin1`, `${site.origin}/pin2`]);
  // Chrome のメニューは画面なしでは押せない。項目があることと、選んだ後のポップアップの動きを確かめる。
  await chrome.run(() => globalThis.chrome.contextMenus.update("edit-pin", { enabled: true }));
  const pinId = await chrome.run(async () => {
    const { local, session } = globalThis.chrome.storage;
    const group = (await local.get("config")).config.groups.find((g) => g.title === "仕事");
    await local.set({ popupCollapsed: [group.id] });
    await session.set({ popupRequest: { pinId: group.pins[1].id } });
    return group.pins[1].id;
  });
  const edited = await chrome.runInPopup(async () => {
    const until = async (get) => {
      while (!get()) await new Promise((resolve) => setTimeout(resolve, 20));
      return get();
    };
    const input = /** @type {HTMLInputElement} */ (await until(() => document.querySelector("#groups form input")));
    const before = { value: input.value, focused: document.activeElement === input };
    input.value = "資料";
    input.form.requestSubmit();
    await until(() => !document.querySelector("#groups form"));
    return { ...before, pinsAfter: document.querySelectorAll(".pin").length };
  });
  assert.deepEqual(edited, { value: "題名 /pin2", focused: true, pinsAfter: 0 }, "保存すると、また折りたたむ");
  const pins = await chrome.run(async () => (await globalThis.chrome.storage.local.get("config")).config.groups.find((g) => g.title === "仕事").pins);
  assert.equal(pins.find((pin) => pin.id === pinId).title, "資料");

  await chrome.run(() => globalThis.chrome.storage.session.set({ popupRequest: { message: "このタブはピンではありません" } }));
  const messageAfter = () =>
    chrome.runInPopup(async () => {
      while (!document.querySelector(".fold")) await new Promise((resolve) => setTimeout(resolve, 20));
      return document.getElementById("message").textContent;
    });
  assert.equal(await messageAfter(), "このタブはピンではありません");
  assert.equal(await messageAfter(), "", "依頼は 1 回だけ使う");
});
