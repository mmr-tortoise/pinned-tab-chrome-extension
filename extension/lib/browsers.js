// Arc と Dia のファイルを読み、エクスポート形式（transfer.js）に直す。Chrome API を呼ばない純粋関数だけを置く。

import { COLORS, normalizeUrl } from "./config.js";

/**
 * 取り込むかどうかを選ぶ単位。
 * @typedef {{ title?: string, url: string }} SourcePin
 * @typedef {{ path: string[], pins: SourcePin[] }} SourceGroup path は、外側から順に並べたフォルダやグループの名前
 * @typedef {{
 *   kind: "favorites" | "space" | "profile" | "loose",
 *   name: string,
 *   pinnedTabs: SourcePin[],
 *   groups: SourceGroup[],
 *   ungroupedPins: SourcePin[],
 *   skipped: number,
 * }} Source
 *   favorites は Arc の Favorites、space は Arc のスペース、profile は Dia のプロファイル、
 *   loose は Dia のグループに入っていないタブ（固定したものか一時的なものかは、ファイルから分からない）。
 *   skipped は、登録できない URL なので除いた件数
 */

const isObject = (value) => typeof value === "object" && value !== null;
const objects = (value) => (Array.isArray(value) ? value.filter(isObject) : []);

export const pinsOfSource = ({ pinnedTabs, groups, ungroupedPins }) => [...pinnedTabs, ...groups.flatMap(({ pins }) => pins), ...ungroupedPins];

const registrable = (pins) => pins.filter(({ url }) => typeof url === "string" && normalizeUrl(url) !== null);

/**
 * 登録できない URL のタブを除いた Source を作る。
 * @returns {Source}
 */
function createSource(kind, name, { pinnedTabs = [], groups = [], ungroupedPins = [] }) {
  const all = pinsOfSource({ pinnedTabs, groups, ungroupedPins });
  return {
    kind,
    name,
    pinnedTabs: registrable(pinnedTabs),
    groups: groups.map(({ path, pins }) => ({ path, pins: registrable(pins) })).filter(({ pins }) => pins.length > 0),
    ungroupedPins: registrable(ungroupedPins),
    skipped: all.length - registrable(all).length,
  };
}

/** Arc の StorableSidebar.json の中身を読む。一時的なタブは含めない。 */
function readArc(data) {
  const container = objects(data.sidebar.containers).find((c) => Array.isArray(c.items) && Array.isArray(c.spaces));
  if (!container) return [];
  // items と spaces には、ID と中身が交互に並ぶ。
  const items = new Map(objects(container.items).map((item) => [item.id, item]));
  const spaces = objects(container.spaces);
  const childrenOf = (id) => (items.get(id)?.childrenIds ?? []).map((child) => items.get(child)).filter(Boolean);
  const toPin = ({ title, data: { tab } }) => ({ title: title || tab.savedTitle || undefined, url: tab.savedURL });
  const pinsIn = (id) => childrenOf(id).filter((item) => item.data?.tab).map(toPin);
  /** 中のフォルダを、さらに中にあるものも含めて、外側から順に返す。 */
  const foldersIn = (id, outer = []) =>
    childrenOf(id)
      .filter((item) => !item.data?.tab)
      .flatMap((item) => {
        const path = [...outer, item.title ?? ""];
        return [{ path, pins: pinsIn(item.id) }, ...foldersIn(item.id, path)];
      });

  const sources = [];
  // topAppsContainerIDs には、プロファイルと、その Favorites の ID が交互に並ぶ。
  const favorites = container.topAppsContainerIDs ?? [];
  for (let i = 0; i + 1 < favorites.length; i += 2) {
    const key = profileKey(favorites[i]);
    const users = spaces.filter((space) => profileKey(space.profile) === key).map((space) => space.title ?? "");
    sources.push(createSource("favorites", users.filter(Boolean).join(", "), { pinnedTabs: pinsIn(favorites[i + 1]) }));
  }
  for (const { title, containerIDs = [] } of spaces) {
    const pinned = containerIDs[containerIDs.indexOf("pinned") + 1];
    sources.push(createSource("space", title ?? "", { groups: foldersIn(pinned), ungroupedPins: pinsIn(pinned) }));
  }
  return sources;
}

/** Arc のプロファイルを見分ける文字列。 */
const profileKey = (profile) => profile?.custom?._0?.directoryBasename ?? "default";

/**
 * Dia が書き出した Markdown を読む。「# プロファイル」「## Favorites」「## Tabs」「### グループ」「#### 中のグループ」の下に、URL が並ぶ。
 */
function readDia(text) {
  const profiles = [];
  let to = null;
  let path = [];
  for (const line of text.split(/\r?\n/)) {
    const [, marks, heading] = line.match(/^(#+)\s+(.*\S)\s*$/) ?? [];
    const profile = profiles.at(-1);
    if (marks === "#") {
      profiles.push({ name: heading, pinnedTabs: [], groups: [], loose: [] });
      to = null;
    } else if (!profile) {
      continue;
    } else if (marks === "##") {
      to = heading === "Favorites" ? profile.pinnedTabs : profile.loose;
    } else if (marks) {
      path = [...path.slice(0, marks.length - 3), heading];
      to = [];
      profile.groups.push({ path, pins: to });
    } else {
      const pin = readBullet(line);
      if (pin) to?.push(pin);
    }
  }
  return profiles.flatMap(({ name, loose, ...rest }) => [
    createSource("profile", name, rest),
    createSource("loose", name, { ungroupedPins: loose }),
  ]);
}

/** 「- URL」を読む。今の Dia は題名を書き出さないが、「- [題名](URL)」になっても読めるようにする。 */
function readBullet(line) {
  const [, body] = line.match(/^\s*[-*]\s+(.*\S)\s*$/) ?? [];
  if (!body) return null;
  const [, title, url] = body.match(/^\[(.*)\]\((\S+)\)$/) ?? [];
  return url ? { title, url } : { url: body };
}

function readSources(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    const isDia = /^# /m.test(text) && /^## (Favorites|Tabs)\s*$/m.test(text);
    return isDia ? readDia(text) : null;
  }
  return Array.isArray(data?.sidebar?.containers) ? readArc(data) : null;
}

/** Arc か Dia のファイルなら、取り込めるものの一覧を返す。どちらでもなければ null。 */
export const readBrowserFile = (text) => readSources(text)?.filter((source) => pinsOfSource(source).length + source.skipped > 0) ?? null;

/**
 * 選んだものを 1 つにまとめ、エクスポート形式にする。名前が同じグループは 1 つにする。
 * Chrome のグループは入れ子にできないので、中のグループは「外側 / 内側」という名前の、別のグループにする。
 */
export function toExportData(sources) {
  /** @type {Map<string, SourceGroup>} */
  const groups = new Map();
  for (const { path, pins } of sources.flatMap((source) => source.groups)) {
    const title = path.filter(Boolean).join(" / ");
    groups.set(title, { path, pins: [...(groups.get(title)?.pins ?? []), ...pins] });
  }
  const outers = [...new Set([...groups.values()].map(({ path }) => path[0]))];
  return {
    version: 1,
    pinnedTabs: sources.flatMap((source) => source.pinnedTabs),
    // 見分けやすいよう、色を順に割り当てる。一番外側が同じグループは、同じ色にする。
    groups: [...groups].map(([title, { path, pins }]) => ({ title, color: COLORS[outers.indexOf(path[0]) % COLORS.length], pins })),
    ungroupedPins: sources.flatMap((source) => source.ungroupedPins),
  };
}
