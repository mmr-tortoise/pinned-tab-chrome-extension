import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, openFixedGroup, sleep, startSite, until } from "./chrome.js";

// タブを休止したとき、タブ ID が変わる Chrome と変わらない Chrome の両方で確かめる。
for (const [name, args] of [
  ["Chrome for Testing の既定の機能設定", []],
  ["機能設定なし", ["--disable-field-trial-config"]],
]) {
  test(name, { timeout: 60000 }, async (t) => {
    const site = await startSite();
    const chrome = await launch({ args, urls: [`${site.origin}/normal`] });
    t.after(async () => {
      await chrome.close();
      site.close();
    });

    const home = (n) => `${site.origin}/pin${n}`;
    const activate = async (find) => {
      const { id } = (await listTabs(chrome)).find(find);
      await chrome.run((id) => globalThis.chrome.tabs.update(id, { active: true }), id);
      return id;
    };
    const close = (id) => chrome.run((id) => globalThis.chrome.tabs.remove(id), id);
    const pins = async () => (await listTabs(chrome)).filter((tab) => tab.group === "仕事");
    const allSuspended = (count) =>
      until(async () => {
        const tabs = await pins();
        return tabs.length === count && tabs.every((tab) => tab.placeholder && tab.discarded) && tabs;
      }, "すべてのピンの休止");
    const active = async () => (await listTabs(chrome)).find((tab) => tab.active);

    await openFixedGroup(chrome, "仕事", [home(1), home(2), home(3)]);

    await t.test("閉じると、同じ位置に休止中のピンが残り、直前のタブへ移る", async () => {
      await activate((tab) => tab.url.endsWith("/normal"));
      const id = await activate((tab) => tab.url === home(2));
      await sleep(200);
      site.requests.length = 0;
      await close(id);
      await until(async () => (await pins())[1]?.discarded, "ピンの休止");

      const tabs = await pins();
      assert.deepEqual(tabs.map((tab) => tab.title), ["題名 /pin1", "題名 /pin2", "題名 /pin3"]);
      assert.equal(tabs[1].placeholder, true);
      assert.equal((await active()).url, `${site.origin}/normal`);
      assert.deepEqual(site.requests, []);
    });

    await t.test("並びの変更を取り込んでいる最中に閉じても、直前のタブへ移る", async () => {
      // 取り込みは、並びが変わってから 200 ミリ秒後に始まる。始まる前から終わった後までに当たるよう、間隔を変えて繰り返す。
      const wrong = [];
      for (let delay = 196; delay <= 220; delay += 4) {
        await activate((tab) => tab.url.endsWith("/normal"));
        await activate((tab) => tab.title === "題名 /pin2");
        await until(async () => (await active()).url === home(2), "ピンの表示");
        await sleep(300);
        await chrome.run(
          async (id, delay) => {
            const { groupId } = await globalThis.chrome.tabs.get(id);
            const { color } = await globalThis.chrome.tabGroups.get(groupId);
            await globalThis.chrome.tabGroups.update(groupId, { color: color === "blue" ? "red" : "blue" });
            await new Promise((resolve) => setTimeout(resolve, delay));
            await globalThis.chrome.tabs.remove(id);
          },
          (await active()).id,
          delay,
        );
        await until(async () => (await pins())[1]?.discarded, "ピンの休止");
        await sleep(100);
        if ((await active()).url !== `${site.origin}/normal`) wrong.push(delay);
      }
      assert.deepEqual(wrong, [], "直前のタブへ移らなかった間隔（ミリ秒）");
      assert.deepEqual((await pins()).map((tab) => tab.title), ["題名 /pin1", "題名 /pin2", "題名 /pin3"]);
    });

    await t.test("すべて閉じても、同じ順番で休止中のピンが残る", async () => {
      site.requests.length = 0;
      await chrome.run((ids) => globalThis.chrome.tabs.remove(ids), (await pins()).map((tab) => tab.id));
      const tabs = await allSuspended(3);
      assert.deepEqual(tabs.map((tab) => tab.title), ["題名 /pin1", "題名 /pin2", "題名 /pin3"]);
      assert.deepEqual((await listTabs(chrome)).slice(0, 3).map((tab) => tab.group), ["仕事", "仕事", "仕事"]);
      assert.deepEqual(site.requests, []);
    });

    await t.test("続けて 1 つずつ閉じても、グループからはみ出さない", async () => {
      // 作り直しの途中でグループの最後の 1 枚が閉じられる場合を含めるため、間隔を変えて繰り返す。
      for (let delay = 0; delay <= 20; delay++) {
        await chrome.run(
          async (ids, delay) => {
            for (const id of ids) {
              await globalThis.chrome.tabs.remove(id);
              await new Promise((resolve) => setTimeout(resolve, delay));
            }
          },
          (await pins()).map((tab) => tab.id),
          delay,
        );
        const tabs = await allSuspended(3);
        assert.deepEqual(tabs.map((tab) => tab.title), ["題名 /pin1", "題名 /pin2", "題名 /pin3"]);
        assert.equal((await listTabs(chrome)).length, 4);
      }
    });

    await t.test("選ぶと元のページが開き、閉じても隣の休止中のピンは起きない", async () => {
      site.requests.length = 0;
      await activate((tab) => tab.title === "題名 /pin2");
      await until(async () => (await pins())[1].url === home(2), "元のページの表示");
      assert.deepEqual(site.requests, ["/pin2"]);

      await close((await pins())[1].id);
      await allSuspended(3);
      await sleep(500);
      await allSuspended(3);
      assert.deepEqual(site.requests, ["/pin2"]);
      assert.equal((await active()).url, `${site.origin}/normal`);
    });

    await t.test("最後の通常タブを閉じると、ピンを起こさずに新しいタブを開く", async () => {
      site.requests.length = 0;
      await close((await active()).id);
      await until(async () => (await active())?.group === null, "新しいタブ");
      await sleep(500);
      await allSuspended(3);
      assert.deepEqual(site.requests, []);
    });
  });
}
