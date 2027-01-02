import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, openFixedGroup, startSite, until } from "./chrome.js";

const HOUR = 3_600_000;

// 休止でタブ ID が変わらない設定と、変わる設定の両方で確かめる。
for (const args of [[], ["--disable-field-trial-config"]]) {
  const label = args.length > 0 ? "（タブ ID が変わる設定）" : "";

  test(`見ていない通常タブだけを、オンにしたときと、その後の確認で閉じる${label}`, { timeout: 60000 }, async (t) => {
    const site = await startSite();
    const chrome = await launch({ args, urls: [`${site.origin}/normal`] });
    t.after(async () => {
      await chrome.close();
      site.close();
    });
    const names = async () =>
      (await listTabs(chrome)).map((tab) => `${tab.active ? "*" : ""}${tab.group ? `[${tab.group}]` : ""}${tab.title.replace("題名 /", "")}`).join(" ");
    const expectTabs = async (expected, what) => {
      await until(async () => (await names()) === expected, what, 8000).catch(() => {});
      assert.equal(await names(), expected, what);
    };
    const open = (name) =>
      chrome.run(async (url) => {
        const { tabs } = globalThis.chrome;
        const { id } = await tabs.create({ url, active: false });
        while ((await tabs.get(id)).status !== "complete") await new Promise((resolve) => setTimeout(resolve, 20));
        return id;
      }, `${site.origin}/${name}`);
    const activate = (id) => chrome.run((id) => globalThis.chrome.tabs.update(id, { active: true }).then(() => {}), id);
    /** 拡張の時計を進める。Chrome の lastAccessed は変わらないので、その分だけ前に使ったことになる。 */
    const moveClock = (ms) =>
      chrome.run((ms) => {
        const { now } = Date;
        Date.now = () => now() + ms;
      }, ms);
    /** 1 分ごとの確認をすぐに 1 回させ、終わるまで待つ。見えているタブの記録が新しくなれば、終わっている。 */
    const check = () =>
      chrome.run(async () => {
        const { alarms, storage, tabs } = globalThis.chrome;
        const [{ id }] = await tabs.query({ active: true });
        const since = Date.now();
        await alarms.create("idle", { periodInMinutes: 0.005 });
        while (!((await storage.session.get("session")).session.used[id] > since)) await new Promise((resolve) => setTimeout(resolve, 20));
        await alarms.create("idle", { periodInMinutes: 60 });
      });
    /** 設定ページを前面で開き、時計を ms 進めて、fn を実行する。 */
    const inOptions = (ms, fn, ...params) =>
      chrome.runInExtensionPage(
        "options.html",
        `async (ms, ...params) => {
          const { now } = Date;
          Date.now = () => now() + ms;
          const $ = (id) => document.getElementById(id);
          const wait = async (check) => {
            for (let i = 0; i < 100 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 50));
          };
          const { id } = await chrome.tabs.getCurrent();
          await chrome.tabs.update(id, { active: true });
          await wait(() => $("hours").value !== "");
          return (${fn})({ $, wait }, ...params);
        }`,
        ms,
        ...params,
      );

    await openFixedGroup(chrome, "仕事", [`${site.origin}/pin`]);
    const ids = {};
    for (const name of ["old", "guarded", "memo", "left", "right", "viewed"]) ids[name] = await open(name);
    await chrome.run(
      async ({ memo, left, right }) => {
        const { tabs, tabGroups, windows } = globalThis.chrome;
        await tabGroups.update(await tabs.group({ tabIds: [memo] }), { title: "調べもの" });
        // 別のウィンドウで 2 つ並べる。選ばれていない right も見えている。
        const { id: windowId } = await windows.create({ tabId: left });
        await tabs.move(right, { windowId, index: -1 });
        await tabs.createSplit([left, right]);
      },
      ids,
    );
    // 操作したので、そのまま閉じると離脱の確認が出る。
    await activate(ids.guarded);
    await chrome.runInPage(`${site.origin}/guarded`, () => {
      document.querySelector("input").focus();
      document.execCommand("insertText", false, "書きかけ");
    });
    await activate(ids.viewed);
    const before = "[仕事]pin normal old guarded [調べもの]memo *viewed *left right";
    await expectTabs(before, "はじめ");

    await moveClock(13 * HOUR);
    await check();
    await expectTabs(before, "はじめはオフなので、閉じない");
    site.requests.length = 0;

    // 設定ページを開くので、viewed からは今離れたことになる。
    const { msg } = chrome;
    const effects = [
      ["12", msg("closeOldCount", 4)],
      ["14", msg("closeOldNone")],
      ["0", msg("invalidHours")],
      ["12", msg("closeOldCount", 4)],
    ].map(([value, effect]) => [value, `${msg("closeOldOff")}\n${effect}`]);
    const shown = await inOptions(
      13 * HOUR,
      async ({ $, wait }, effects) => {
        const state = () => $("hours-state").textContent;
        const first = $("hours").value;
        const states = [];
        for (const [value, expected] of effects) {
          $("hours").value = value;
          $("hours").dispatchEvent(new Event("input"));
          await wait(() => state() === expected);
          states.push([value, state()]);
        }
        // 置き換えでもオンになるので、選ぶ前に件数を示す。
        const files = new DataTransfer();
        files.items.add(new File([JSON.stringify({ version: 1, settings: { closeAfterHours: 12 } })], "構成.json"));
        $("file").files = files.files;
        $("file").dispatchEvent(new Event("change"));
        await wait(() => !$("preview").hidden);
        const replacing = $("replace-detail").textContent.split("\n").at(-1);
        $("cancel").click();
        $("hours-apply").click();
        await wait(() => $("hours-status").textContent);
        return { first, states, replacing, status: $("hours-status").textContent, after: state() };
      },
      effects,
    );
    assert.deepEqual(shown, {
      first: "12",
      states: effects,
      replacing: msg("replaceCloseOld", 12, 4),
      status: msg("autoClosed", 4),
      after: msg("closeOldOn", 12),
    });
    await activate(ids.viewed);
    await expectTabs("[仕事]pin *viewed *left right", "オンにすると、すぐに閉じる");

    // 開いたばかりのタブも、拡張の時計では 13 時間前に開いたことになる。
    await open("later");
    await check();
    await expectTabs("[仕事]pin *viewed *left right", "その後も、1 分ごとの確認で閉じる");
    const readNotice = () =>
      chrome.runInPopup(async () => {
        while (!document.querySelector("#groups section")) await new Promise((resolve) => setTimeout(resolve, 20));
        await new Promise((resolve) => setTimeout(resolve, 200));
        return document.getElementById("message").textContent;
      });
    assert.equal(await readNotice(), msg("autoClosedOne", 1), "次に開いたポップアップで伝える");
    assert.equal(await readNotice(), "", "伝えるのは 1 度だけ");
    assert.deepEqual(site.requests, ["/later"], "閉じるときに、ページを読み込み直さない");
  });
}
