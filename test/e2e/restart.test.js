import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, openFixedGroup, startSite, until } from "./chrome.js";

// 休止でタブ ID が変わらない設定と、変わる設定の両方で確かめる。
for (const args of [[], ["--disable-field-trial-config"]]) {
  const label = args.length > 0 ? "（タブ ID が変わる設定）" : "";

  const setUp = async (t) => {
    const site = await startSite();
    const chrome = await launch({ args, urls: [`${site.origin}/normal`] });
    t.after(() => site.close());
    await openFixedGroup(chrome, "仕事", ["pin1", "pin2", "pin3"].map((name) => `${site.origin}/${name}`));
    // pin1 は休止中、pin2 はサイト内の別のページ、pin3 は元のページを開いたままにする。
    await chrome.run(async (origin) => {
      const { tabs } = globalThis.chrome;
      const find = async (path) => (await tabs.query({})).find((tab) => tab.url === origin + path);
      await tabs.remove((await find("/pin1")).id);
      await tabs.update((await find("/pin2")).id, { url: `${origin}/pin2/inner` });
    }, site.origin);
    await until(async () => {
      const tabs = await listTabs(chrome);
      return tabs[0].discarded && tabs[1].title === "題名 /pin2/inner";
    }, "再起動前の状態");
    return { site, chrome };
  };

  const shape = async (chrome) => (await listTabs(chrome)).map((tab) => [tab.group, tab.title, tab.placeholder && tab.discarded]);

  test(`Chrome を再起動すると、ピンは元のページを指して休止する${label}`, { timeout: 60000 }, async (t) => {
    const { site, chrome: before } = await setUp(t);
    await before.quit();
    site.requests.length = 0;

    const chrome = await launch({ args: [...args, "--restore-last-session"], urls: [], profile: before.profile });
    t.after(() => chrome.close());
    const expected = [
      ["仕事", "題名 /pin1", true],
      ["仕事", "題名 /pin2", true],
      ["仕事", "題名 /pin3", true],
      [null, "題名 /normal", false],
    ];
    await until(async () => JSON.stringify(await shape(chrome)) === JSON.stringify(expected), "起動時の照合", 8000).catch(() => {});
    assert.deepEqual(await shape(chrome), expected);

    const pins = site.requests.filter((path) => path !== "/normal");
    t.diagnostic(`起動時にピンのサイトへ届いたリクエスト: ${pins.join(", ") || "なし"}`);
    assert.ok(!pins.includes("/pin1"), "休止中だったピンは通信しない");
    assert.equal(new Set(pins).size, pins.length, "起動中だったピンも、通信は多くて 1 回");

    site.requests.length = 0;
    const [, pin2] = await listTabs(chrome);
    await chrome.run((id) => globalThis.chrome.tabs.update(id, { active: true }), pin2.id);
    await until(() => site.requests.length > 0, "元のページを開く");
    assert.deepEqual(site.requests, ["/pin2"]);
  });

  test(`拡張を再読み込みすると、足りないピンだけを作り直す${label}`, { timeout: 60000 }, async (t) => {
    const { site, chrome } = await setUp(t);
    t.after(() => chrome.close());
    const before = await listTabs(chrome);
    site.requests.length = 0;

    await chrome.reloadExtension();
    const expected = [
      ["仕事", "題名 /pin1", true],
      ["仕事", "題名 /pin2/inner", false],
      ["仕事", "題名 /pin3", false],
      [null, "題名 /normal", false],
    ];
    await until(async () => JSON.stringify(await shape(chrome)) === JSON.stringify(expected), "ピンの作り直し", 8000).catch(() => {});
    assert.deepEqual(await shape(chrome), expected);
    assert.deepEqual((await listTabs(chrome)).slice(1).map((tab) => tab.id), before.slice(1).map((tab) => tab.id), "起動中のピンには触らない");
    assert.deepEqual(site.requests, []);
  });
}
