import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, openFixedGroup, startSite, until } from "./chrome.js";

test("ピンから開いたタブは、固定グループの外へ開いた順に出る", { timeout: 30000 }, async (t) => {
  const site = await startSite();
  const chrome = await launch({ urls: [`${site.origin}/normal`] });
  t.after(async () => {
    await chrome.close();
    site.close();
  });

  await openFixedGroup(chrome, "仕事", [`${site.origin}/pin1`, `${site.origin}/pin2`]);
  const { id } = (await listTabs(chrome)).find((tab) => tab.url.endsWith("/pin1"));
  for (const name of ["child1", "child2"]) {
    // 開いた子が前面に出るので、毎回ピンに戻ってからリンクを押す。
    await chrome.run((id) => globalThis.chrome.tabs.update(id, { active: true }), id);
    await chrome.runInPage(`${site.origin}/pin1`, (name) => document.querySelector(`a[href="/${name}"]`).click(), name);
    await until(async () => (await listTabs(chrome)).some((tab) => tab.url.endsWith(name)), `${name} の表示`);
  }

  const paths = async () => (await listTabs(chrome)).map((tab) => [tab.group, tab.url.replace(site.origin, "")]);
  const expected = [["仕事", "/pin1"], ["仕事", "/pin2"], [null, "/child1"], [null, "/child2"], [null, "/normal"]];
  await until(async () => JSON.stringify(await paths()) === JSON.stringify(expected), "外への移動").catch(() => {});
  assert.deepEqual(await paths(), expected);
});
