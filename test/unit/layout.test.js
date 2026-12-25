import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dividerIndex,
  firstNormalIndex,
  groupIndex,
  loadedTabs,
  misplacedGroup,
  misplacedPins,
  misplacedUngrouped,
  normalTabs,
  openedIndex,
  passDivider,
  pickNextTab,
  PINNED_AREA,
  pinIndex,
  UNGROUPED_AREA,
  withAreas,
} from "../../extension/lib/layout.js";
import { emptySession } from "../../extension/lib/session.js";

const tab = (id, groupId = -1, extra = {}) => ({ id, groupId, pinned: false, ...extra });
const config = {
  groups: [
    { id: "g1", pins: [{ id: "a" }, { id: "b" }, { id: "c" }] },
    { id: "g2", pins: [{ id: "d" }] },
  ],
};
const session = (tabs, groups) => ({
  ...emptySession(),
  groups,
  tabs: Object.fromEntries(Object.entries(tabs).map(([id, pinId]) => [id, { pinId, url: "" }])),
});

test("通常タブの先頭は、固定タブと固定グループの直後", () => {
  assert.equal(firstNormalIndex([tab(1), tab(2)], []), 0);
  assert.equal(firstNormalIndex([tab(1, -1, { pinned: true }), tab(2)], []), 1);
  assert.equal(firstNormalIndex([tab(1, 10), tab(2, 20), tab(3, 99)], [10, 20]), 2);
});

test("グループは、構成で前にある固定グループの直後に作り直す", () => {
  const s = session({ 1: "a" }, { g1: 10 });
  assert.equal(groupIndex(config, s, "g2", [tab(1, 10), tab(2)]), 1);
  assert.equal(groupIndex(config, session({ 4: "d" }, { g2: 20 }), "g1", [tab(4, 20), tab(2)]), 0);
});

test("ピンは、構成で前にあるピンの直後に作り直す", () => {
  const s = session({ 1: "a", 3: "c" }, { g1: 10 });
  assert.equal(pinIndex(config.groups[0], s, "b", [tab(9, -1, { pinned: true }), tab(1, 10), tab(3, 10)]), 2);
});

test("前のピンが無ければ、グループの先頭に作り直す", () => {
  const s = session({ 2: "b", 3: "c" }, { g1: 10 });
  assert.equal(pinIndex(config.groups[0], s, "a", [tab(9), tab(2, 10), tab(3, 10)]), 1);
});

test("前のピンが 2 つ続けて無くても、その前のピンの直後に作り直す", () => {
  assert.equal(pinIndex(config.groups[0], session({ 1: "a" }, { g1: 10 }), "c", [tab(1, 10), tab(9)]), 1);
});

test("グループ内の順番のずれを見つける", () => {
  const s = session({ 1: "a", 2: "b", 3: "c" }, { g1: 10 });
  const [group] = config.groups;
  assert.equal(misplacedPins(group, s, [tab(9), tab(1, 10), tab(2, 10), tab(3, 10)]), null);
  assert.equal(misplacedPins(group, s, [tab(1, 10), tab(3, 10)]), null);
  assert.deepEqual(misplacedPins(group, s, [tab(9), tab(2, 10), tab(3, 10), tab(1, 10)]), { tabIds: [1, 2, 3], index: 1 });
});

test("先頭から順に並んでいない固定グループを見つける", () => {
  const s = session({}, { g1: 10, g2: 20 });
  const pinned = tab(9, -1, { pinned: true });
  assert.equal(misplacedGroup(config, s, [pinned, tab(1, 10), tab(2, 20), tab(3)]), null);
  assert.deepEqual(misplacedGroup(config, s, [pinned, tab(3), tab(1, 10), tab(2, 20)]), { groupId: 10, index: 1 });
  assert.deepEqual(misplacedGroup(config, s, [tab(1, 10), tab(3), tab(2, 20)]), { groupId: 20, index: 1 });
  assert.equal(misplacedGroup(config, s, [tab(2, 20), tab(3)]), null);
});

test("同じピンから続けて開いたタブは、開いた順に並べる", () => {
  const s = { ...session({}, { g1: 10 }), opened: { 5: 1, 6: 1, 7: 2 } };
  const tabs = [tab(1, 10), tab(5), tab(6), tab(7), tab(8)];
  assert.equal(openedIndex(tabs, s, 1), 3);
  assert.equal(openedIndex(tabs, s, 2), 1);
  assert.equal(openedIndex(tabs, s, null), 1);
  assert.equal(openedIndex(tabs, { ...s, opened: { 5: null } }, null), 2);
});

test("移動先は、直前に使っていたタブ。休止中のピンは選ばない", () => {
  const tabs = [tab(1, 10, { suspended: true }), tab(2, 10), tab(3)];
  const recent = [1, 2, 3].map((tabId) => ({ tabId, windowId: 1 }));
  assert.equal(pickNextTab(tabs, recent, (t) => t.suspended).id, 2);
});

test("移動先の記録が無いタブは、最終使用時刻の新しい順", () => {
  const normal = (id, lastAccessed, active = false) => tab(id, -1, { lastAccessed, active });
  const tabs = [normal(1, 5), normal(2, 9)];
  assert.equal(pickNextTab(tabs, [], () => false).id, 2);
  assert.equal(pickNextTab(tabs, [{ tabId: 1 }], () => false).id, 1);
  assert.equal(pickNextTab([...tabs, normal(3, 99, true)], [], () => false).id, 2);
});

test("移動先の候補が無ければ null", () => {
  assert.equal(pickNextTab([tab(1, 10)], [{ tabId: 1 }], () => true), null);
});

// 区切り: 固定グループ g1 に a、グループなしに u と v がある。区切りはタブ 90
const ungrouped = {
  groups: [
    { id: "pinned", pins: [] },
    { id: "g1", pins: [{ id: "a" }] },
    { id: "ungrouped", pins: [{ id: "u" }, { id: "v" }] },
  ],
};
const withDivider = {
  ...session({ 1: "a", 5: "u", 6: "v" }, { pinned: PINNED_AREA, g1: 10, ungrouped: UNGROUPED_AREA }),
  windowId: 1,
  dividerId: 90,
};
const at = (id, extra = {}) => tab(id, -1, { windowId: 1, ...extra });

test("区切りより上の、グループなしのタブだけを、ピンの並びとみなす", () => {
  const areas = (tabs) => withAreas(tabs, withDivider).map((t) => t.groupId);
  const [pinned, grouped] = [at(8, { pinned: true }), at(1, { groupId: 10 })];
  assert.deepEqual(areas([pinned, grouped, at(5), at(90), at(7)]), [PINNED_AREA, 10, UNGROUPED_AREA, -1, -1]);
  assert.deepEqual(areas([at(5), at(7)]), [-1, -1], "区切りが無い");
  assert.deepEqual(areas([at(5), at(90, { groupId: 10 }), at(7)]), [-1, 10, -1], "区切りがグループに入っている");
  assert.deepEqual(areas([at(5), at(90, { windowId: 2 })]), [-1, -1], "区切りが別のウィンドウにある");
  assert.deepEqual(areas([at(3, { windowId: 2 }), at(5), at(90)]), [-1, UNGROUPED_AREA, -1], "別のウィンドウのタブ");
});

test("通常タブの先頭は、区切りの直後", () => {
  assert.equal(firstNormalIndex([at(1, { groupId: 10 }), at(5), at(90), at(7)], [10], 90), 3);
});

test("グループなしのピンと区切りの、順番のずれを見つける", () => {
  const g = at(1, { groupId: 10 });
  assert.equal(misplacedUngrouped(ungrouped, withDivider, [g, at(5), at(6), at(90), at(7)]), null);
  assert.equal(misplacedUngrouped(ungrouped, withDivider, [g, at(6), at(90)]), null, "閉じられて作り直しを待つピンは数えない");
  const expected = { tabIds: [5, 6, 90], index: 1 };
  assert.deepEqual(misplacedUngrouped(ungrouped, withDivider, [g, at(7), at(5), at(6), at(90)]), expected);
  assert.deepEqual(misplacedUngrouped(ungrouped, withDivider, [g, at(6), at(5), at(90)]), expected);
});

test("区切りは、今あるピンのどれよりも後ろに作り直す", () => {
  assert.equal(dividerIndex(ungrouped, withDivider, [at(1, { groupId: 10 }), at(5), at(6), at(7)]), 3);
  assert.equal(dividerIndex(ungrouped, withDivider, [at(5), at(1, { groupId: 10 }), at(7)]), 2);
  assert.equal(dividerIndex(ungrouped, withDivider, [at(7)]), 0);
});

test("区切りが選ばれたら直前のタブへ戻し、隣から来たときは通り抜ける", () => {
  const tabs = [at(1), at(5), at(90), at(7), at(8)];
  assert.equal(passDivider(tabs, 90, 8), 8);
  assert.equal(passDivider(tabs, 90, 1), 1);
  assert.equal(passDivider(tabs, 90, 5), 7);
  assert.equal(passDivider(tabs, 90, 7), 5);
  assert.equal(passDivider(tabs, 90, 99), null, "直前のタブが無い");
  assert.equal(passDivider(tabs, 90, undefined), null);
});

test("区切りが末尾にあれば、先頭と末尾をつないで通り抜ける", () => {
  assert.equal(passDivider([at(1), at(5), at(90)], 90, 5), 1);
  assert.equal(passDivider([at(1), at(5), at(90)], 90, 1), 5);
  assert.equal(passDivider([at(5), at(90)], 90, 5), 5);
});

test("まとめて閉じる通常タブに、ピン、固定タブ、区切りを含めない", () => {
  const at = (windowId, ...tabs) => tabs.map((t) => ({ ...t, windowId }));
  const current = { ...session({ 1: "p", 2: "a", 3: "u" }, { pinned: PINNED_AREA, g1: 10, ungrouped: UNGROUPED_AREA }), windowId: 1, dividerId: 5 };
  const pinned = { pinned: true };
  const ids = (tabs) => normalTabs(tabs, current).map((t) => t.id);
  // 4 は、区切りより上に開かれたばかりで、まだ外へ出していないタブ。
  assert.deepEqual(ids(at(1, tab(1, -1, pinned), tab(2, 10), tab(3), tab(4), tab(5), tab(6), tab(7, 20))), [6, 7]);
  assert.deepEqual(ids(at(2, tab(8, -1, pinned), tab(9))), [9], "別のウィンドウの固定タブも残す");
  assert.deepEqual(ids(at(1, tab(1, -1, pinned), tab(5))), []);
});

test("切り替え一覧は、今のタブを先頭に、起動中のタブを最近使った順に並べる", () => {
  const tabs = [
    { id: 1, active: false, lastAccessed: 10 },
    { id: 2, active: true },
    { id: 3, active: false, discarded: true },
    { id: 4, active: false },
    { id: 5, active: false, lastAccessed: 20 },
  ];
  const ids = (recent) => loadedTabs(tabs, recent.map((tabId) => ({ tabId })), (tab) => tab.discarded).map((tab) => tab.id);
  assert.deepEqual(ids([4, 3, 2]), [2, 4, 5, 1], "記録に無いタブは、最後に使った時刻の新しい順で後ろに並べる");
  assert.deepEqual(ids([1, 4]), [2, 1, 4, 5]);
});
