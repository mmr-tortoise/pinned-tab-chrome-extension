// 代替ページの作成、休止、復元。

import { findPin, hasPins, isBuiltInGroup, loadConfig, PINNED_GROUP_ID, UNGROUPED_GROUP_ID } from "./config.js";
import {
  dividerIndex,
  groupIndex,
  isDividerInPlace,
  misplacedGroup,
  misplacedPins,
  misplacedUngrouped,
  NO_GROUP,
  openedIndex,
  pinIndex,
  withAreas,
} from "./layout.js";
import { replaceTabId, tabIdOfPin } from "./session.js";

const READY_TIMEOUT_MS = 3000;
const RELEASE_TIMEOUT_MS = 10000;
const POLL_MS = 20;
const PLACEHOLDER = chrome.runtime.getURL("suspended.html");
export const DIVIDER = chrome.runtime.getURL("divider.html");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** タブやグループが無いときは null。ID が無い（null か undefined）ときも null。 */
export const getTab = async (id) => (id == null ? null : chrome.tabs.get(id).catch(() => null));
const getGroup = async (id) => (id == null || id < 0 ? null : chrome.tabGroups.get(id).catch(() => null));
export const queryWindow = async (session, windowId) => withAreas(await chrome.tabs.query({ windowId }), session);

export const placeholderUrl = (pinId) => `${PLACEHOLDER}?p=${encodeURIComponent(pinId)}`;
export const isPlaceholder = (url) => Boolean(url) && url.split("?")[0] === PLACEHOLDER;
export const pinIdOfPlaceholder = (url) => new URL(url).searchParams.get("p");
export const isDivider = (url) => url === DIVIDER;
const isOwnPage = (url) => isPlaceholder(url) || isDivider(url);
/** 休止中か。代替ページは、休止の処理が終わる前でも休止中とみなす。 */
export const isSuspended = (tab) =>
  tab.discarded || tab.status === "unloaded" || isPlaceholder(tab.url || tab.pendingUrl);

/** ピンのタブを、構成どおりの位置に代替ページとして作る。グループが消えていれば作り直す。 */
export async function createPlaceholder(config, session, pinId, closedWindowId) {
  const found = findPin(config, pinId);
  if (!found || tabIdOfPin(session, pinId) !== null) return;
  const { group } = found;
  const builtIn = isBuiltInGroup(group.id);
  const live = await getGroup(session.groups[group.id]);
  const windowId = (builtIn ? session.windowId : live?.windowId) ?? closedWindowId;
  const tabs = await queryWindow(session, windowId);
  const indexInGroup = live || builtIn ? pinIndex(group, session, pinId, tabs) : -1;

  const tab = await chrome.tabs.create({
    windowId,
    index: indexInGroup === -1 ? groupIndex(config, session, group.id, tabs) : indexInGroup,
    url: placeholderUrl(pinId),
    active: false,
    pinned: group.id === PINNED_GROUP_ID,
  });
  session.tabs[tab.id] = { pinId, url: placeholderUrl(pinId) };

  await putInGroup(group, session, tab, windowId);
  await arrangePins(group, session, windowId);
}

/**
 * タブを固定グループに入れる。グループが消えていれば作り直す。固定タブの並びなら固定し、
 * グループなしの並びなら、固定もグループも外す（位置は placeGroups で揃える）。
 */
export async function putInGroup(group, session, tab, windowId) {
  if (isBuiltInGroup(group.id)) {
    if (tab.windowId !== windowId) await chrome.tabs.move(tab.id, { windowId, index: -1 });
    if (group.id === PINNED_GROUP_ID) await chrome.tabs.update(tab.id, { pinned: true });
    else await takeOut(tab.id);
    return;
  }
  const live = await getGroup(session.groups[group.id]);
  // 続けて閉じられると、調べた直後にグループが消えることもある。
  if (!live || !(await joinGroup(tab.id, live.id))) {
    const id = await chrome.tabs.group({ tabIds: tab.id, createProperties: { windowId } });
    session.groups[group.id] = id;
    await chrome.tabGroups.update(id, { title: group.title, color: group.color, collapsed: group.collapsed });
  }
}

/** タブを、固定もグループもされていない状態にする。 */
async function takeOut(tabId) {
  const { pinned, groupId } = await chrome.tabs.get(tabId);
  if (pinned) await chrome.tabs.update(tabId, { pinned: false });
  else if (groupId !== NO_GROUP) await chrome.tabs.ungroup(tabId);
}

function isInGroup(group, session, tab, windowId) {
  if (tab.windowId !== windowId) return false;
  if (group.id === PINNED_GROUP_ID) return tab.pinned;
  if (group.id === UNGROUPED_GROUP_ID) return !tab.pinned && tab.groupId === NO_GROUP;
  return tab.groupId === session.groups[group.id];
}

/** Chrome のグループの名前、色、折りたたみを、構成に合わせる。 */
export async function updateGroup({ id, title, color, collapsed }, session) {
  const live = await getGroup(session.groups[id]);
  if (live && (live.title !== title || live.color !== color || live.collapsed !== collapsed)) {
    await chrome.tabGroups.update(live.id, { title, color, collapsed });
  }
}

/** グループ内のピンを、構成の順番に揃える。 */
async function arrangePins(group, session, windowId) {
  const misplaced = misplacedPins(group, session, await queryWindow(session, windowId));
  if (misplaced) await chrome.tabs.move(misplaced.tabIds, { index: misplaced.index });
}

/** すべてのピンと固定グループを、構成どおりに windowId のウィンドウへ揃える。足りないものは作る。 */
export async function fillPins(config, session, windowId) {
  session.windowId = windowId;
  for (const group of config.groups) {
    const live = await getGroup(session.groups[group.id]);
    if (live && live.windowId !== windowId) await chrome.tabGroups.move(live.id, { windowId, index: -1 });
    for (const pin of group.pins) {
      const tab = await getTab(tabIdOfPin(session, pin.id));
      if (!tab) {
        // 閉じられたばかりで、onTabClosed がまだ済んでいない。ピンだったと分かるように残す。
        const closedId = tabIdOfPin(session, pin.id);
        if (closedId !== null) session.refilled[closedId] = session.tabs[closedId];
        delete session.tabs[closedId];
        await createPlaceholder(config, session, pin.id, windowId);
      } else if (!isInGroup(group, session, tab, windowId)) {
        await putInGroup(group, session, tab, windowId);
      }
    }
    await arrangePins(group, session, windowId);
  }
  await placeGroups(config, session);
}

/** タブをグループに入れる。グループが既に無ければ false。 */
async function joinGroup(tabId, groupId) {
  try {
    await chrome.tabs.group({ groupId, tabIds: tabId });
    return true;
  } catch (error) {
    if (await getGroup(groupId)) throw error;
    return false;
  }
}

/** タブを通常タブの先頭（区切りの直後）へ出す。固定やグループは解除する。 */
export async function moveOut(session, tab, openerId = null) {
  await takeOut(tab.id);
  const others = (await chrome.tabs.query({ windowId: tab.windowId })).filter((t) => t.id !== tab.id);
  await chrome.tabs.move(tab.id, { index: openedIndex(others, session, openerId) });
  session.opened[tab.id] = openerId;
}

/**
 * 区切りが使えない状態なら直す。無ければ作り、固定やグループに入れられていれば出し、
 * 今あるピンのどれよりも後ろに置く。直したかを返す。ピンが 1 つも無ければ、区切りは要らない。
 */
export async function repairDivider(config, session) {
  const { windowId } = session;
  const divider = await getTab(session.dividerId);
  const exists = isDivider(divider?.url || divider?.pendingUrl);
  if (!hasPins(config)) {
    session.dividerId = null;
    if (exists) await chrome.tabs.remove(divider.id);
    return exists;
  }
  if (exists && isDividerInPlace(divider, windowId)) return false;
  if (exists) await takeOut(divider.id);
  const tabs = (await chrome.tabs.query({ windowId })).filter((t) => !exists || t.id !== divider.id);
  if (tabs.length === 0) return false;
  const index = dividerIndex(config, session, tabs);
  if (exists) await chrome.tabs.move(divider.id, { windowId, index });
  else session.dividerId = (await chrome.tabs.create({ windowId, index, url: DIVIDER, active: false })).id;
  return true;
}

/** 固定グループ、グループなしのピン、区切りを、この順でタブの先頭に揃える。 */
export async function placeGroups(config, session) {
  for (const { id: windowId } of await chrome.windows.getAll({ windowTypes: ["normal"] })) {
    for (let i = 0; i < config.groups.length; i++) {
      const misplaced = misplacedGroup(config, session, await chrome.tabs.query({ windowId }));
      if (!misplaced) break;
      await chrome.tabGroups.move(misplaced.groupId, { index: misplaced.index });
    }
  }
  await repairDivider(config, session);
  const misplaced = misplacedUngrouped(config, session, await chrome.tabs.query({ windowId: session.windowId }));
  if (misplaced) await chrome.tabs.move(misplaced.tabIds, { index: misplaced.index });
}

/**
 * タブを並べ替えられる状態か。ドラッグ中は false。
 * 空の指定は必ず失敗するが、ドラッグ中かどうかが先に調べられるので、エラーの内容で分かる。
 */
export async function isStripEditable(windowId) {
  try {
    await chrome.tabs.highlight({ windowId, tabs: [] });
    return true;
  } catch (error) {
    return !error.message.includes("cannot be edited");
  }
}

/**
 * 代替ページを表示しているタブを、元のページ url へ移してすぐ休止する。
 * 一斉に読み込まないよう 1 件ずつ行い、失敗しても残りを続ける。
 */
export async function releasePlaceholders(items) {
  for (const { tabId, url } of items) {
    try {
      await releasePlaceholder(tabId, url);
    } catch (error) {
      console.error("Failed to restore the pinned page", error);
    }
  }
}

async function releasePlaceholder(tabId, url) {
  if (!isPlaceholder((await getTab(tabId))?.url)) return;
  await chrome.tabs.update(tabId, { url });
  const deadline = Date.now() + RELEASE_TIMEOUT_MS;
  let tab;
  do {
    await sleep(POLL_MS);
    tab = await getTab(tabId);
  } while (tab && Date.now() < deadline && (tab.status !== "complete" || isPlaceholder(tab.url)));
  if (tab && !tab.active && !tab.discarded && !isPlaceholder(tab.url)) await chrome.tabs.discard(tabId);
}

/** ピンを、見ていたページのまま休止する。休止できなければ、時間を数え直して後でまた試す。 */
export async function suspendPin(session, tabId) {
  let discarded;
  try {
    discarded = await chrome.tabs.discard(tabId);
  } catch (error) {
    console.warn("Failed to suspend a pin", error);
  }
  const { pinId, url } = session.tabs[tabId];
  session.tabs[tabId] = { pinId, url, suspended: Boolean(discarded) };
  if (discarded && discarded.id !== tabId) replaceTabId(session, discarded.id, tabId);
}

/** 「自動で休止しない」ピンを、Chrome 自身のメモリセーバーの対象からも外す。 */
export async function protectPins(config, session, tabs) {
  for (const tab of tabs) {
    const pin = findPin(config, session.tabs[tab.id]?.pinId)?.pin;
    if (pin?.keepAwake && tab.autoDiscardable) await chrome.tabs.update(tab.id, { autoDiscardable: false });
  }
}

const suspending = new Set();

/**
 * 表示されていない代替ページと区切りをすべて休止する。終わるのは待たない。
 * 休止するとタブ ID が変わることがあるので、休止と ID の付け替えは enqueue で
 * ほかの処理と同じ列に並べる。並べないと、ほかの処理が古い ID を見てしまう。
 */
export async function suspendPlaceholders(enqueue) {
  for (const { id, url } of await chrome.tabs.query({ active: false, discarded: false })) {
    if (!isOwnPage(url) || suspending.has(id)) continue;
    suspending.add(id);
    waitUntilReady(id)
      .then(() => enqueue((session) => suspendPlaceholder(session, id)))
      .catch((error) => console.error("Failed to suspend a placeholder page", error))
      .finally(() => suspending.delete(id));
  }
}

async function suspendPlaceholder(session, tabId) {
  const tab = await getTab(tabId);
  // 待っている間に選ばれたり、元のページを開き始めたりしたものは休止しない。
  if (!tab || tab.active || tab.discarded || tab.status !== "complete" || !isOwnPage(tab.url)) return;
  const discarded = await chrome.tabs.discard(tabId);
  if (discarded && discarded.id !== tabId) replaceTabId(session, discarded.id, tabId);
}

/**
 * 代替ページの題名とアイコンが揃うまで待つ。揃わなくても、一定時間で諦める。
 * 揃う前に休止すると、タブに URL がそのまま表示されたり、URL を失ったりする。
 */
async function waitUntilReady(tabId) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const tab = await getTab(tabId);
    if (!tab || tab.active || tab.discarded || !isOwnPage(tab.url)) return;
    if (tab.status === "complete" && tab.favIconUrl) {
      if (isDivider(tab.url)) return;
      const pin = findPin(await loadConfig(), pinIdOfPlaceholder(tab.url))?.pin;
      if (tab.title === pin?.title.replace(/\s+/g, " ").trim()) return;
    }
    await sleep(POLL_MS);
  }
}
