import assert from "node:assert/strict";
import { test } from "node:test";
import { pinsOfSource, readBrowserFile, toExportData } from "../../extension/lib/browsers.js";
import { parseImport } from "../../extension/lib/transfer.js";
import { arcFile, diaFile } from "../browser-files.js";
import { getMessage } from "../messages.js";

// @ts-expect-error 文言を取り出すところだけを代える
globalThis.chrome = { i18n: { getMessage: (key, values) => getMessage("ja", key, values) } };

const ORIGIN = "https://x.test";
const path = ({ url }) => url.replace(`${ORIGIN}/`, "");
const shape = (source) => ({
  from: `${source.kind} ${source.name}`,
  pinned: source.pinnedTabs.map(path),
  groups: source.groups.map((g) => `${g.path.join(" > ")}: ${g.pins.map(path).join(" ")}`),
  ungrouped: source.ungroupedPins.map(path),
  skipped: source.skipped,
});

test("Arc: Favorites とスペースに分け、中のフォルダは外側のすぐ後に並べ、一時的なタブは含めない", () => {
  assert.deepEqual(readBrowserFile(arcFile(ORIGIN)).map(shape), [
    { from: "favorites 個人", pinned: ["news"], groups: [], ungrouped: [], skipped: 0 },
    { from: "favorites 仕事", pinned: ["mail"], groups: [], ungrouped: [], skipped: 0 },
    { from: "space 仕事", pinned: [], groups: ["資料: spec plan", "資料 > 過去: old1"], ungrouped: ["wiki"], skipped: 1 },
    { from: "space 個人", pinned: [], groups: [], ungrouped: ["shop"], skipped: 0 },
  ]);
});

test("Arc: 自分で付けた名前を使い、無ければ保存された題名を使う", () => {
  const [, favorites, work] = readBrowserFile(arcFile(ORIGIN));
  assert.equal(favorites.pinnedTabs[0].title, "メール");
  assert.equal(work.groups[0].pins[0].title, "保存 spec");
});

test("Dia: プロファイルごとに分け、グループに入っていないタブは別に選べるようにする", () => {
  assert.deepEqual(readBrowserFile(diaFile(ORIGIN)).map(shape), [
    { from: "profile Work", pinned: ["mail"], groups: ["docs: spec", "docs > old: old1"], ungrouped: [], skipped: 1 },
    { from: "loose Work", pinned: [], groups: [], ungrouped: ["loose"], skipped: 0 },
    { from: "profile Personal", pinned: ["news"], groups: [], ungrouped: [], skipped: 0 },
  ]);
  assert.deepEqual(readBrowserFile(diaFile(ORIGIN).replaceAll("\n", "\r\n")).map(shape), readBrowserFile(diaFile(ORIGIN)).map(shape), "改行が CRLF でも同じ");
});

test("Dia: 題名付きのリンクになっても読める", () => {
  const [{ pinnedTabs }] = readBrowserFile("# A\n\n## Favorites\n- [a [b] (c)](https://x.test/a_(b))\n");
  assert.deepEqual(pinnedTabs, [{ title: "a [b] (c)", url: "https://x.test/a_(b)" }]);
});

test("ほかのファイルは、Arc や Dia のものとみなさない", () => {
  for (const text of ['{ "version": 1, "groups": [] }', "null", "[]", "{", "", "# メモ\n\n- https://x.test/"]) assert.equal(readBrowserFile(text), null, text);
});

test("形の違う Arc のファイルでも、途中で止まらない", () => {
  for (const containers of [[], [{ global: {} }], [{ items: [], spaces: [] }], [{ items: ["a", null], spaces: ["s", { id: "s" }], topAppsContainerIDs: ["x"] }]]) {
    assert.deepEqual(readBrowserFile(JSON.stringify({ sidebar: { containers } })), []);
  }
});

test("選んだものを 1 つにまとめると、そのままインポートできる", () => {
  const sources = readBrowserFile(arcFile(ORIGIN));
  const imported = parseImport(JSON.stringify(toExportData(sources)));
  assert.deepEqual(imported.settings, {}, "設定は変えない");
  assert.equal(imported.groups.flatMap((g) => g.pins).length, sources.flatMap(pinsOfSource).length);
  assert.deepEqual(imported.groups.map((g) => g.pins.map(path).join(" ")), ["news mail", "spec plan", "old1", "wiki shop"]);
});

test("中のグループは「外側 / 内側」という名前と、外側と同じ色にし、名前が同じグループは 1 つにする", () => {
  const group = (names, ...urls) => ({ path: names.split(">"), pins: urls.map((name) => ({ url: `${ORIGIN}/${name}` })) });
  const source = (...groups) => ({ kind: "space", name: "", pinnedTabs: [], groups, ungroupedPins: [], skipped: 0 });
  const { groups } = toExportData([source(group("a", "1"), group("a>x", "2"), group("b", "3"), group(">y", "4")), source(group("a", "5"))]);
  assert.deepEqual(groups.map((g) => `${g.title} ${g.pins.map(path).join("+")}`), ["a 1+5", "a / x 2", "b 3", "y 4"]);
  assert.equal(groups[1].color, groups[0].color);
  assert.equal(new Set(groups.map((g) => g.color)).size, 3);
});
