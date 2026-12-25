import assert from "node:assert/strict";
import { test } from "node:test";
import { PINNED_AREA, UNGROUPED_AREA, withAreas } from "../../extension/lib/layout.js";
import {
  findHomeWindow,
  matchTabs,
  readStrip,
  restoreRemoved,
  withRestoredAreas,
} from "../../extension/lib/reconcile.js";
import { emptySession } from "../../extension/lib/session.js";

const pin = (id) => ({ id, title: id, url: `https://${id}.test/`, keepAwake: false });
const group = (id, ...pins) => ({ id, title: id, color: "blue", collapsed: false, pins: pins.map(pin) });
const config = { version: 1, settings: {}, groups: [group("g1", "a", "b", "c"), group("g2", "d")] };
const chromeGroups = [
  { id: 10, title: "g1", color: "blue", collapsed: false },
  { id: 20, title: "g2", color: "blue", collapsed: false },
];
const session = {
  ...emptySession(),
  groups: { g1: 10, g2: 20 },
  tabs: Object.fromEntries([[1, "a"], [2, "b"], [3, "c"], [4, "d"]].map(([id, pinId]) => [id, { pinId, url: "" }])),
};
const tab = (id, groupId = -1, url = "https://x.test/") => ({ id, groupId, url, title: `t${id}` });
const read = (tabs, groups = chromeGroups) => readStrip(config, session, tabs, groups, (t) => ({ ...pin("new"), url: t.url }));
const shape = (result) => Object.fromEntries(result.config.groups.map((g) => [g.id, g.pins.map((p) => p.id).join("")]));

test("何も変わっていなければ、構成もそのまま", () => {
  const result = read([tab(1, 10), tab(2, 10), tab(3, 10), tab(4, 20), tab(9)]);
  assert.deepEqual(result.config, config);
  assert.deepEqual(result.tabs, session.tabs);
  assert.deepEqual([result.removed, result.excluded], [[], []]);
});

test("ピンとグループの並べ替えを取り込む", () => {
  const result = read([tab(4, 20), tab(3, 10), tab(1, 10), tab(2, 10)]);
  assert.deepEqual(result.config.groups.map((g) => g.id), ["g2", "g1"]);
  assert.deepEqual(shape(result), { g2: "d", g1: "cab" });
});

test("グループを別のウィンドウへ移しても、グループの順番は変えない", () => {
  const at = (windowId, t) => ({ ...t, windowId });
  const result = read([at(1, tab(4, 20)), at(1, tab(9)), at(2, tab(1, 10)), at(2, tab(2, 10)), at(2, tab(3, 10))]);
  assert.deepEqual(result.config.groups.map((g) => g.id), ["g1", "g2"]);
});

test("既存のタブを入れると、入れた位置に登録する", () => {
  const result = read([tab(1, 10), tab(9, 10), tab(2, 10), tab(3, 10), tab(4, 20)]);
  assert.deepEqual(result.config.groups[0].pins.map((p) => p.id), ["a", "new", "b", "c"]);
  assert.deepEqual(result.tabs[9], { pinId: "new", url: "https://x.test/" });
});

test("登録できないタブを入れても、登録しない", () => {
  const result = read([tab(1, 10), tab(2, 10), tab(3, 10), tab(8, 10, "chrome://newtab/"), tab(4, 20)]);
  assert.deepEqual(result.excluded, [8]);
  assert.deepEqual(result.config, config);
});

test("別の固定グループへ移すと、登録を保ったまま移る", () => {
  const result = read([tab(1, 10), tab(3, 10), tab(2, 20), tab(4, 20)]);
  assert.deepEqual(shape(result), { g1: "ac", g2: "bd" });
  assert.equal(result.tabs[2].pinId, "b");
  assert.deepEqual(result.removed, []);
});

test("グループの外や、固定グループでないグループへ出すと、登録を外す", () => {
  const result = read([tab(1, 10), tab(3, 10), tab(4, 20), tab(2)]);
  assert.deepEqual(shape(result), { g1: "ac", g2: "d" });
  assert.deepEqual(result.removed, [{ pin: pin("b"), tabId: 2 }]);
  assert.equal(result.tabs[2], undefined);
  assert.equal(read([tab(1, 10), tab(2, 99), tab(3, 10), tab(4, 20)]).removed.length, 1);
});

test("グループを解除すると、グループごと登録を外す", () => {
  const result = read([tab(1), tab(2), tab(3), tab(4, 20)], [chromeGroups[1]]);
  assert.deepEqual(shape(result), { g2: "d" });
  assert.deepEqual(result.groups, { g2: 20 });
  assert.equal(result.removed.length, 3);
});

test("閉じられて作り直しを待つピンは、位置も登録も保つ", () => {
  assert.deepEqual(shape(read([tab(1, 10), tab(3, 10), tab(4, 20)])), { g1: "abc", g2: "d" });
  assert.deepEqual(shape(read([tab(3, 10), tab(2, 10), tab(4, 20)])), { g1: "acb", g2: "d" });
  assert.deepEqual(read([tab(4, 20)], [chromeGroups[1]]).config, config);
});

test("名前、色、折りたたみを取り込む", () => {
  const changed = [{ id: 10, title: "仕事", color: "red", collapsed: true }, chromeGroups[1]];
  const [g1] = read([tab(1, 10), tab(2, 10), tab(3, 10), tab(4, 20)], changed).config.groups;
  assert.deepEqual([g1.title, g1.color, g1.collapsed], ["仕事", "red", true]);
});

test("外したピンを、元の位置に戻す", () => {
  const now = { ...config, groups: [group("g1", "a", "c", "x"), group("g2", "d")] };
  assert.deepEqual(restoreRemoved(now, config).groups[0].pins.map((p) => p.id), ["a", "b", "c", "x"]);
});

test("外したグループを、元の位置に戻す", () => {
  assert.deepEqual(restoreRemoved({ ...config, groups: [group("g2", "d")] }, config), config);
});

const left = (id, groupId, { of = null, url = "https://x.test/" } = {}) => ({ id, groupId, url, placeholderOf: of });
const restored = [
  { id: 71, title: "g1", color: "blue" },
  { id: 72, title: "g2", color: "blue" },
];
const match = (tabs, { groups = restored, links = null } = {}) => matchTabs(config, tabs, groups, links);

test("照合: 代替ページはピン ID で、残りは同じ数なら並び順で対応付ける", () => {
  const result = match([left(1, 71), left(2, 71, { of: "b" }), left(3, 71), left(4, 72, { of: "d" }), left(9, -1)]);
  assert.deepEqual(result, { tabs: { 1: "a", 2: "b", 3: "c", 4: "d" }, groups: { g1: 71, g2: 72 }, stale: [], extra: [] });
});

test("照合: 数が違えば同じサイトのものを対応付け、余りは外へ出す", () => {
  const result = match([left(1, 71, { url: "https://c.test/deep" }), left(2, 71, { url: "https://other.test/" })]);
  assert.deepEqual(result.tabs, { 1: "c" });
  assert.deepEqual(result.extra, [2]);
});

test("照合: 元のページと同じ URL を、同じサイトの別ページより優先する", () => {
  const result = match([left(1, 71, { url: "https://a.test/deep" }), left(2, 71, { url: "https://a.test/" })]);
  assert.deepEqual(result.tabs, { 2: "a" });
  assert.deepEqual(result.extra, [1]);
});

test("照合: 同じピンの代替ページが 2 つあれば 1 つだけ使い、登録に無いものと合わせて閉じる", () => {
  const result = match([left(1, 71, { of: "a" }), left(2, -1, { of: "a" }), left(3, -1, { of: "gone" })]);
  assert.deepEqual(result.tabs, { 1: "a" });
  assert.deepEqual(result.stale, [2, 3]);
});

test("照合: 名前と色が同じグループが別にあっても、ピンの入っているほうを選ぶ", () => {
  const groups = [{ id: 70, title: "g1", color: "blue" }, ...restored];
  const result = match([left(8, 70), left(1, 71, { of: "a" }), left(9, -1)], { groups });
  assert.equal(result.groups.g1, 71);
  assert.deepEqual(result.extra, []);
});

test("照合: 登録と無関係なグループとタブには触らない", () => {
  const result = match([left(1, 80), left(2, -1)], { groups: [{ id: 80, title: "調べもの", color: "red" }] });
  assert.deepEqual(result, { tabs: {}, groups: {}, stale: [], extra: [] });
});

test("照合: 拡張の再読み込みでは、前の対応をそのまま使う", () => {
  const links = { tabs: { 5: "c", 6: "a" }, groups: { g1: 71 } };
  const result = match([left(6, 71), left(5, 71), left(7, 71)], { links });
  assert.deepEqual(result.tabs, { 5: "c", 6: "a" });
  assert.deepEqual(result.extra, [7]);
});

// 固定タブ: a と b を固定し、g2 に d を入れている
const pinnedConfig = { ...config, groups: [{ ...group("pinned", "a", "b"), color: null }, group("g2", "d")] };
const pinnedSession = {
  ...emptySession(),
  windowId: 1,
  groups: { pinned: PINNED_AREA, g2: 20 },
  tabs: Object.fromEntries([[1, "a"], [2, "b"], [4, "d"]].map(([id, pinId]) => [id, { pinId, url: "" }])),
};
const at = (windowId, id, rest = {}) => ({ ...tab(id), windowId, pinned: false, ...rest });
const readPinned = (tabs) =>
  readStrip(pinnedConfig, pinnedSession, withAreas(tabs, { windowId: 1 }), chromeGroups, (t) => ({ ...pin("new"), url: t.url }));

test("固定タブ: 固定すると登録し、固定を解除すると登録を外す", () => {
  const result = readPinned([at(1, 1, { pinned: true }), at(1, 9, { pinned: true }), at(1, 4, { groupId: 20 }), at(1, 2)]);
  assert.deepEqual(shape(result), { pinned: "anew", g2: "d" });
  assert.deepEqual(result.removed.map((r) => r.pin.id), ["b"]);
});

test("固定タブ: 登録できないページと、ほかのウィンドウの固定タブには触らない", () => {
  const result = readPinned([
    at(1, 8, { pinned: true, url: "chrome://newtab/" }),
    at(1, 1, { pinned: true }),
    at(1, 2, { pinned: true }),
    at(1, 4, { groupId: 20 }),
    at(2, 9, { pinned: true }),
  ]);
  assert.deepEqual(result.config, pinnedConfig);
  assert.deepEqual([result.removed, result.excluded], [[], []]);
});

test("固定タブ: 1 つも無くなっても、並びは構成に残す", () => {
  const result = readPinned([at(1, 1), at(1, 2), at(1, 4, { groupId: 20 })]);
  assert.deepEqual(shape(result), { pinned: "", g2: "d" });
  assert.equal(result.groups.pinned, PINNED_AREA);
});

test("固定タブの照合: ピンのあったウィンドウを選び、対応しない固定タブは残す", () => {
  const url = (id) => `https://${id}.test/`;
  const tabs = [
    at(5, 51, { pinned: true, placeholderOf: null, url: url("x") }),
    at(5, 52, { pinned: true, placeholderOf: null, url: url("y") }),
    at(6, 61, { pinned: true, placeholderOf: null, url: url("a") }),
    at(6, 62, { pinned: true, placeholderOf: "b", url: "" }),
    at(6, 63, { pinned: true, placeholderOf: null, url: url("z") }),
  ];
  assert.equal(findHomeWindow(pinnedConfig, tabs, [], null), 6);
  const result = matchTabs(pinnedConfig, withAreas(tabs, { windowId: 6 }), [], null);
  assert.deepEqual(result, { tabs: { 61: "a", 62: "b" }, groups: { pinned: PINNED_AREA }, stale: [], extra: [] });
  assert.equal(findHomeWindow(pinnedConfig, [at(5, 9, { placeholderOf: null })], [], null), null);
});

// 区切り: 固定タブ p、g2 に d、グループなしに u と v。区切りはタブ 90
const looseConfig = {
  ...config,
  groups: [{ ...group("pinned", "p"), color: null }, group("g2", "d"), { ...group("ungrouped", "u", "v"), color: null }],
};
const looseSession = {
  ...emptySession(),
  windowId: 1,
  dividerId: 90,
  groups: { pinned: PINNED_AREA, g2: 20, ungrouped: UNGROUPED_AREA },
  tabs: Object.fromEntries([[1, "p"], [4, "d"], [5, "u"], [6, "v"]].map(([id, pinId]) => [id, { pinId, url: "" }])),
};
const readLoose = (tabs, groups = chromeGroups) =>
  readStrip(looseConfig, looseSession, withAreas(tabs, looseSession), groups, (t) => ({ ...pin("new"), url: t.url }));
const [p, d, u, v, line] = [at(1, 1, { pinned: true }), at(1, 4, { groupId: 20 }), at(1, 5), at(1, 6), at(1, 90)];

test("区切り: 上へ移すと登録し、下へ移すと登録を外す", () => {
  assert.deepEqual(readLoose([p, d, u, v, line, at(1, 9)]).config, looseConfig);
  const result = readLoose([p, d, u, at(1, 9), line, v]);
  assert.deepEqual(shape(result), { pinned: "p", g2: "d", ungrouped: "unew" });
  assert.deepEqual(result.removed.map((r) => r.pin.id), ["v"]);
  assert.deepEqual(result.excluded, []);
});

test("区切り: 登録できないタブを上へ移したら、下へ出す", () => {
  const result = readLoose([p, d, u, v, at(1, 9, { url: "chrome://newtab/" }), line]);
  assert.deepEqual(result.config, looseConfig);
  assert.deepEqual(result.excluded, [9]);
});

test("区切り: グループを解除しても、区切りより上にあればピンのまま残る", () => {
  const result = readLoose([p, at(1, 4), u, v, line], []);
  assert.deepEqual(shape(result), { pinned: "p", ungrouped: "duv" });
  assert.deepEqual(result.removed, []);
});

test("区切り: 固定を解除したタブは、区切りより上に来ても登録を外し、下へ出す", () => {
  const result = readLoose([at(1, 1), d, u, v, line]);
  assert.deepEqual(shape(result), { pinned: "", g2: "d", ungrouped: "uv" });
  assert.deepEqual(result.removed.map((r) => r.pin.id), ["p"]);
  assert.deepEqual(result.excluded, [1]);
});

test("区切り: 固定グループの間に置いても、グループなしのピンの並びは最後のまま", () => {
  const result = readLoose([p, u, d, v, line]);
  assert.deepEqual(result.config, looseConfig);
});

test("区切り: 外したグループを、グループなしのピンの並びより前に戻す", () => {
  const now = { ...looseConfig, groups: looseConfig.groups.filter((g) => g.id !== "g2") };
  assert.deepEqual(restoreRemoved(now, looseConfig), looseConfig);
  const more = { ...looseConfig, groups: [looseConfig.groups[0], group("g1", "a"), ...looseConfig.groups.slice(1)] };
  const less = { ...more, groups: more.groups.filter((g) => !["g1", "g2"].includes(g.id)) };
  assert.deepEqual(restoreRemoved(less, more), more);
});

test("区切りの照合: 上にあるタブを並び順で対応付け、余りは外へ出す。区切りが無ければ触らない", () => {
  const url = (id) => `https://${id}.test/deep`;
  const loose = (id, extra = {}) => at(7, id, { placeholderOf: null, url: url("x"), ...extra });
  const tabs = [loose(51), loose(52), loose(90, { divider: true }), loose(53)];
  const matchIn = (list) => matchTabs(looseConfig, withRestoredAreas(list, 7), [], null);
  assert.deepEqual(matchIn(tabs).tabs, { 51: "u", 52: "v" });
  assert.deepEqual(matchIn([loose(50, { url: url("v") }), ...tabs]), {
    tabs: { 50: "v" },
    groups: { pinned: PINNED_AREA, ungrouped: UNGROUPED_AREA },
    stale: [],
    extra: [51, 52],
  });
  const withoutDivider = matchIn([loose(51, { placeholderOf: "u" }), loose(52)]);
  assert.deepEqual([withoutDivider.tabs, withoutDivider.extra], [{ 51: "u" }, []]);
});
