import assert from "node:assert/strict";
import { test } from "node:test";
import {
  emptySession,
  forgetTab,
  recordActivation,
  replaceTabId,
  skipNextActivation,
  tabIdOfPin,
} from "../../extension/lib/session.js";

const ids = (session) => session.recent.map((r) => r.tabId);

test("選んだ順に記録し、同じタブは 1 件にまとめる", () => {
  const s = emptySession();
  for (const id of [1, 2, 1]) recordActivation(s, id, 100);
  assert.deepEqual(ids(s), [1, 2]);
});

test("別のタブが選ばれたら、それまで見ていたタブに離れた時刻を残す", () => {
  const s = emptySession();
  recordActivation(s, 1, 100, 0);
  recordActivation(s, 2, 200, 5);
  assert.deepEqual(s.used, {}, "別のウィンドウのタブは、見えたまま");
  recordActivation(s, 3, 100, 9);
  assert.deepEqual(s.used, { 1: 9 });
  replaceTabId(s, 4, 1);
  assert.deepEqual(s.used, { 4: 9 }, "休止で ID が変わっても引き継ぐ");
});

test("Chrome が自動で選んだだけのタブは、1 回だけ数えない", () => {
  const s = emptySession();
  recordActivation(s, 1, 100, 0);
  skipNextActivation(s, 2, 0);
  recordActivation(s, 2, 100, 1);
  assert.deepEqual(ids(s), [1]);
  recordActivation(s, 2, 100, 2);
  assert.deepEqual(ids(s), [2, 1]);
});

test("数えない指定は、時間が経つか別のタブが選ばれたら無効になる", () => {
  const s = emptySession();
  skipNextActivation(s, 2, 0);
  recordActivation(s, 2, 100, 5000);
  assert.deepEqual(ids(s), [2]);
  skipNextActivation(s, 3, 0);
  recordActivation(s, 4, 100, 1);
  recordActivation(s, 3, 100, 2);
  assert.deepEqual(ids(s), [3, 4, 2]);
});

test("閉じたタブが選ばれていたかは、ウィンドウごとに判定する", () => {
  const s = emptySession();
  s.tabs[1] = { pinId: "a", url: "https://a.test/" };
  recordActivation(s, 1, 100);
  recordActivation(s, 2, 200);
  assert.deepEqual(forgetTab(s, 1, 100), { wasActive: true, pin: { pinId: "a", url: "https://a.test/" } });
  assert.deepEqual(forgetTab(s, 9, 200), { wasActive: false, pin: null });
  assert.equal(tabIdOfPin(s, "a"), null);
});

test("休止で変わったタブ ID を付け替える", () => {
  const s = emptySession();
  s.tabs[1] = { pinId: "a", url: "" };
  recordActivation(s, 1, 100);
  replaceTabId(s, 7, 1);
  assert.equal(tabIdOfPin(s, "a"), 7);
  assert.deepEqual(ids(s), [7]);
});
