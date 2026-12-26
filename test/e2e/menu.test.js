import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, openFixedGroup, startSite, until } from "./chrome.js";

// Chrome のメニューは画面なしでは押せない。項目を選んだときと同じ操作を、ポップアップから頼む。
test("右クリックメニューの操作で、ピンと固定グループを作り、登録を外す", { timeout: 40000 }, async (t) => {
  const site = await startSite();
  const chrome = await launch({ urls: [`${site.origin}/n1`] });
  t.after(async () => {
    await chrome.close();
    site.close();
  });
  const strip = async () =>
    (await listTabs(chrome, { withDivider: true }))
      .map((tab) => (tab.group ? `[${tab.group}]` : "") + (tab.placeholder ? "代" : "") + (tab.divider ? "─" : tab.title.replace("題名 /", "")))
      .join(" ");
  const expectStrip = async (expected, what) => {
    await until(async () => (await strip()) === expected, what, 8000).catch(() => {});
    assert.equal(await strip(), expected, what);
  };
  const send = (type, params) =>
    chrome.runInPopup((message) => globalThis.chrome.runtime.sendMessage(message), { type, ...params });
  const idOf = async (name) => (await listTabs(chrome)).find((tab) => tab.title === `題名 /${name}`).id;
  const open = (names, group) =>
    chrome.run(
      async (urls, title) => {
        const { tabs, tabGroups } = globalThis.chrome;
        const tabIds = [];
        for (const url of urls) tabIds.push((await tabs.create({ url, active: false })).id);
        for (const id of tabIds) while ((await tabs.get(id)).status !== "complete") await new Promise((resolve) => setTimeout(resolve, 20));
        if (title) await tabGroups.update(await tabs.group({ tabIds }), { title });
      },
      names.map((name) => `${site.origin}/${name}`),
      group,
    );
  const pinNames = async () =>
    (await chrome.run(async () => (await globalThis.chrome.storage.local.get("config")).config.groups))
      .filter((group) => group.pins.length > 0)
      .map((group) => `${group.id === "ungrouped" ? "グループなし" : group.title}: ${group.pins.map((pin) => pin.title.replace("題名 /", "")).join(" ")}`);

  await openFixedGroup(chrome, "仕事", [`${site.origin}/g1`, `${site.origin}/g2`]);
  await open(["n2"]);
  await open(["m1", "m2"], "調べもの");
  await expectStrip("[仕事]g1 [仕事]g2 ─ n1 n2 [調べもの]m1 [調べもの]m2", "はじめ");

  const [n1, n2, m1] = [await idOf("n1"), await idOf("n2"), await idOf("m1")];
  assert.deepEqual(await send("togglePins", { tabId: n1, tabIds: [n1, n2] }), {});
  await expectStrip("[仕事]g1 [仕事]g2 n1 n2 ─ [調べもの]m1 [調べもの]m2", "選んだタブをまとめてピンにする");
  await send("togglePins", { tabId: n1, tabIds: [n1, n2] });
  await expectStrip("[仕事]g1 [仕事]g2 ─ n1 n2 [調べもの]m1 [調べもの]m2", "まとめて登録を外す");
  await send("undo", { windowId: 0 });
  await expectStrip("[仕事]g1 [仕事]g2 代n1 代n2 ─ n1 n2 [調べもの]m1 [調べもの]m2", "まとめて外したピンを、すべて元に戻す");
  assert.deepEqual(await pinNames(), ["仕事: g1 g2", "グループなし: n1 n2"]);

  assert.equal((await send("toggleGroup", { tabId: n1 })).error, chrome.msg("tabNotInGroup"));
  await send("toggleGroup", { tabId: m1 });
  await expectStrip("[仕事]g1 [仕事]g2 [調べもの]m1 [調べもの]m2 代n1 代n2 ─ n1 n2", "グループごと固定グループにする");
  await send("toggleGroup", { tabId: m1 });
  await expectStrip("[仕事]g1 [仕事]g2 代n1 代n2 ─ [調べもの]m1 [調べもの]m2 n1 n2", "固定グループの登録を外す");

  // ピンと通常タブを一緒に入れる。ピンに付けた名前は残す。
  const g2 = await idOf("g2");
  const pinId = await chrome.run(async (id) => (await globalThis.chrome.storage.session.get("session")).session.tabs[id].pinId, g2);
  await send("editPin", { pinId, title: "資料", url: `${site.origin}/g2` });
  await chrome.run((newGroup) => globalThis.chrome.storage.session.set({ popupRequest: { newGroup } }), [g2, n1]);
  const label = await chrome.runInPopup(async () => {
    const form = /** @type {HTMLFormElement} */ (document.getElementById("new-group"));
    while (form.hidden) await new Promise((resolve) => setTimeout(resolve, 20));
    const text = form.querySelector("span").textContent;
    form.querySelector("input").value = "開発";
    form.requestSubmit();
    while (!form.hidden) await new Promise((resolve) => setTimeout(resolve, 20));
    return text;
  });
  assert.equal(label, chrome.msg("newGroupNameCount", 2));
  await expectStrip("[仕事]g1 [開発]g2 [開発]n1 代n1 代n2 ─ [調べもの]m1 [調べもの]m2 n2", "新しい固定グループを作る");
  assert.deepEqual(await pinNames(), ["仕事: g1", "開発: 資料 n1", "グループなし: n1 n2"]);
});

test("Chrome の更新の後に起動しても、右クリックメニューを 1 度ずつ作り直す", { timeout: 30000 }, async (t) => {
  const chrome = await launch();
  t.after(() => chrome.close());
  // Chrome の更新の後は、2 つのイベントが続けて届く。どちらが先でも、重ならないようにする。
  for (const events of [
    ["onStartup", "onInstalled"],
    ["onInstalled", "onStartup"],
  ]) {
    const { failed, created } = await chrome.run(async (events) => {
      const { contextMenus, runtime } = globalThis.chrome;
      const failed = [];
      const created = [];
      const { create, update } = contextMenus;
      contextMenus.create = (item) =>
        create.call(contextMenus, item, () => (runtime.lastError ? failed.push(runtime.lastError.message) : created.push(item.id)));
      contextMenus.update = (...args) => update.apply(contextMenus, args).catch((error) => failed.push(error.message));
      for (const name of events) runtime[name].dispatch({ reason: "chrome_update" });
      await new Promise((resolve) => setTimeout(resolve, 500));
      Object.assign(contextMenus, { create, update });
      return { failed, created };
    }, events);
    assert.deepEqual(failed, [], events.join(" → "));
    assert.ok(created.includes("root") && created.includes("edit-pin"), "メニューが残る");
  }
});
