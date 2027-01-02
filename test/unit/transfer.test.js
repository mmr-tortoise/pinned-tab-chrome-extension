import assert from "node:assert/strict";
import { test } from "node:test";
import { addToConfig, comparePins, exportConfig, parseImport, replaceConfig } from "../../extension/lib/transfer.js";
import { getMessage } from "../messages.js";

// @ts-expect-error 文言を取り出すところだけを代える
globalThis.chrome = { i18n: { getMessage: (key, values) => getMessage("ja", key, values) } };

const pin = (id, extra = {}) => ({ id, title: id, url: `https://${id}.test/`, keepAwake: false, ...extra });
const builtIn = (id, title, ...pins) => ({ id, title, color: null, collapsed: false, pins });
const group = (id, title, ...pins) => ({ id, title, color: "blue", collapsed: false, pins });
const config = {
  version: 1,
  settings: { suspendAfterMinutes: 30, closeAfterHours: 12 },
  groups: [
    builtIn("pinned", "固定タブ", pin("p")),
    group("g1", "仕事", pin("a"), pin("b", { keepAwake: true })),
    group("g2", "開発", pin("d")),
    builtIn("ungrouped", "グループなし", pin("u")),
  ],
};
const newIds = () => {
  let n = 0;
  return () => `new${++n}`;
};
const roundTrip = (change = () => {}) => {
  const data = exportConfig(config);
  change(data);
  return parseImport(JSON.stringify(data));
};
const shape = (result) => result.groups.map((g) => `${g.id}:${g.pins.map((p) => p.id).join("+")}`).join(" ");

test("エクスポートした形には、内部 ID を含めない", () => {
  const data = exportConfig(config);
  assert.deepEqual(Object.keys(data), ["version", "settings", "pinnedTabs", "groups", "ungroupedPins"]);
  assert.deepEqual(data.pinnedTabs, [{ title: "p", url: "https://p.test/", keepAwake: false }]);
  assert.deepEqual(data.groups[1], {
    title: "開発",
    color: "blue",
    collapsed: false,
    pins: [{ title: "d", url: "https://d.test/", keepAwake: false }],
  });
  assert.ok(!JSON.stringify(data).includes('"id"'));
});

test("エクスポートしたものをそのままインポートしても、何も変わらない", () => {
  assert.deepEqual(replaceConfig(config, roundTrip()), config);
  assert.deepEqual(addToConfig(config, roundTrip()), config);
});

test("置き換え: 名前、順番、グループを変えても、URL が同じピンは引き継ぐ", () => {
  const imported = roundTrip((data) => {
    const [work, dev] = data.groups;
    work.title = "しごと";
    work.pins = [{ ...work.pins[1], title: "ビー" }, dev.pins[0], { url: "new.test" }];
    data.groups = [{ title: "空", pins: [] }, work];
    data.pinnedTabs = [];
    data.settings = { suspendAfterMinutes: 0 };
  });
  const next = replaceConfig(config, imported, newIds());
  assert.equal(shape(next), "pinned: g1:b+d+new1 ungrouped:u");
  assert.deepEqual(next.groups[1].pins[0], pin("b", { title: "ビー", keepAwake: true }));
  assert.deepEqual([next.groups[0].title, next.groups[1].title, next.settings.suspendAfterMinutes], ["固定タブ", "しごと", 0]);
  assert.equal(next.settings.closeAfterHours, 12, "省略した設定は、今のままになる");
  const { added, removed, kept } = comparePins(config, next);
  assert.deepEqual([added, removed, kept].map((pins) => pins.map((p) => p.id)), [["new1"], ["p", "a"], ["b", "d", "u"]]);
});

test("置き換え: 同じ URL のピンが複数あれば、同じグループのものから引き継ぐ", () => {
  const same = { url: "https://same.test/" };
  const twice = { ...config, groups: [config.groups[0], group("g1", "仕事", pin("x", same)), group("g2", "開発", pin("y", same)), config.groups[3]] };
  const data = exportConfig(twice);
  data.groups.reverse();
  assert.equal(shape(replaceConfig(twice, parseImport(JSON.stringify(data)))), "pinned:p g2:y g1:x ungrouped:u");
  data.groups.pop();
  data.groups[0].pins.push({ ...same });
  assert.equal(shape(replaceConfig(twice, parseImport(JSON.stringify(data)), newIds())), "pinned:p g2:y+x ungrouped:u");
});

test("追加: 同じ名前のグループの末尾に加え、そこにすでにある URL は加えない", () => {
  const imported = roundTrip((data) => {
    data.groups = [
      { title: "仕事", color: "red", pins: [{ url: "https://a.test/" }, { url: "https://c.test/" }] },
      { title: "趣味", pins: [{ url: "https://a.test/" }] },
    ];
    data.settings.suspendAfterMinutes = 5;
  });
  const next = addToConfig(config, imported, newIds());
  assert.equal(shape(next), "pinned:p g1:a+b+new1 g2:d new3:new2 ungrouped:u");
  assert.deepEqual([next.groups[1].color, next.groups[3].color, next.settings.suspendAfterMinutes], ["blue", "grey", 30]);
});

test("インポート: version と url のほかは省略できる", () => {
  assert.deepEqual(parseImport('{"version":1,"ungroupedPins":[{"url":"a.test/x"}]}'), {
    settings: {},
    groups: [
      { id: "pinned", pins: [] },
      { id: "ungrouped", pins: [{ title: "https://a.test/x", url: "https://a.test/x", keepAwake: false }] },
    ],
  });
});

test("インポート: 不正なら、場所と理由を示して断る", () => {
  const cases = [
    ["{", /^JSON として読めません/],
    ["[]", /^ファイル全体: /],
    ["null", /^ファイル全体: /],
    ['{"version":2}', /^version: 1 にだけ/],
    ["{}", /^version: /],
    ['{"version":1,"group":[]}', /知らない項目「group」/],
    ['{"version":1,"settings":{"suspendAfterMinutes":1.5}}', /^settings > suspendAfterMinutes: /],
    ['{"version":1,"settings":{"suspendAfterMinutes":-1}}', /^settings > suspendAfterMinutes: /],
    ['{"version":1,"settings":{"closeAfterHours":721}}', /^settings > closeAfterHours: /],
    ['{"version":1,"settings":{"closeAfterHours":null}}', /^settings > closeAfterHours: /],
    ['{"version":1,"groups":{}}', /^groups: \[ \]/],
    ['{"version":1,"groups":[{"title":1}]}', /^groups #1: title/],
    ['{"version":1,"groups":[{"color":"black"}]}', /^groups #1: 使えない色「black」です。grey、blue、/],
    ['{"version":1,"groups":[{"collapsed":"no"}]}', /^groups #1 > collapsed: /],
    ['{"version":1,"groups":[{"pins":[{"url":"a.test"},{"title":"x"}]}]}', /^groups #1 > pins #2: 登録できない URL です（url がありません）/],
    ['{"version":1,"pinnedTabs":[{"url":"javascript:alert(1)"}]}', /^pinnedTabs #1: 登録できない URL/],
    ['{"version":1,"pinnedTabs":[{"url":"chrome-extension://abc/x.html"}]}', /登録できない URL/],
    ['{"version":1,"pinnedTabs":[{"url":"a.test","keepAwake":1}]}', /^pinnedTabs #1 > keepAwake: /],
    ['{"version":1,"pinnedTabs":[null]}', /^pinnedTabs #1: \{ \}/],
  ];
  for (const [text, message] of cases) assert.throws(() => parseImport(text), { message }, text);
});
