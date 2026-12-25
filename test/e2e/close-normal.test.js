import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, openFixedGroup, startSite, until } from "./chrome.js";

test("通常タブだけをまとめて閉じ、休止中のピンを起こさない", { timeout: 30000 }, async (t) => {
  const site = await startSite();
  const chrome = await launch({ urls: [`${site.origin}/normal1`] });
  t.after(async () => {
    await chrome.close();
    site.close();
  });
  const strip = async () =>
    (await listTabs(chrome, { withDivider: true }))
      .map((tab) => {
        const name = tab.divider ? "─" : tab.url.endsWith("newtab/") ? "新しいタブ" : tab.title.replace("題名 /", "");
        return (tab.active ? "*" : "") + (tab.group ? `[${tab.group}]` : "") + (tab.placeholder && tab.discarded ? "休" : "") + name;
      })
      .join(" ");
  const expectStrip = async (expected, what) => {
    await until(async () => (await strip()) === expected, what, 8000).catch(() => {});
    assert.equal(await strip(), expected, what);
  };
  /**
   * ポップアップで「通常タブをすべて閉じる」を押し、確認に answer のボタンで答える。確認の文を返す。
   * ここではポップアップをタブとして開くので、そのタブも通常タブに数えられ、一緒に閉じられる。
   */
  const closeNormalTabs = (answer) =>
    chrome.runInPopup(async (answer) => {
      const visible = async (id) => {
        const button = document.getElementById(id);
        while (!button.checkVisibility()) await new Promise((resolve) => setTimeout(resolve, 20));
        return button;
      };
      (await visible("close-normal")).click();
      const button = await visible(answer);
      const { textContent } = document.querySelector("#close-confirm span");
      button.click();
      return textContent;
    }, answer);
  const openTabs = (names, group) =>
    chrome.run(
      async (urls, group) => {
        const { tabs, tabGroups } = globalThis.chrome;
        const tabIds = [];
        for (const url of urls) tabIds.push((await tabs.create({ url, active: false })).id);
        if (group) await tabGroups.update(await tabs.group({ tabIds }), { title: group });
      },
      names.map((name) => `${site.origin}/${name}`),
      group,
    );

  await openFixedGroup(chrome, "仕事", [`${site.origin}/pin1`, `${site.origin}/pin2`]);
  await openTabs(["normal2"]);
  await openTabs(["memo"], "調べもの");
  const { id: pin1 } = (await listTabs(chrome)).find((tab) => tab.title === "題名 /pin1");
  await chrome.run((id) => globalThis.chrome.tabs.remove(id), pin1);
  const before = "[仕事]休pin1 [仕事]pin2 ─ *normal1 normal2 [調べもの]memo";
  await expectStrip(before, "はじめ");
  site.requests.length = 0;

  assert.equal(await closeNormalTabs("close-cancel"), chrome.msg("closeConfirm", 4));
  await expectStrip(before, "やめると、何も閉じない");

  await closeNormalTabs("close-ok");
  await expectStrip("[仕事]休pin1 *[仕事]pin2 ─", "起動中のピンへ移る");

  await chrome.run((id) => globalThis.chrome.tabs.remove(id), (await listTabs(chrome))[1].id);
  await expectStrip("[仕事]休pin1 [仕事]休pin2 ─ *新しいタブ", "すべてのピンを休止する");
  await openTabs(["normal3"]);
  await closeNormalTabs("close-ok");
  await expectStrip("[仕事]休pin1 [仕事]休pin2 ─ *新しいタブ", "起動中のピンが無ければ、新しいタブを開く");
  assert.deepEqual(site.requests, ["/normal3"], "休止中のピンは通信しない");
});
