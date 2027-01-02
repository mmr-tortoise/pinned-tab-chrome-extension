import assert from "node:assert/strict";
import { test } from "node:test";
import { canSuspend, pickIdlePins, pickOldTabs, recordUse, SETTLE_MS } from "../../extension/lib/idle.js";
import { emptySession, recordActivation } from "../../extension/lib/session.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const pin = (id, keepAwake = false) => ({ id, title: id, url: `https://${id}.test/`, keepAwake });
const setUp = (suspendAfterMinutes = 30) => ({
  config: { version: 1, settings: { suspendAfterMinutes }, groups: [{ id: "g", pins: [pin("a"), pin("b", true)] }] },
  session: { ...emptySession(), tabs: { 1: { pinId: "a", url: "" }, 2: { pinId: "b", url: "" } } },
});
const tab = (id, rest = {}) => ({ id, active: false, audible: false, discarded: false, status: "complete", ...rest });
const ids = (tabs) => tabs.map((t) => t.id);

test("設定した時間を過ぎたピンだけを休止する", () => {
  const { config, session } = setUp();
  assert.deepEqual(ids(pickIdlePins(config, session, [tab(1), tab(9)], 0)), []);
  assert.deepEqual(ids(pickIdlePins(config, session, [tab(1), tab(9)], 29 * MINUTE)), []);
  assert.deepEqual(ids(pickIdlePins(config, session, [tab(1), tab(9)], 30 * MINUTE)), [1]);
});

test("選択が外れた時刻から数える", () => {
  const { config, session } = setUp();
  recordActivation(session, 1, 1, 0);
  recordActivation(session, 9, 1, 10 * MINUTE);
  assert.deepEqual(ids(pickIdlePins(config, session, [tab(1)], 39 * MINUTE)), []);
  assert.deepEqual(ids(pickIdlePins(config, session, [tab(1)], 40 * MINUTE)), [1]);
});

test("すぐ休止する指定でも、読み込みが終わって落ち着くまでは待つ", () => {
  const { config, session } = setUp(0);
  Object.assign(session.tabs[1], { suspendSoon: true, idleSince: 0 });
  assert.deepEqual(ids(pickIdlePins(config, session, [tab(1)], SETTLE_MS - 1)), []);
  assert.deepEqual(ids(pickIdlePins(config, session, [tab(1, { status: "loading" })], SETTLE_MS)), []);
  assert.deepEqual(ids(pickIdlePins(config, session, [tab(1, { pendingUrl: "https://a.test/" })], SETTLE_MS)), []);
  assert.deepEqual(ids(pickIdlePins(config, session, [tab(1)], SETTLE_MS)), [1]);
});

test("すぐ休止する指定は、待つ間に選ばれたら取り消す", () => {
  const { config, session } = setUp(0);
  Object.assign(session.tabs[1], { suspendSoon: true, idleSince: 0 });
  recordActivation(session, 1, 1, 1000);
  recordActivation(session, 9, 1, 2000);
  assert.deepEqual(ids(pickIdlePins(config, session, [tab(1)], 60_000)), []);
});

test("途中で選ばれたり、音声が鳴ったりしたら数え直す", () => {
  const { config, session } = setUp();
  pickIdlePins(config, session, [tab(1)], 0);
  recordActivation(session, 1, 1, 10 * MINUTE);
  recordActivation(session, 9, 1, 10 * MINUTE);
  assert.deepEqual(ids(pickIdlePins(config, session, [tab(1)], 30 * MINUTE)), []);
  pickIdlePins(config, session, [tab(1, { audible: true })], 59 * MINUTE);
  assert.deepEqual(ids(pickIdlePins(config, session, [tab(1)], 60 * MINUTE)), []);
  assert.deepEqual(ids(pickIdlePins(config, session, [tab(1)], 90 * MINUTE)), [1]);
});

test("0 分なら自動では休止しない", () => {
  const { config, session } = setUp(0);
  pickIdlePins(config, session, [tab(1)], 0);
  assert.deepEqual(ids(pickIdlePins(config, session, [tab(1)], 999 * MINUTE)), []);
});

test("表示中、音声の再生中、休止中、「自動で休止しない」、通常タブは対象外", () => {
  const { config, session } = setUp();
  assert.equal(canSuspend(config, session, tab(1)), true);
  for (const rest of [{ active: true }, { audible: true }, { discarded: true }]) {
    assert.equal(canSuspend(config, session, tab(1, rest)), false, JSON.stringify(rest));
  }
  assert.equal(canSuspend(config, session, tab(2)), false);
  assert.equal(canSuspend(config, session, tab(9)), false);
});

// 見ていない通常タブ: 12 時間で閉じる。lastAccessed は、選ばれた時刻
const normal = (id, lastAccessed, rest = {}) => tab(id, { lastAccessed, pinned: false, groupId: -1, windowId: 1, splitViewId: -1, ...rest });
const old = (session, tabs, now) => ids(pickOldTabs(session, tabs, 12, now));

test("設定した時間のあいだ見ていない通常タブを、古い順に選ぶ", () => {
  const session = emptySession();
  const tabs = [normal(1, 3 * HOUR), normal(2, 1 * HOUR), normal(3, 2 * HOUR), normal(4, 5 * HOUR)];
  assert.deepEqual(old(session, tabs, 12 * HOUR), []);
  assert.deepEqual(old(session, tabs, 15 * HOUR), [2, 3, 1]);
  assert.deepEqual(old(session, [normal(5, undefined)], 99 * HOUR), [], "時刻が分からないタブは閉じない");
});

test("長く見ていたタブは、選ばれた時刻ではなく、離れた時刻から数える", () => {
  const session = emptySession();
  recordActivation(session, 1, 1, 0);
  recordActivation(session, 2, 1, 20 * HOUR);
  const tabs = [normal(1, 0), normal(2, 20 * HOUR, { active: true })];
  assert.deepEqual(old(session, tabs, 20 * HOUR), []);
  assert.deepEqual(old(session, tabs, 32 * HOUR), [1]);
});

test("見えているタブと音が鳴っているタブは選ばず、終わってから数える", () => {
  const session = emptySession();
  const playing = [normal(1, 0, { active: true }), normal(2, 0, { audible: true }), normal(3, 0)];
  recordUse(session, playing, 20 * HOUR);
  assert.deepEqual(old(session, playing, 20 * HOUR), [3]);
  const stopped = [normal(1, 0), normal(2, 0), normal(9, 20 * HOUR, { active: true })];
  recordUse(session, stopped, 21 * HOUR);
  assert.deepEqual(session.used, { 1: 20 * HOUR, 2: 20 * HOUR, 9: 21 * HOUR }, "閉じられたタブの記録は消す");
  assert.deepEqual(old(session, stopped, 31 * HOUR), []);
  assert.deepEqual(old(session, stopped, 32 * HOUR), [1, 2]);
});

test("分割表示では、選ばれていないほうのタブも見えている", () => {
  const split = { splitViewId: 7 };
  const tabs = [normal(1, 0, { ...split, active: true }), normal(2, 0, split), normal(3, 0)];
  assert.deepEqual(old(emptySession(), tabs, 20 * HOUR), [3]);
  assert.deepEqual(old(emptySession(), [normal(1, 0, split), normal(2, 0, split)], 20 * HOUR), [1, 2], "どちらも見えていない");
});

test("ピン、固定タブ、区切り、固定グループの中のタブは選ばない", () => {
  const session = { ...emptySession(), windowId: 1, dividerId: 4, tabs: { 1: { pinId: "a", url: "" } }, groups: { g: 10 } };
  const tabs = [normal(8, 0, { pinned: true }), normal(1, 0, { groupId: 10 }), normal(2, 0, { groupId: 10 }), normal(4, 0), normal(5, 0), normal(6, 0, { groupId: 20 })];
  const other = [normal(7, 0, { pinned: true, windowId: 2 }), normal(9, 0, { windowId: 2 })];
  assert.deepEqual(old(session, [...tabs, ...other], 20 * HOUR), [5, 6, 9]);
});
