import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, openFixedGroup, startSite, until } from "./chrome.js";

// 画面なしではキーを押せない。Chrome がキーを受け取ったときと同じイベントを起こす。
test("キーボードショートカットで、ピンにし、URL をコピーし、通常タブを閉じる確認を出す", { timeout: 40000 }, async (t) => {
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

  assert.deepEqual(await ask({ copy: `${site.origin}/n1` }), {
    copied: `${site.origin}/n1`,
    message: chrome.msg("urlCopied"),
    focused: "",
    visible: ["message"],
    left: null,
  });
  const confirm = await ask({ closeNormal: true });
  assert.equal(confirm.focused, "close-ok", "Enter だけで閉じられる");
  assert.equal(confirm.message, "");
  await expectStrip("g1 ─ n1", "確認に答えるまで、何も閉じない");
});

test("設定ページに、キーの割り当てが出る", { timeout: 30000 }, async (t) => {
  const chrome = await launch();
  t.after(() => chrome.close());
  const rows = await chrome.runInExtensionPage("options.html", async () => {
    const table = /** @type {HTMLTableElement} */ (document.getElementById("shortcuts"));
    while (table.rows.length < 6) await new Promise((resolve) => setTimeout(resolve, 20));
    return [...table.rows].slice(1).map((row) => [...row.cells].map((cell) => cell.textContent));
  });
  const [closeNormal, ...others] = rows;
  // おすすめのキーは、Chrome の書き方に揃える。最初から割り当てられるのは、Chrome が使っていないキーだけ。
  assert.deepEqual(closeNormal, [chrome.msg("closeNormal"), closeNormal[2], closeNormal[2]]);
  assert.deepEqual(others.map(([action, , current]) => [action, current]), [
    [chrome.msg("menuTogglePins"), chrome.msg("shortcutNone")],
    [chrome.msg("copyUrl"), chrome.msg("shortcutNone")],
    [chrome.msg("switchRecent"), chrome.msg("shortcutNone")],
    [chrome.msg("switchRecentBack"), chrome.msg("shortcutNone")],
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
  await until(async () => (await assigned()).every(Boolean), "Ctrl+Tab の割り当て");
  assert.equal(new Set(await assigned()).size, 2, "載せたコマンドで、2 つのキーを割り当てられる");
});
