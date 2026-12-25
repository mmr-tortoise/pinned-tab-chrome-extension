import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, openFixedGroup, sleep, startSite, until } from "./chrome.js";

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

test("処理が混んでいても、ピンから開いたタブはピンにならない", { timeout: 30000 }, async (t) => {
  const site = await startSite();
  const chrome = await launch({ urls: [`${site.origin}/normal1`] });
  t.after(async () => {
    await chrome.close();
    site.close();
  });
  const strip = async () => (await listTabs(chrome)).map((tab) => (tab.group ? `[${tab.group}]` : "") + tab.title.replace("題名 /", "")).join(" ");
  const find = async (name) => (await listTabs(chrome)).find((tab) => tab.title === `題名 /${name}`).id;

  await chrome.run((url) => globalThis.chrome.tabs.create({ url, active: false }).then(() => {}), `${site.origin}/normal2`);
  await openFixedGroup(chrome, "仕事", [`${site.origin}/pin1`]);
  await until(async () => (await strip()) === "[仕事]pin1 normal1 normal2", "はじめの並び");
  await chrome.run((id) => globalThis.chrome.tabs.update(id, { active: true }).then(() => {}), await find("pin1"));

  // 状態の読み込みを遅らせて混雑を再現する。並びの変化の取り込みが待っている間に、リンクを開く。
  await chrome.run(() => {
    const { session } = globalThis.chrome.storage;
    const get = session.get.bind(session);
    session.get = async (key) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      return get(key);
    };
  });
  await chrome.run((id) => globalThis.chrome.tabs.move(id, { index: -1 }).then(() => {}), await find("normal1"));
  await sleep(260);
  await chrome.runInPage(`${site.origin}/pin1`, () => document.querySelector('a[href="/child1"]').click());

  const expected = "[仕事]pin1 child1 normal2 normal1";
  await until(async () => (await strip()) === expected, "外への移動", 6000).catch(() => {});
  assert.equal(await strip(), expected);
  const { config } = await chrome.run(() => globalThis.chrome.storage.local.get("config"));
  assert.deepEqual(config.groups.flatMap((group) => group.pins).map((pin) => pin.title), ["題名 /pin1"]);
});
