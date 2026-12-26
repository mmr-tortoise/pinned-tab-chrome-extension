import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, openFixedGroup, startSite, until } from "./chrome.js";

// 画面なしではキーを押せない。Chrome がキーを受け取ったときと同じイベントを起こす。
test("キーボードショートカットで、ピンにし、元のページに戻り、URL をコピーし、通常タブを閉じる確認を出す", { timeout: 40000 }, async (t) => {
  const site = await startSite();
  const chrome = await launch({ urls: [`${site.origin}/n1`] });
  t.after(async () => {
    await chrome.close();
    site.close();
  });
  const press = (name) =>
    chrome.run(async (name) => {
      const [tab] = await globalThis.chrome.tabs.query({ active: true, lastFocusedWindow: true });
      /** @type {any} */ (globalThis.chrome.commands.onCommand).dispatch(name, tab);
    }, name);
  const strip = async () =>
    (await listTabs(chrome, { withDivider: true })).map((tab) => (tab.divider ? "─" : tab.title.replace("題名 /", ""))).join(" ");
  const expectStrip = async (expected, what) => {
    await until(async () => (await strip()) === expected, what, 8000).catch(() => {});
    assert.equal(await strip(), expected, what);
  };
  /** ポップアップを開き、開いた後で request を頼む。画面に出た文と、コピーした文を返す。 */
  const ask = (request) =>
    chrome.runInPopup(async (request) => {
      const wait = async (check) => {
        for (let i = 0; i < 100 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 20));
      };
      await wait(() => document.querySelector(".pin"));
      // 利用者のクリップボードを書き換えないよう、コピーのイベントだけを起こす。
      let copied = null;
      document.execCommand = () => {
        const event = new ClipboardEvent("copy", { clipboardData: new DataTransfer(), cancelable: true });
        document.dispatchEvent(event);
        copied = event.clipboardData.getData("text/plain");
        return event.defaultPrevented;
      };
      await globalThis.chrome.storage.session.set({ popupRequest: request });
      const message = document.getElementById("message");
      await wait(() => message.textContent || document.activeElement.id === "close-ok");
      const { popupRequest } = await globalThis.chrome.storage.session.get("popupRequest");
      const visible = [...document.body.children].filter((node) => node.checkVisibility()).map((node) => node.id);
      return { copied, message: message.textContent, focused: document.activeElement.id, visible, left: popupRequest ?? null };
    }, request);

  await openFixedGroup(chrome, "仕事", [`${site.origin}/g1`]);
  await expectStrip("g1 ─ n1", "はじめ");
  await press("toggle-pins");
  await expectStrip("g1 n1 ─", "表示中のタブをピンにする");
  await press("toggle-pins");
  await expectStrip("g1 ─ n1", "もう一度押すと、登録を外す");

  assert.deepEqual(await ask({ copy: "コピーする文", message: "伝える文" }), {
    copied: "コピーする文",
    message: "伝える文",
    focused: "",
    visible: ["message"],
    left: null,
  });
  const confirm = await ask({ closeNormal: true });
  assert.equal(confirm.focused, "close-ok", "Enter だけで閉じられる");
  assert.equal(confirm.message, "");
  await expectStrip("g1 ─ n1", "確認に答えるまで、何も閉じない");

  // ポップアップが開くと、本物のクリップボードを書き換えてしまう。開かせず、頼んだことだけを見る。
  await chrome.run(() => {
    globalThis.chrome.action.openPopup = async () => {};
  });
  const requestOf = async (name) => {
    await chrome.run(() => globalThis.chrome.storage.session.remove("popupRequest"));
    await press(name);
    return until(() => chrome.run(async () => (await globalThis.chrome.storage.session.get("popupRequest")).popupRequest), `${name} の依頼`);
  };
  const activate = async (part) => {
    const { id } = (await listTabs(chrome)).find((tab) => tab.title.includes(part));
    await chrome.run((id) => globalThis.chrome.tabs.update(id, { active: true }).then(() => {}), id);
  };
  const pageOfPin = async () => (await listTabs(chrome)).find((tab) => tab.group === "仕事").url.replace(site.origin, "");

  await activate("n1");
  assert.deepEqual(await requestOf("copy-url"), { copy: `${site.origin}/n1`, message: chrome.msg("urlCopied") });
  assert.deepEqual(await requestOf("copy-markdown"), { copy: `[題名 /n1](${site.origin}/n1)`, message: chrome.msg("markdownCopied") });
  assert.deepEqual(await requestOf("return-to-pinned-page"), { message: chrome.msg("notPin") }, "通常タブは移動させない");

  await activate("g1");
  await chrome.runInPage(`${site.origin}/g1`, () => {
    location.href = "/next";
  });
  await until(async () => (await pageOfPin()) === "/next", "ピンの中での移動");
  await press("return-to-pinned-page");
  await until(async () => (await pageOfPin()) === "/g1", "元のページに戻る");
  const { length } = site.requests;
  assert.deepEqual(await requestOf("return-to-pinned-page"), { message: chrome.msg("alreadyOnPinnedPage") });
  assert.equal(site.requests.length, length, "元のページを表示しているときは、読み込み直さない");
});

test("設定ページに、キーの割り当てが出る", { timeout: 30000 }, async (t) => {
  const chrome = await launch();
  t.after(() => chrome.close());
  const rows = await chrome.runInExtensionPage("options.html", async () => {
    const table = /** @type {HTMLTableElement} */ (document.getElementById("shortcuts"));
    while (table.rows.length < 8) await new Promise((resolve) => setTimeout(resolve, 20));
    return [...table.rows].slice(1).map((row) => [...row.cells].map((cell) => cell.textContent));
  });
  const none = chrome.msg("shortcutNone");
  // 最初から割り当てられるのは、Chrome が使っていないキーだけ。おすすめのキーは、Chrome の書き方に揃える。
  assert.deepEqual(rows.map(([action, recommended, current]) => [action, current === none ? none : current === recommended]), [
    [chrome.msg("closeNormal"), true],
    [chrome.msg("menuTogglePins"), none],
    [chrome.msg("returnToPinnedPage"), none],
    [chrome.msg("copyUrl"), none],
    [chrome.msg("copyMarkdown"), none],
    [chrome.msg("switchRecent"), true],
    [chrome.msg("switchRecentBack"), true],
  ]);
  const names = await chrome.run(async () => (await globalThis.chrome.commands.getAll()).map(({ name }) => name).filter((name) => !name.startsWith("_")));
  assert.equal(names.length, rows.length, "すべてのショートカットを載せる");

  const command = await chrome.runInExtensionPage("options.html", () => document.getElementById("ctrl-tab-command").textContent);
  await chrome.run(() => globalThis.chrome.tabs.create({ url: "chrome://extensions/" }).then(() => {}));
  await chrome.runInPage("chrome://extensions/", `async () => { while (!chrome.developerPrivate) await new Promise((r) => setTimeout(r, 20)); ${command} }`);
  const assigned = async () => {
    const commands = await chrome.run(() => globalThis.chrome.commands.getAll());
    return commands.filter(({ name }) => name.startsWith("switch-")).map(({ shortcut }) => shortcut);
  };
  // Tab は、macOS では ⇥、ほかの OS では Tab と書かれる。
  const isTab = (shortcut) => /⇥|Tab/.test(shortcut);
  await until(async () => (await assigned()).every(isTab), "Ctrl+Tab の割り当て").catch(() => {});
  const keys = await assigned();
  assert.ok(keys.every(isTab) && new Set(keys).size === 2, `載せたコマンドで、2 つのキーを Ctrl+Tab に変えられる: ${keys}`);
});
