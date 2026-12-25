import assert from "node:assert/strict";
import { test } from "node:test";
import { canSuspend, pickIdlePins, SETTLE_MS } from "../../extension/lib/idle.js";
import { emptySession, recordActivation } from "../../extension/lib/session.js";

const MINUTE = 60_000;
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
