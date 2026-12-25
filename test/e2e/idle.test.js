import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, openFixedGroup, startSite, until } from "./chrome.js";

// 休止でタブ ID が変わらない設定と、変わる設定の両方で確かめる。
for (const args of [[], ["--disable-field-trial-config"]]) {
  const label = args.length > 0 ? "（タブ ID が変わる設定）" : "";

  test(`使っていないピンは、見ていたページのまま休止し、書きかけの内容も戻る${label}`, { timeout: 30000 }, async (t) => {
    const site = await startSite();
    const chrome = await launch({ args, urls: [`${site.origin}/normal`] });
    t.after(async () => {
      await chrome.close();
      site.close();
    });
    await openFixedGroup(chrome, "仕事", ["guarded", "awake"].map((name) => `${site.origin}/${name}`));

    const find = async (path) => (await listTabs(chrome)).find((tab) => tab.url === site.origin + path);
    const activate = async (path) => {
      await chrome.run((id) => globalThis.chrome.tabs.update(id, { active: true }), (await find(path)).id);
      await until(async () => (await find(path)).active, `${path} の選択`);
    };

    // 元のページから別のページへ進み、入力の途中で通常タブへ移る。
    const inner = `${site.origin}/guarded/inner`;
    await activate("/guarded");
    await chrome.run((id, url) => globalThis.chrome.tabs.update(id, { url }), (await find("/guarded")).id, inner);
    await until(async () => (await find("/guarded/inner"))?.title === "題名 /guarded/inner", "別のページの表示");
    await chrome.runInPage(inner, () => {
      document.querySelector("input").focus();
      document.execCommand("insertText", false, "書きかけ");
    });
    await activate("/normal");

    const { config } = await chrome.run(() => globalThis.chrome.storage.local.get("config"));
    const [, awake] = config.groups.find((group) => group.title === "仕事").pins;
    await chrome.runInPopup((pinId) => globalThis.chrome.runtime.sendMessage({ type: "setKeepAwake", pinId, keepAwake: true }), awake.id);

    // 待ち時間と、時間を数える間隔を縮める。
    site.requests.length = 0;
    await chrome.run(async () => {
      const { config } = await globalThis.chrome.storage.local.get("config");
      config.settings.suspendAfterMinutes = 0.05;
      await globalThis.chrome.storage.local.set({ config });
      await globalThis.chrome.alarms.create("idle", { periodInMinutes: 0.005 });
    });
    await until(async () => (await find("/guarded/inner"))?.discarded, "自動休止", 10000);

    const tabs = await listTabs(chrome);
    assert.deepEqual(
      tabs.map((tab) => [tab.group, tab.title, tab.discarded, tab.active]),
      [
        ["仕事", "題名 /guarded/inner", true, false],
        ["仕事", "題名 /awake", false, false],
        [null, "題名 /normal", false, true],
      ],
    );
    assert.deepEqual(site.requests, [], "休止では通信しない");

    await activate("/guarded/inner");
    await until(() => site.requests.length > 0, "読み込み直し");
    const memo = () => chrome.runInPage(inner, () => document.querySelector("input")?.value);
    await until(async () => (await memo()) === "書きかけ", "書きかけの復元").catch(() => {});
    assert.equal(await memo(), "書きかけ");
    assert.deepEqual(site.requests, ["/guarded/inner"]);
  });
}
