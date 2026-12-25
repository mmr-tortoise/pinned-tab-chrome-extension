import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, startSite, until } from "./chrome.js";

// 休止でタブ ID が変わらない設定と、変わる設定の両方で確かめる。
for (const args of [[], ["--disable-field-trial-config"]]) {
  const label = args.length > 0 ? "（タブ ID が変わる設定）" : "";

  test(`Chrome の固定タブも、閉じると休止して残り、固定を解除すると通常のタブに戻る${label}`, { timeout: 60000 }, async (t) => {
    const site = await startSite();
    t.after(() => site.close());
    let chrome = await launch({ args, urls: [`${site.origin}/normal`] });
    t.after(() => chrome.close());

    const shape = async () => (await listTabs(chrome)).map((tab) => [tab.pinned, tab.title, tab.placeholder && tab.discarded]);
    const expectTabs = async (expected, what) => {
      await until(async () => JSON.stringify(await shape()) === JSON.stringify(expected), what, 8000).catch(() => {});
      assert.deepEqual(await shape(), expected, what);
    };
    const update = async (title, properties) => {
      const { id } = (await listTabs(chrome)).find((tab) => tab.title === title);
      await chrome.run((id, properties) => globalThis.chrome.tabs.update(id, properties).then(() => {}), id, properties);
    };

    await chrome.run(async (origin) => {
      for (const name of ["pin1", "pin2"]) await globalThis.chrome.tabs.create({ url: `${origin}/${name}`, pinned: true, active: false });
    }, site.origin);
    await until(async () => {
      const { config } = await chrome.run(() => globalThis.chrome.storage.local.get("config"));
      return config?.groups[0].pins.length === 2;
    }, "固定タブの登録");
    await expectTabs([[true, "題名 /pin1", false], [true, "題名 /pin2", false], [false, "題名 /normal", false]], "登録しても見た目は変わらない");

    site.requests.length = 0;
    const [pin1] = await listTabs(chrome);
    await chrome.run((id) => globalThis.chrome.tabs.remove(id), pin1.id);
    await expectTabs([[true, "題名 /pin1", true], [true, "題名 /pin2", false], [false, "題名 /normal", false]], "閉じても残る");
    assert.deepEqual(site.requests, []);

    await chrome.quit();
    site.requests.length = 0;
    chrome = await launch({ args: [...args, "--restore-last-session"], urls: [], profile: chrome.profile });
    await expectTabs([[true, "題名 /pin1", true], [true, "題名 /pin2", true], [false, "題名 /normal", false]], "再起動すると休止して並ぶ");
    assert.ok(!site.requests.includes("/pin1"), "休止中だったピンは通信しない");

    site.requests.length = 0;
    await update("題名 /pin1", { active: true });
    await until(() => site.requests.length > 0, "元のページを開く");
    assert.deepEqual(site.requests, ["/pin1"]);

    await update("題名 /pin2", { pinned: false });
    await until(async () => {
      const { config } = await chrome.run(() => globalThis.chrome.storage.local.get("config"));
      return config.groups[0].pins.length === 1;
    }, "登録を外す");
    await until(async () => (await listTabs(chrome)).every((tab) => !tab.placeholder), "元のページへ戻す");
    assert.deepEqual((await shape()).map(([pinned, title]) => [pinned, title]), [[true, "題名 /pin1"], [false, "題名 /pin2"], [false, "題名 /normal"]]);
  });
}
