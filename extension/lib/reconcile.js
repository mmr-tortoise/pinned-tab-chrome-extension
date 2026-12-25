// 保存した構成と実際のタブの照合。Chrome API を呼ばない純粋関数だけを置く。

import {
  createPin,
  findPin,
  isBuiltInGroup,
  isRegistrableUrl,
  PINNED_GROUP_ID,
  UNGROUPED_GROUP_ID,
} from "./config.js";
import { PINNED_AREA, UNGROUPED_AREA, withAreas } from "./layout.js";
import { tabIdOfPin } from "./session.js";

const AREAS = { [PINNED_GROUP_ID]: PINNED_AREA, [UNGROUPED_GROUP_ID]: UNGROUPED_AREA };

/** 残っていたタブに、windowId のウィンドウにある区切りを使って withAreas を適用する。 */
export const withRestoredAreas = (tabs, windowId) =>
  withAreas(tabs, { windowId, dividerId: tabs.find((t) => t.divider && t.windowId === windowId)?.id });

/**
 * 起動時や再読み込みの後に、残っているタブをピンと固定グループに対応付ける。
 *
 * tabs の placeholderOf は、代替ページならそのピン ID、ほかは null。divider は、区切りなら true。
 * links は、拡張の再読み込み前の対応。Chrome の起動時は null。
 *
 * tabs, groups: 対応付けた結果
 * stale: 対応するピンが無い代替ページのタブ ID
 * extra: 固定グループに入っているが、対応するピンが無いタブの ID（固定タブは含めない）
 */
export function matchTabs(config, tabs, chromeGroups, links) {
  /** @type {Record<string, string>} */
  const pinOfTab = {};
  /** @type {Record<string, number>} */
  const groups = {};
  const assigned = new Set();
  const assign = (tab, pin) => {
    pinOfTab[tab.id] = pin.id;
    assigned.add(pin.id);
  };

  for (const idOf of [(tab) => links?.tabs[tab.id], (tab) => tab.placeholderOf]) {
    for (const tab of tabs) {
      const pin = findPin(config, idOf(tab))?.pin;
      if (pin && !pinOfTab[tab.id] && !assigned.has(pin.id)) assign(tab, pin);
    }
  }

  for (const group of config.groups) {
    const free = chromeGroups.filter((g) => !Object.values(groups).includes(g.id));
    const holdsPin = (g) => tabs.some((t) => t.groupId === g.id && group.pins.some((p) => p.id === pinOfTab[t.id]));
    const chromeGroup =
      (isBuiltInGroup(group.id) ? { id: AREAS[group.id] } : null) ??
      free.find((g) => g.id === links?.groups[group.id]) ??
      free.find(holdsPin) ??
      free.find((g) => (g.title ?? "") === group.title && g.color === group.color) ??
      free.find((g) => g.title && g.title === group.title);
    if (!chromeGroup) continue;
    groups[group.id] = chromeGroup.id;
    // 再読み込みでは対応が分かっているので、残りは後から入れられたタブ。
    if (links) continue;

    const restTabs = tabs.filter(
      (t) => t.groupId === chromeGroup.id && !pinOfTab[t.id] && t.placeholderOf === null && isRegistrableUrl(t.url),
    );
    const restPins = group.pins.filter((p) => !assigned.has(p.id));
    if (restTabs.length === restPins.length) {
      restTabs.forEach((tab, i) => assign(tab, restPins[i]));
      continue;
    }
    for (const matches of [(tab, pin) => tab.url === pin.url, (tab, pin) => isSameSite(tab.url, pin.url)]) {
      for (const pin of restPins) {
        const tab = !assigned.has(pin.id) && restTabs.find((t) => !pinOfTab[t.id] && matches(t, pin));
        if (tab) assign(tab, pin);
      }
    }
  }

  const rest = tabs.filter((t) => !pinOfTab[t.id]);
  return {
    tabs: pinOfTab,
    groups,
    stale: rest.filter((t) => t.placeholderOf !== null).map((t) => t.id),
    extra: rest
      .filter((t) => t.placeholderOf === null && t.groupId !== PINNED_AREA && Object.values(groups).includes(t.groupId))
      .map((t) => t.id),
  };
}

/**
 * ピンが置かれていたウィンドウの ID。対応付けられるタブが一番多いものを選ぶ。1 つも無ければ null。
 * 並び順だけで対応付いたものより、代替ページやサイトが同じものを重く見る。
 */
export function findHomeWindow(config, tabs, chromeGroups, links) {
  let home = { windowId: null, score: 0 };
  for (const windowId of new Set(tabs.map((t) => t.windowId))) {
    const match = matchTabs(config, withRestoredAreas(tabs, windowId), chromeGroups, links);
    let score = 0;
    for (const tab of tabs) {
      const pin = tab.windowId === windowId && findPin(config, match.tabs[tab.id])?.pin;
      if (pin) score += tab.placeholderOf !== null || isSameSite(tab.url, pin.url) ? 2 : 1;
    }
    if (score > home.score) home = { windowId, score };
  }
  return home.windowId;
}

function isSameSite(a, b) {
  if (!URL.canParse(a) || !URL.canParse(b)) return false;
  const [x, y] = [new URL(a), new URL(b)];
  return x.host !== "" && x.protocol === y.protocol && x.host === y.host;
}

/**
 * Chrome 上での操作（ドラッグ、グループの解除、名前や色の変更）を構成に取り込む。
 *
 * タブが無いピンは、閉じられて作り直しを待っているだけなので、そのまま残す。
 * tabs は全ウィンドウのタブを並び順に、chromeGroups は全グループを渡す。
 *
 * removed:  グループの外へ出て、登録を外したピン { pin, tabId }
 * excluded: 通常タブの並びへ出すタブの ID。登録できないタブ（固定タブは除く）と、固定を解除したタブ
 */
export function readStrip(config, session, tabs, chromeGroups, newPin = createPin) {
  const groups = structuredClone(config.groups);
  const pinTabs = structuredClone(session.tabs);
  const removed = [];
  const excluded = [];
  const groupOfTab = (tab) => groups.find((g) => session.groups[g.id] === tab.groupId);

  for (const tab of tabs) {
    const to = groupOfTab(tab);
    const pinId = pinTabs[tab.id]?.pinId;
    const from = groups.find((g) => g.pins.some((p) => p.id === pinId));
    if (from && from !== to) {
      const [pin] = from.pins.splice(from.pins.findIndex((p) => p.id === pinId), 1);
      // 固定を解除したタブは、固定タブのすぐ後ろ、つまり区切りより上に来るが、登録を外す操作とみなす。
      const unpinned = from.id === PINNED_GROUP_ID && to?.id === UNGROUPED_GROUP_ID;
      if (to && !unpinned) {
        to.pins.push(pin);
      } else {
        delete pinTabs[tab.id];
        removed.push({ pin, tabId: tab.id });
        if (unpinned) excluded.push(tab.id);
      }
    } else if (to && !from) {
      if (isRegistrableUrl(tab.url)) {
        const pin = newPin(tab);
        to.pins.push(pin);
        pinTabs[tab.id] = { pinId: pin.id, url: tab.url };
      } else if (to.id !== PINNED_GROUP_ID) {
        excluded.push(tab.id);
      }
    }
  }

  const position = (pin) => tabs.findIndex((t) => t.id === tabIdOfPin({ tabs: pinTabs }, pin.id));
  for (const group of groups) {
    group.pins = sortByPosition(group.pins, position);
    const chromeGroup = chromeGroups.find((g) => g.id === session.groups[group.id]);
    if (chromeGroup) {
      const { title = "", color, collapsed } = chromeGroup;
      Object.assign(group, { title, color, collapsed });
    }
  }

  const remaining = groups.filter((g) => g.pins.length > 0 || isBuiltInGroup(g.id));
  // グループなしのピンは、固定グループの間に置かれても、構成ではいつも最後。
  const last = remaining.filter((g) => g.id === UNGROUPED_GROUP_ID);
  const ordered = remaining.filter((g) => g.id !== UNGROUPED_GROUP_ID);
  const firstTab = (group) => tabs.findIndex((t) => t.groupId === session.groups[group.id]);
  // 別のウィンドウへ移している途中は、ウィンドウをまたいだ前後に意味が無いので、順番を変えない。
  const windowIds = new Set(remaining.map((g) => tabs[firstTab(g)]?.windowId).filter((id) => id !== undefined));
  return {
    config: { ...config, groups: [...(windowIds.size > 1 ? ordered : sortByPosition(ordered, firstTab)), ...last] },
    tabs: pinTabs,
    groups: Object.fromEntries(Object.entries(session.groups).filter(([id]) => remaining.some((g) => g.id === id))),
    removed,
    excluded,
  };
}

/** 位置の順に並べる。位置が無い（-1）ものは、もともと直前にあったものの後ろに置く。 */
function sortByPosition(items, position) {
  const sorted = items.filter((item) => position(item) !== -1).sort((a, b) => position(a) - position(b));
  items.forEach((item, i) => {
    if (position(item) === -1) sorted.splice(sorted.indexOf(items[i - 1]) + 1, 0, item);
  });
  return sorted;
}

/** 登録を外したピンとグループを、snapshot のときの位置に戻した構成を返す。 */
export function restoreRemoved(config, snapshot) {
  const next = structuredClone(config);
  snapshot.groups.forEach((before, groupIndex) => {
    const missing = before.pins.filter((pin) => !findPin(config, pin.id));
    if (missing.length === 0) return;
    let group = next.groups.find((g) => g.id === before.id);
    if (!group) {
      group = { ...before, pins: [] };
      const last = next.groups.findIndex((g) => g.id === UNGROUPED_GROUP_ID);
      next.groups.splice(last === -1 ? groupIndex : Math.min(groupIndex, last), 0, group);
    }
    for (const pin of missing) group.pins.splice(before.pins.indexOf(pin), 0, pin);
  });
  return next;
}
