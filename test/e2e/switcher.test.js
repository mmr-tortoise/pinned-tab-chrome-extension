import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, openFixedGroup, startSite, until } from "./chrome.js";

const CTRL = 2;

// 画面なしでは Ctrl+Tab を押せない。Chrome がキーを受け取ったときと同じイベントを起こし、ページにはキーを離したことだけを送る。
test("起動中のタブを最近使った順に選び、キーを離すと切り替わる", { timeout: 40000 }, async (t) => {
  const site = await startSite();
  const chrome = await launch({ urls: [`${site.origin}/a`], hosts: [`${site.origin}/*`] });
  t.after(async () => {
    await chrome.close();
    site.close();
  });
  await openFixedGroup(chrome, "仕事", [`${site.origin}/pin1`, `${site.origin}/pin2`]);
  const urlOf = (path) => (path.startsWith("chrome") ? path : `${site.origin}/${path}`);
  const active = async () => (await listTabs(chrome)).find((tab) => tab.active).url;
  const expectActive = async (path, what) => {
    await until(async () => (await active()) === urlOf(path), what).catch(() => {});
    assert.equal(await active(), urlOf(path), what);
  };
  /** 使った順の記録が追いつくまで待ちながら、順に表示する。 */
  const visit = async (...paths) => {
    for (const path of paths) {
      const { id } = (await listTabs(chrome)).find((tab) => tab.url === urlOf(path));
      await chrome.run(async (id) => {
        const { storage, tabs } = globalThis.chrome;
        await tabs.update(id, { active: true });
        const latest = async () => /** @type {any} */ (await storage.session.get("session")).session?.recent[0]?.tabId;
        while ((await latest()) !== id) await new Promise((resolve) => setTimeout(resolve, 20));
      }, id);
    }
  };
  const press = (name) =>
    chrome.run(async (name) => {
      const [tab] = await globalThis.chrome.tabs.query({ active: true, lastFocusedWindow: true });
      /** @type {any} */ (globalThis.chrome.commands.onCommand).dispatch(name, tab);
    }, name);
  const overlay = (path) =>
    chrome.runInPage(urlOf(path), () => {
      const host = /** @type {HTMLElement} */ (document.querySelector("[popover]"));
      return host && { root: host.shadowRoot, text: document.documentElement.textContent.includes("pin2") };
    });
  const pressAndWait = async (path, name = "switch-recent") => {
    await press(name);
    await until(() => overlay(path), "一覧の表示");
  };

  await chrome.run(async (urls) => {
    for (const url of urls) await globalThis.chrome.tabs.create({ url, active: false });
  }, ["b", "c"].map(urlOf));
  await until(async () => (await listTabs(chrome)).every((tab) => tab.title.startsWith("題名")), "読み込み");
  const pin1 = (await listTabs(chrome)).find((tab) => tab.url === urlOf("pin1"));
  await chrome.run((id) => globalThis.chrome.tabs.remove(id), pin1.id);
  await until(async () => (await listTabs(chrome)).some((tab) => tab.placeholder && tab.discarded), "ピンの休止");

  await visit("pin2", "b", "a", "c");
  site.requests.length = 0;

  await pressAndWait("c");
  assert.deepEqual(await overlay("c"), { root: null, text: false }, "ページからは、ほかのタブの題名を読めない");
  await expectActive("c", "離すまでは切り替えない");
  await chrome.sendKey(urlOf("c"), "keyUp", "Tab", CTRL);
  assert.ok(await overlay("c"), "Tab だけを離しても、続けて選べる");
  await chrome.sendKey(urlOf("c"), "keyUp", "Control");
  await expectActive("a", "1 回押して離すと、直前のタブ");
  assert.equal(await overlay("c"), null, "一覧は残らない");

  await visit("pin2", "b", "a", "c");
  await pressAndWait("c");
  for (let i = 0; i < 2; i++) await press("switch-recent");
  await press("switch-recent-back");
  await press("switch-recent");
  // 押した分を数え終わってから離す。
  await chrome.run(() => new Promise((resolve) => setTimeout(resolve, 300)));
  await chrome.sendKey(urlOf("c"), "keyUp", "Control");
  await expectActive("pin2", "進めた数だけ、使った順にさかのぼる");

  await visit("pin2", "b", "a", "c");
  await pressAndWait("c", "switch-recent-back");
  await chrome.sendKey(urlOf("c"), "keyUp", "Control");
  await expectActive("pin2", "逆順は、いちばん前に使ったものから。休止中のピンは並ばない");

  await visit("pin2", "b", "a", "c");
  await pressAndWait("c");
  for (const key of ["ArrowRight", "ArrowRight", "ArrowLeft", "ArrowDown"]) await chrome.sendKey(urlOf("c"), "keyDown", key, CTRL);
  await chrome.sendKey(urlOf("c"), "keyUp", "Control");
  await expectActive("b", "左右の矢印で選べる。1 行しか無ければ、上下では動かない");

  await visit("c");
  await pressAndWait("c");
  await chrome.sendKey(urlOf("c"), "keyDown", "Escape", CTRL);
  await until(async () => !(await overlay("c")), "Esc で一覧を閉じる");
  await expectActive("c", "Esc では切り替えない");

  const options = await chrome.run(async () => {
    const url = globalThis.chrome.runtime.getURL("options.html");
    await globalThis.chrome.tabs.create({ url });
    return url;
  });
  await until(() => chrome.runInPage(options, () => document.readyState === "complete" && document.hasFocus()), "設定ページ");
  await chrome.runInPage(options, () => {
    globalThis.chrome.runtime.onMessage.addListener(({ type }) => {
      if (type === "switcherIconsReady") document.documentElement.dataset.icons = "ready";
    });
  });
  await visit("c", options);
  await pressAndWait(options);
  await expectActive(options, "設定ページにも一覧を出し、離すまでは切り替えない");
  await until(() => chrome.runInPage(options, () => document.documentElement.dataset.icons), "設定ページの中で、アイコンを描き終える", 5000);
  await chrome.sendKey(options, "keyUp", "Control");
  await expectActive("c", "設定ページでも、離すと切り替わる");

  await chrome.run(() => globalThis.chrome.tabs.create({ url: "chrome://version/" }).then(() => {}));
  await until(async () => (await active()) === "chrome://version/", "chrome:// のページ");
  await visit("c", "chrome://version/");
  await press("switch-recent");
  await expectActive("c", "一覧を出せないページでは、すぐに切り替える");
  assert.deepEqual(site.requests, [], "休止中のピンを起こさず、どのページも読み込み直さない");
});
