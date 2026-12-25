import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, startSite, until } from "./chrome.js";

// 休止でタブ ID が変わらない設定と、変わる設定の両方で確かめる。
for (const args of [[], ["--disable-field-trial-config"]]) {
  const label = args.length > 0 ? "（タブ ID が変わる設定）" : "";

  test(`区切りより上のタブはピンになり、下へ出すと通常のタブに戻る${label}`, { timeout: 60000 }, async (t) => {
    const site = await startSite();
    t.after(() => site.close());
    let chrome = await launch({ args, urls: [`${site.origin}/normal`] });
    t.after(() => chrome.close());

    // 区切りは「─」、休止中の代替ページは「休」、表示中のタブは「*」で表す。
    const strip = async () =>
      (await listTabs(chrome, { withDivider: true }))
        .map((tab) => {
          const name = tab.divider ? "─" : tab.url.endsWith("newtab/") ? "新しいタブ" : tab.title.replace("題名 /", "");
          return (tab.active ? "*" : "") + (tab.placeholder ? (tab.discarded ? "休" : "代") : "") + name;
        })
        .join(" ");
    const expectStrip = async (expected, what) => {
      await until(async () => (await strip()) === expected, what, 8000).catch(() => {});
      assert.equal(await strip(), expected, what);
    };
    const find = async (name) => {
      const tabs = await listTabs(chrome, { withDivider: true });
      return tabs.find((tab) => (name === "─" ? tab.divider : tab.title === `題名 /${name}`));
    };
    // 休止でタブ ID が変わることがあるので、調べるのと動かすのを、続けて Chrome の中で行う。
    const select = (name) =>
      chrome.run(
        async (title) => {
          const { tabs, runtime } = globalThis.chrome;
          const tab = (await tabs.query({})).find((t) => (title ? t.title === title : t.url === runtime.getURL("divider.html")));
          await tabs.update(tab.id, { active: true });
        },
        name === "─" ? null : `題名 /${name}`,
      );
    /** タブを、区切りのすぐ上か、すぐ下へ動かす。 */
    const moveToDivider = (name, side) =>
      chrome.run(
        async (title, below) => {
          const { tabs, runtime } = globalThis.chrome;
          const all = await tabs.query({});
          const tab = all.find((t) => t.title === title);
          const to = all.find((t) => t.url === runtime.getURL("divider.html")).index;
          await tabs.move(tab.id, { index: to + (below ? 1 : 0) - (tab.index < to ? 1 : 0) });
        },
        `題名 /${name}`,
        side === "下",
      );

    await chrome.run(async (origin) => {
      for (const name of ["pin1", "pin2"]) await globalThis.chrome.tabs.create({ url: `${origin}/${name}`, active: false });
    }, site.origin);
    await expectStrip("*normal pin1 pin2", "ピンが無ければ、区切りも無い");

    const { id: pin1 } = await find("pin1");
    const result = await chrome.runInPopup((tabId) => globalThis.chrome.runtime.sendMessage({ type: "registerTab", tabId }), pin1);
    assert.equal(result.error, undefined);
    await expectStrip("pin1 ─ *normal pin2", "ポップアップから登録する");
    await moveToDivider("pin2", "上");
    await until(async () => {
      const { config } = await chrome.run(() => globalThis.chrome.storage.local.get("config"));
      return config.groups.at(-1).pins.length === 2;
    }, "上へ移して登録する");
    await expectStrip("pin1 pin2 ─ *normal", "上へ移す");

    site.requests.length = 0;
    await chrome.run((id) => globalThis.chrome.tabs.remove(id), (await find("pin1")).id);
    await expectStrip("休pin1 pin2 ─ *normal", "ピンを閉じても残る");
    await chrome.run((id) => globalThis.chrome.tabs.remove(id), (await find("─")).id);
    await expectStrip("休pin1 pin2 ─ *normal", "区切りを閉じても残る");
    assert.deepEqual(site.requests, []);

    await select("pin2");
    await select("─");
    await expectStrip("休pin1 pin2 ─ *normal", "隣から区切りを選ぶと、通り抜ける");
    await select("pin2");
    await chrome.runInPage(`${site.origin}/pin2`, () => document.querySelector('a[href="/child1"]').click());
    await expectStrip("休pin1 pin2 ─ *child1 normal", "ピンから開いたタブは、区切りの下に出る");

    await chrome.quit();
    chrome = await launch({ args: [...args, "--restore-last-session"], urls: [], profile: chrome.profile });
    await until(async () => (await strip()).startsWith("休pin1 休pin2 ─ *child1"), "再起動すると休止して並ぶ", 8000).catch(() => {});
    assert.match(await strip(), /^休pin1 休pin2 ─ \*child1 \S+$/);

    await moveToDivider("pin2", "下");
    await until(async () => (await strip()).startsWith("休pin1 ─ pin2 *child1"), "下へ移すと、元のページに戻る", 8000).catch(() => {});
    assert.match(await strip(), /^休pin1 ─ pin2 \*child1 \S+$/);
  });
}
