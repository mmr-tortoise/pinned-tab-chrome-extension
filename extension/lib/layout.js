// タブの位置と移動先の計算。Chrome API を呼ばない純粋関数だけを置く。
// tabs は、1 つのウィンドウのタブを並び順に渡す。

import { isBuiltInGroup, UNGROUPED_GROUP_ID } from "./config.js";
import { tabIdOfPin } from "./session.js";

/** グループに入っていないタブの groupId（chrome.tabGroups.TAB_GROUP_ID_NONE と同じ値）。 */
export const NO_GROUP = -1;
/** 固定タブの並びと、グループなしのピンの並びを、グループとして扱うときの番号。 */
export const PINNED_AREA = -2;
export const UNGROUPED_AREA = -3;

const isLoose = (tab) => !tab.pinned && tab.groupId === NO_GROUP;

/** 区切りとして働ける状態か。固定されたり、グループや別のウィンドウに入れられたりしていれば false。 */
export const isDividerInPlace = (tab, windowId) => tab.windowId === windowId && isLoose(tab);

/**
 * ピンを置くウィンドウの固定タブを PINNED_AREA、区切りより上にあるグループなしのタブを
 * UNGROUPED_AREA というグループに入っているものとして返す。
 */
export function withAreas(tabs, { windowId, dividerId = null }) {
  const divider = tabs.findIndex((t) => t.id === dividerId && isDividerInPlace(t, windowId));
  return tabs.map((t, i) => {
    if (t.windowId !== windowId) return t;
    if (t.pinned) return { ...t, groupId: PINNED_AREA };
    return i < divider && isLoose(t) ? { ...t, groupId: UNGROUPED_AREA } : t;
  });
}

/** ピンでも固定タブでも区切りでもないタブ。固定グループではないグループの中のタブも含む。 */
export const normalTabs = (tabs, session) =>
  withAreas(tabs, session).filter(
    (t) => !t.pinned && !session.tabs[t.id] && t.id !== session.dividerId && !Object.values(session.groups).includes(t.groupId),
  );

/** 固定グループと区切りより後ろで最初の位置。どちらも無ければ、Chrome の固定タブの直後。 */
export function firstNormalIndex(tabs, fixedGroupIds, dividerId = null) {
  const last = tabs.findLastIndex((t) => t.pinned || fixedGroupIds.includes(t.groupId) || t.id === dividerId);
  return last + 1;
}

/** グループなしのピンのタブ ID を、構成の順に返す。 */
const ungroupedTabIds = (config, session) =>
  config.groups
    .find((g) => g.id === UNGROUPED_GROUP_ID)
    .pins.map((p) => tabIdOfPin(session, p.id))
    .filter((id) => id !== null);

/** 区切りを作り直す位置。今あるピンのどれよりも後ろ。 */
export function dividerIndex(config, session, tabs) {
  const pins = ungroupedTabIds(config, session);
  const last = tabs.findLastIndex((t) => pins.includes(t.id));
  return Math.max(last + 1, firstNormalIndex(tabs, Object.values(session.groups)));
}

/**
 * グループなしのピンと区切りが、固定グループの直後に順番どおり並んでいなければ、
 * 正しい順番のタブ ID と、先頭の位置を返す。揃っていれば null。
 * 固定グループを先に揃えてから、withAreas を通していない tabs を渡す。
 */
export function misplacedUngrouped(config, session, tabs) {
  const tabIds = [...ungroupedTabIds(config, session), session.dividerId].filter((id) => tabs.some((t) => t.id === id));
  const index = firstNormalIndex(tabs, Object.values(session.groups));
  return tabIds.every((id, i) => tabs[index + i]?.id === id) ? null : { tabIds, index };
}

/**
 * 区切りが選ばれたときに、代わりに選ぶタブの ID。直前のタブが無くなっていれば null。
 * ふだんは直前のタブに戻す。隣のタブから来たときは Ctrl+Tab での移動とみなし、反対の隣へ通り抜ける。
 */
export function passDivider(tabs, dividerId, previousId) {
  const count = tabs.length;
  const divider = tabs.findIndex((t) => t.id === dividerId);
  const previous = tabs.findIndex((t) => t.id === previousId);
  if (previous === -1 || previous === divider) return null;
  const [above, below] = [(divider - 1 + count) % count, (divider + 1) % count];
  if (previous === above) return tabs[below].id === dividerId ? previousId : tabs[below].id;
  if (previous === below) return tabs[above].id;
  return previousId;
}

/** 外へ出したタブを置く位置。同じタブから続けて開いたものは、開いた順に並べる。 */
export function openedIndex(tabs, session, openerId) {
  let index = firstNormalIndex(tabs, Object.values(session.groups), session.dividerId);
  while (tabs[index] && session.opened[tabs[index].id] === openerId) index++;
  return index;
}

/** 先頭から構成の順に並んでいない固定グループを 1 つ探し、動かす先を返す。揃っていれば null。 */
export function misplacedGroup(config, session, tabs) {
  let index = tabs.filter((t) => t.pinned).length;
  for (const group of config.groups) {
    if (isBuiltInGroup(group.id)) continue;
    const groupId = session.groups[group.id];
    const first = tabs.findIndex((t) => t.groupId === groupId);
    if (first === -1) continue;
    if (first !== index) return { groupId, index };
    index += tabs.filter((t) => t.groupId === groupId).length;
  }
  return null;
}

/** 固定グループを作り直す位置。構成で自分より前にある固定グループの直後。 */
export function groupIndex(config, session, groupId, tabs) {
  const order = config.groups.findIndex((g) => g.id === groupId);
  const before = config.groups.slice(0, order).map((g) => session.groups[g.id]);
  return firstNormalIndex(tabs, before);
}

/** 今ある固定グループの中で、ピンを作り直す位置。 */
export function pinIndex(group, session, pinId, tabs) {
  const chromeGroupId = session.groups[group.id];
  const indexOf = (tabId) => tabs.findIndex((t) => t.id === tabId && t.groupId === chromeGroupId);
  const order = group.pins.findIndex((p) => p.id === pinId);
  for (const pin of group.pins.slice(0, order).reverse()) {
    const index = indexOf(tabIdOfPin(session, pin.id));
    if (index !== -1) return index + 1;
  }
  return tabs.findIndex((t) => t.groupId === chromeGroupId);
}

/**
 * グループ内のピンが構成の順番とずれていれば、正しい順番のタブ ID と、先頭の位置を返す。
 * 揃っていれば null。
 */
export function misplacedPins(group, session, tabs) {
  const inGroup = tabs.filter((t) => t.groupId === session.groups[group.id] && session.tabs[t.id]);
  const current = inGroup.map((t) => t.id);
  const tabIds = group.pins.map((p) => tabIdOfPin(session, p.id)).filter((id) => current.includes(id));
  if (tabIds.every((id, i) => id === current[i])) return null;
  return { tabIds, index: tabs.indexOf(inGroup[0]) };
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** 最近使った順に並べる。記録に無いタブは、その後ろに、Chrome が持つ最終使用時刻の新しい順で並べる。 */
function sortByRecentUse(tabs, recent) {
  const rank = (tab) => {
    const i = recent.findIndex((r) => r.tabId === tab.id);
    return i === -1 ? Infinity : i;
  };
  return tabs.toSorted(
    (a, b) =>
      compare(rank(a), rank(b)) || compare(a.active, b.active) || compare(b.lastAccessed ?? 0, a.lastAccessed ?? 0),
  );
}

/**
 * 直前に使っていたタブ。通常タブと起動中のピンから選び、無ければ null。
 * 使った順の記録に無いタブのうち、いま選ばれているタブは、閉じた反動で Chrome が選んだだけなので最後に回す。
 */
export function pickNextTab(tabs, recent, isSuspendedPin) {
  const candidates = tabs.filter((tab) => !isSuspendedPin(tab));
  return sortByRecentUse(candidates, recent)[0] ?? null;
}

/** 切り替え一覧に並べるタブ。今のタブを先頭に、起動中のタブを最近使った順に返す。 */
export function loadedTabs(tabs, recent, isSuspendedTab) {
  const others = tabs.filter((tab) => !tab.active && !isSuspendedTab(tab));
  return [...tabs.filter((tab) => tab.active), ...sortByRecentUse(others, recent)];
}
