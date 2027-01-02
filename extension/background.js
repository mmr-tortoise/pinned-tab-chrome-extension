// イベントの受付と処理の直列化。
// タブのイベントは続けて届くため、状態を読み書きする処理は 1 件ずつ順番に実行する。

import {
  addGroup,
  createGroup,
  createPin,
  findPin,
  hasPins,
  isBuiltInGroup,
  isCloseHours,
  isRegistrableUrl,
  isSuspendMinutes,
  loadConfig,
  normalizeUrl,
  pickColor,
  PINNED_GROUP_ID,
  saveConfig,
  titleForPin,
  UNGROUPED_GROUP_ID,
} from "./lib/config.js";
import { groupName, msg, openFailure, plural } from "./lib/i18n.js";
import { canSuspend, pickIdlePins, pickOldTabs, recordUse, SETTLE_MS } from "./lib/idle.js";
import { NO_GROUP, normalTabs, passDivider, pickNextTab, UNGROUPED_AREA, withAreas } from "./lib/layout.js";
import { markdownLink } from "./lib/markdown.js";
import { findHomeWindow, matchTabs, readStrip, restoreRemoved, withRestoredAreas } from "./lib/reconcile.js";
import {
  clearSession,
  emptySession,
  forgetTab,
  loadLinks,
  loadSession,
  recordActivation,
  recordClosed,
  replaceTabId,
  saveSession,
  skipNextActivation,
  tabIdOfPin,
} from "./lib/session.js";
import {
  createPlaceholder,
  DIVIDER,
  fillPins,
  getTab,
  isDivider,
  isPlaceholder,
  isStripEditable,
  isSuspended,
  moveOut,
  pinIdOfPlaceholder,
  placeGroups,
  placeholderUrl,
  protectPins,
  putInGroup,
  queryWindow,
  releasePlaceholders,
  repairDivider,
  suspendPin,
  suspendPlaceholders,
  updateGroup,
} from "./lib/tabs.js";
import { iconUrls, switchRecent, switchTo } from "./lib/switcher.js";
import { addToConfig, comparePins, parseImport, replaceConfig } from "./lib/transfer.js";

// ドラッグや一括操作では、続けてイベントが届く。落ち着いてから 1 回だけ取り込む。
const SYNC_DELAY_MS = 200;
// Chrome の起動時、復元中のタブが増えなくなるのを確かめる間隔。
const RESTORE_CHECK_MS = 200;
const IDLE_ALARM = "idle";

let queue = Promise.resolve();

/**
 * 状態を読み込んで処理し、保存する。前の処理が失敗しても次へ進む。
 * Chrome の起動や拡張の再読み込みの後は、最初に照合する。ウィンドウがまだ無ければ何もしない。
 */
function run(handler) {
  const result = queue.then(async () => {
    const session = (await loadSession()) ?? (await startSession());
    if (!session) return undefined;
    try {
      return await handler(session);
    } finally {
      if (session.ended) await clearSession();
      else await saveSession(session);
    }
  });
  queue = result.catch((error) => console.error(error));
  return result;
}

let syncTimer;
function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => run(syncStrip), SYNC_DELAY_MS);
}

let idleTimer;
/** 落ち着くのを待って休止する。待つ間に Service Worker が止まっても、1 分ごとの確認で休止する。 */
function scheduleSuspend() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => run(suspendIdlePins), SETTLE_MS + 100);
}

/** ポップアップは前面のウィンドウにしか開けず、前面に出るまで少しかかる。開けるまで、1 秒ほど試す。 */
async function openPopup(windowId, retries = 20) {
  try {
    await chrome.action.openPopup({ windowId });
  } catch (error) {
    if (retries === 0) throw error;
    await new Promise((resolve) => setTimeout(resolve, 50));
    await openPopup(windowId, retries - 1);
  }
}

/**
 * ポップアップを開き、request の内容を見せる。
 * @param {{ pinId?: string, newGroup?: number[], closeNormal?: boolean, copy?: string, message?: string }} request
 *   pinId は編集欄を開くピン、newGroup は新しい固定グループに入れるタブの ID、closeNormal は通常タブを閉じる確認を出すか、
 *   copy はクリップボードに入れる文、message は伝える文（copy があれば、コピーできたときに伝える）
 */
async function showInPopup(windowId, request) {
  // ポップアップのウィンドウの番号は -1 になるので、番号では探せない。別のウィンドウへ移ると閉じるので、あっても 1 つだけ。
  const [opened] = await chrome.runtime.getContexts({ contextTypes: ["POPUP"] });
  await chrome.storage.session.set({ popupRequest: request });
  // もう開いているポップアップは、頼まれたことに自分で気づく。
  if (opened) return;
  try {
    await chrome.windows.update(windowId, { focused: true });
    await openPopup(windowId);
  } catch (error) {
    // 残しておくと、次にアイコンから開いたときに出てしまう。
    await chrome.storage.session.remove("popupRequest");
    console.error(error);
  }
}

const pinIdOfTab = (session, tabId) => {
  const pinId = session.tabs[tabId]?.pinId;
  if (!pinId) throw new Error(msg("notPin"));
  return pinId;
};

/**
 * タブの右クリックメニュー。title は _locales の文の名前。選ばれるまでどのタブか分からないので、どの項目もすべてのタブに出る。
 * select は、右クリックしたタブと対象のタブを受け取り、ポップアップに見せるもの（showInPopup の request）があれば返す。
 */
const MENU = [
  {
    id: "toggle-pins",
    title: "menuTogglePins",
    select: (session, tabId, tabIds) => operations.togglePins(session, { tabId, tabIds }),
  },
  {
    id: "toggle-group",
    title: "menuToggleGroup",
    select: (session, tabId) => operations.toggleGroup(session, { tabId }),
  },
  {
    id: "new-group",
    title: "menuNewGroup",
    select: async (session, _tabId, tabIds) => {
      await pickRegistrable(session, tabIds);
      return { newGroup: tabIds };
    },
  },
  {
    id: "edit-pin",
    title: "menuEditPin",
    select: async (session, tabId) => ({ pinId: pinIdOfTab(session, tabId) }),
  },
  {
    id: "use-current-page",
    title: "useCurrentPage",
    select: async (session, tabId) => {
      await operations.useCurrentPage(session, { pinId: pinIdOfTab(session, tabId) });
      return { message: msg("currentPageUsed") };
    },
  },
];

/** Chrome に登録する項目。拡張の名前のサブメニューを Chrome に任せると、名前の & が消えるので、自分で作る。 */
const menuItems = () => [
  { id: "root", title: msg("extName").replaceAll("&", "&&") },
  ...MENU.map(({ id, title }) => ({ id, title: msg(title), parentId: "root" })),
];

/**
 * キーボードショートカット。名前は manifest.json の commands に合わせる。
 * 受け取るものと返すものは MENU の select と同じで、表示中のタブを対象にする。
 */
const COMMANDS = {
  "toggle-pins": (session, tabId, tabIds) => operations.togglePins(session, { tabId, tabIds }),
  // まとめて消える操作なので、キーを押しただけでは閉じず、ポップアップで確認する。
  "close-normal-tabs": async (session, tabId) => {
    const { windowId } = await chrome.tabs.get(tabId);
    const targets = normalTabs(await chrome.tabs.query({ windowId }), session);
    return targets.length > 0 ? { closeNormal: true } : { message: msg("nothingToClose") };
  },
  "return-to-pinned-page": async (session, tabId) => {
    const { pin } = findPin(await loadConfig(), pinIdOfTab(session, tabId));
    const { url } = await chrome.tabs.get(tabId);
    // 代替ページは、自分で元のページを開く。
    if (isPlaceholder(url)) return undefined;
    // 同じページを開き直すと、書きかけの内容が消える。
    if (url === pin.url) return { message: msg("alreadyOnPinnedPage") };
    await chrome.tabs.update(tabId, { url: pin.url }).catch((error) => {
      throw new Error(openFailure(pin.url, error));
    });
    return undefined;
  },
  "copy-url": async (_session, tabId) => ({ copy: (await pageOfTab(tabId)).url, message: msg("urlCopied") }),
  "copy-markdown": async (_session, tabId) => {
    const { title, url } = await pageOfTab(tabId);
    return { copy: markdownLink(title, url), message: msg("markdownCopied") };
  },
};

/** タブの題名と URL。代替ページを表示しているピンなら、ピンの名前と元のページの URL。 */
async function pageOfTab(tabId) {
  const tab = await chrome.tabs.get(tabId);
  return (isPlaceholder(tab.url) && findPin(await loadConfig(), pinIdOfPlaceholder(tab.url))?.pin) || tab;
}

/**
 * メニューかキーで選ばれた操作をする。
 * @param {(session, tabId: number, tabIds: number[]) => Promise<any>} select MENU の select と同じ形の関数
 * @param {chrome.tabs.Tab} tab 右クリックしたタブか、表示中のタブ
 */
async function perform(select, { id: tabId, windowId }) {
  const request = await run(async (session) => {
    try {
      // 選んでいるタブの 1 つを右クリックしたら、Chrome の項目と同じく、選んでいるタブすべてを対象にする。
      const selected = (await chrome.tabs.query({ windowId, highlighted: true })).map((t) => t.id);
      return await select(session, tabId, selected.includes(tabId) ? selected : [tabId]);
    } catch (error) {
      return { message: error.message };
    }
  });
  if (request) await showInPopup(windowId, request);
}

// --- イベント ---

// 起動、更新、有効化のどれでも、動き出したら照合する。照合済みなら何も起きない。
run(() => {});
chrome.runtime.onInstalled.addListener(() => run(() => {}));
chrome.runtime.onStartup.addListener(() => run(() => {}));

chrome.windows.onCreated.addListener(() => run(() => {}), { windowTypes: ["normal"] });
chrome.windows.onRemoved.addListener(() => run(onWindowClosed), { windowTypes: ["normal"] });

// Service Worker が動き出すたびに作り直すと、いつまでも鳴らないことがある。無いときだけ作る。
void chrome.alarms.get(IDLE_ALARM).then(async (alarm) => {
  if (!alarm) await chrome.alarms.create(IDLE_ALARM, { periodInMinutes: 1 });
});
chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name !== IDLE_ALARM) return;
  run(suspendIdlePins);
  run(async (session) => noteAutoClosed(await closeOldTabs(session)));
});

let menuQueue = Promise.resolve();
/**
 * 右クリックメニューを作り直す。項目は Chrome が保存するが、表示言語は起動し直したときに変わる。
 * Chrome の更新の後は、onInstalled と onStartup が続けて届く。重なると同じ項目を 2 度作るので、1 回ずつ行う。
 */
function buildMenu() {
  menuQueue = menuQueue.then(async () => {
    await chrome.contextMenus.removeAll();
    for (const item of menuItems()) chrome.contextMenus.create({ ...item, contexts: ["tab"] });
  });
}
chrome.runtime.onInstalled.addListener(buildMenu);
chrome.runtime.onStartup.addListener(buildMenu);
chrome.contextMenus.onClicked.addListener(({ menuItemId }, tab) => {
  if (tab) void perform(MENU.find(({ id }) => id === menuItemId).select, tab);
});
/** 切り替え一覧で進む数。構成も状態も変えず、すぐに応えたいので、run の順番を待たない。 */
const SWITCH_STEPS = { "switch-recent": 1, "switch-recent-back": -1 };
chrome.commands.onCommand.addListener(async (name, tab) => {
  if (name in SWITCH_STEPS) {
    if (tab) switchRecent(tab.windowId, SWITCH_STEPS[name]);
    return;
  }
  // サイトが開いた小さなウィンドウにはタブの並びが無く、ポップアップも出せない。
  if (tab && (await chrome.windows.get(tab.windowId)).type === "normal") await perform(COMMANDS[name], tab);
});

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  run(async (session) => {
    if (tabId === session.dividerId) await leaveDivider(session);
    else recordActivation(session, tabId, windowId);
    await suspendPlaceholders(run);
  });
});

chrome.tabs.onReplaced.addListener((addedId, removedId) => {
  run((session) => replaceTabId(session, addedId, removedId));
});

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url) {
    run((session) => {
      if (session.tabs[tabId]) session.tabs[tabId].url = change.url;
      // 固定した時点では登録できないページだった。または、区切りで別のページが開かれた。
      else if (tab.pinned || tabId === session.dividerId) scheduleSync();
    });
  }
  if (change.status === "complete" || change.title) run((session) => namePin(session, tabId));
  if (change.status === "complete") {
    run(async (session) => {
      if (isPlaceholder(tab.url) || isDivider(tab.url)) await suspendPlaceholders(run);
      if (!session.tabs[tabId]?.suspendSoon) return;
      session.tabs[tabId].idleSince = Date.now();
      scheduleSuspend();
    });
  }
  if (change.groupId !== undefined || change.pinned !== undefined) scheduleSync();
});

chrome.tabs.onRemoved.addListener((tabId, { windowId, isWindowClosing }) => {
  run((session) => onTabClosed(session, tabId, windowId, isWindowClosing));
});

// 作られたが、onTabCreated がまだ済んでいないタブの ID。順番待ちの処理と一緒に失われてよいので、保存しない。
const arriving = new Set();
chrome.tabs.onCreated.addListener((tab) => {
  const settle = () => arriving.delete(tab.id);
  arriving.add(tab.id);
  run((session) => onTabCreated(session, tab)).then(settle, settle);
});

chrome.tabs.onMoved.addListener(scheduleSync);
chrome.tabs.onAttached.addListener(scheduleSync);
chrome.tabGroups.onUpdated.addListener(scheduleSync);
chrome.tabGroups.onMoved.addListener(scheduleSync);

chrome.runtime.onMessage.addListener(({ type, ...params }, sender, sendResponse) => {
  if (type === "switchTab") void switchTo(params.tabId);
  if (type === "switcherIcons") sendResponse(iconUrls(sender.tab?.id));
  if (!Object.hasOwn(operations, type)) return false;
  const toError = (error) => ({ error: error.message });
  // 失敗はポップアップに表示する。run まで伝えると、拡張のエラー一覧にも残ってしまう。
  run((session) => operations[type](session, params).catch(toError)).then(
    (result) => sendResponse(result ?? {}),
    (error) => sendResponse(toError(error)),
  );
  return true;
});

// --- 起動時の照合 ---

/** 残っているタブを構成と照合し、足りないピンを作る。ウィンドウが無ければ null。 */
async function startSession() {
  const tabs = await waitForTabs();
  if (!tabs) return null;
  const config = await loadConfig();
  const links = await loadLinks(tabs);
  const chromeGroups = await chrome.tabGroups.query({});
  const restored = tabs.map((t) => ({
    ...t,
    placeholderOf: isPlaceholder(t.url) ? pinIdOfPlaceholder(t.url) : null,
    divider: isDivider(t.url || t.pendingUrl),
  }));
  const home = findHomeWindow(config, restored, chromeGroups, links) ?? (await defaultHomeWindow(tabs));
  const match = matchTabs(config, withRestoredAreas(restored, home), chromeGroups, links);
  const dividers = restored.filter((t) => t.divider);

  const session = emptySession();
  session.windowId = home;
  session.dividerId = dividers.find((t) => t.windowId === home)?.id ?? null;
  session.recent = restored.filter((t) => t.active && !t.divider).map((t) => ({ tabId: t.id, windowId: t.windowId }));
  session.groups = match.groups;
  for (const [tabId, pinId] of Object.entries(match.tabs)) {
    const tab = tabs.find((t) => t.id === Number(tabId));
    session.tabs[tabId] = { pinId, url: tab.url };
    // 起動時は元のページに揃える。復元された代替ページは、読み込み直さないと題名が戻らない。
    // 表示中のページと、拡張を再読み込みしただけのときの起動中のピンには触らない。
    if (!links && (!tab.active || isPlaceholder(tab.url))) {
      await chrome.tabs.update(tab.id, { url: placeholderUrl(pinId) });
    }
  }

  // 区切りも、読み込み直さないと題名が戻らない。
  if (!links && session.dividerId !== null) await chrome.tabs.update(session.dividerId, { url: DIVIDER });

  for (const tabId of match.extra) await moveOut(session, tabs.find((t) => t.id === tabId));
  await fillPins(config, session, home);
  const unused = dividers.map((t) => t.id).filter((id) => id !== session.dividerId);
  await chrome.tabs.remove([...match.stale, ...unused.filter((id) => tabs.some((t) => t.id === id))]);
  // まだ登録していない固定タブを取り込む。
  scheduleSync();
  return session;
}

/** ピンがまだ 1 つも無いときの置き場所。固定タブのあるウィンドウを、最後に使ったものから優先して選ぶ。 */
async function defaultHomeWindow(tabs) {
  const last = await lastNormalWindowId();
  const withPinned = tabs.filter((t) => t.pinned).map((t) => t.windowId);
  return withPinned.includes(last) ? last : (withPinned[0] ?? last);
}

/** 復元が終わるのを待って、全タブを返す。ウィンドウが無ければ null。 */
async function waitForTabs() {
  let count = 0;
  for (;;) {
    const tabs = await chrome.tabs.query({ windowType: "normal" });
    if (tabs.length === 0) return null;
    if (tabs.length === count) return tabs;
    count = tabs.length;
    await new Promise((resolve) => setTimeout(resolve, RESTORE_CHECK_MS));
  }
}

/** 最後に使った通常ウィンドウの ID。無ければ null。 */
async function lastNormalWindowId() {
  const windows = await chrome.windows.getAll({ windowTypes: ["normal"] });
  if (windows.length === 0) return null;
  const last = await chrome.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => null);
  return (windows.find((w) => w.id === last?.id) ?? windows[0]).id;
}

/** ピンが今あるウィンドウの ID。ピンのタブが 1 つも無ければ fallback。 */
async function homeWindowId(session, fallback) {
  for (const tabId of Object.keys(session.tabs)) {
    const tab = await getTab(Number(tabId));
    if (tab) return tab.windowId;
  }
  return fallback;
}

/** 固定グループのあったウィンドウが閉じられたら、最後に使ったウィンドウに作り直す。 */
async function onWindowClosed(session) {
  const config = await loadConfig();
  const missing = config.groups.flatMap((g) => g.pins).some((pin) => tabIdOfPin(session, pin.id) === null);
  if (!missing) return;
  const windowId = await lastNormalWindowId();
  // ウィンドウが 1 つも無ければ、次に開かれたときに照合からやり直す。
  if (windowId === null) session.ended = true;
  else await fillPins(config, session, windowId);
}

// --- 自動休止 ---

const openPages = async () => (await chrome.tabs.query({})).filter((t) => !isPlaceholder(t.url));

async function suspendIdlePins(session) {
  const config = await loadConfig();
  const tabs = await openPages();
  await protectPins(config, session, tabs);
  for (const tab of pickIdlePins(config, session, tabs)) await suspendPin(session, tab.id);
}

// --- 見ていない通常タブを自動で閉じる ---

/** 設定した時間のあいだ見ていない通常タブを閉じ、その件数を返す。 */
async function closeOldTabs(session) {
  const { closeAfterHours } = (await loadConfig()).settings;
  const tabs = await openPages();
  recordUse(session, tabs);
  if (closeAfterHours === 0) return 0;
  let count = 0;
  for (const { id: oldId } of pickOldTabs(session, tabs, closeAfterHours)) {
    // 何十件も閉じる間に、利用者が選んだり閉じたりしたものは除く。
    const tab = await getTab(oldId);
    if (!tab || tab.active) continue;
    try {
      // そのまま閉じると、離脱の確認を出すページが前面に出てくる。休止しておけば、確認は出ない。
      const { id } = isSuspended(tab) ? tab : await chrome.tabs.discard(tab.id);
      await chrome.tabs.remove(id);
      count++;
    } catch (error) {
      // タブをドラッグしている間などは閉じられない。次の確認でまた試す。
      console.warn("Failed to close an old tab", error);
    }
  }
  return count;
}

/** 自動で閉じた件数を、次にポップアップを開いたときに伝える。まだ伝えていないものがあれば合わせる。 */
async function noteAutoClosed(count) {
  if (count === 0) return;
  const { autoClosed = 0 } = await chrome.storage.session.get("autoClosed");
  await chrome.storage.session.set({ autoClosed: autoClosed + count });
}

// --- Chrome 上の操作への対応 ---

async function onTabClosed(session, tabId, windowId, isWindowClosing) {
  const wasDivider = tabId === session.dividerId;
  const { wasActive, pin } = forgetTab(session, tabId, windowId);
  if (pin) recordClosed(session, pin);
  if (isWindowClosing) return;

  const tabs = await chrome.tabs.query({ windowId });
  const hasPin = tabs.some((t) => session.tabs[t.id]);
  const hasNormalTab = tabs.some((t) => !session.tabs[t.id] && t.id !== session.dividerId);
  // 隣の休止中のピンが選ばれて起きるのを防ぐため、作り直すより先に移動する。
  if (wasActive && (pin || (hasPin && !hasNormalTab))) await selectNextTab(session, tabs, windowId);

  if (pin) await createPlaceholder(await loadConfig(), session, pin.pinId, windowId);
  if (wasDivider) await placeGroups(await loadConfig(), session);
}

/** 区切りが選ばれていたら、直前のタブへ戻すか、反対側のタブへ通り抜ける。 */
async function leaveDivider(session) {
  const divider = await getTab(session.dividerId);
  // 別のウィンドウへ引き出された区切りは、syncStrip が元のウィンドウへ戻す。
  if (!divider?.active || divider.windowId !== session.windowId) return;
  const { windowId } = divider;
  const tabs = await chrome.tabs.query({ windowId });
  // Ctrl+Tab は、折りたたまれたグループを飛ばす。
  const collapsed = (await chrome.tabGroups.query({ windowId, collapsed: true })).map((g) => g.id);
  const previous = session.recent.find((r) => r.windowId === windowId)?.tabId;
  const next = passDivider(tabs.filter((t) => !collapsed.includes(t.groupId)), divider.id, previous);
  try {
    if (next === null) await selectNextTab(session, tabs, windowId);
    else await chrome.tabs.update(next, { active: true });
  } catch (error) {
    // 区切りをドラッグしている間は、選び直せない。終わってから戻す。
    if (await isStripEditable(windowId)) throw error;
    scheduleSync();
  }
}

/** 直前に使っていたタブへ移動する。無ければ新しいタブを開く。 */
async function selectNextTab(session, tabs, windowId) {
  const isSkipped = (tab) =>
    tab.id === session.dividerId || (session.tabs[tab.id] && (session.tabs[tab.id].suspended || isSuspended(tab)));
  const next = pickNextTab(tabs, session.recent, isSkipped);
  const selected = tabs.find((t) => t.active);
  if (selected && selected.id !== next?.id) skipNextActivation(session, selected.id);
  if (next) await chrome.tabs.update(next.id, { active: true });
  else await chrome.tabs.create({ windowId, active: true });
  // 見ていたページのまま休止していたピンは、Chrome に選ばれた時点で起きてしまうので、休止し直す。
  if (selected && session.tabs[selected.id]?.suspended) {
    Object.assign(session.tabs[selected.id], { suspendSoon: true, idleSince: Date.now() });
    scheduleSuspend();
  }
}

/** 固定グループの中や、区切りより上に新しく作られたタブは、登録せずに外へ出す。 */
async function onTabCreated(session, created) {
  if (session.tabs[created.id] || created.id === session.dividerId) return;
  if (isDivider(created.url || created.pendingUrl)) {
    await onDividerRestored(session, created.id);
    return;
  }
  if (await adoptRestoredTab(session, created)) return;

  const tab = await findInStrip(session, created.id);
  if (tab?.pinned) scheduleSync();
  else if (tab && Object.values(session.groups).includes(tab.groupId)) await moveOut(session, tab, created.openerTabId);
}

/** タブを、withAreas で並びの番号を付けて返す。無ければ null。 */
async function findInStrip(session, tabId) {
  const tab = await getTab(tabId);
  return tab && ((await queryWindow(session, tab.windowId)).find((t) => t.id === tabId) ?? null);
}

/** Cmd+Shift+T で戻された区切りを片付ける。 */
async function onDividerRestored(session, dividerId) {
  const divider = await getTab(dividerId);
  if (!divider) return;
  // 閉じた区切りだけが戻された。閉じると Cmd+Shift+T の記録の先頭に戻ってしまうので、ただの新しいタブにする。
  if (divider.active) {
    await moveOut(session, divider);
    await chrome.tabs.update(dividerId, { url: "chrome://newtab/" });
    return;
  }
  // ウィンドウごと復元された。区切りより上にある、グループなしのピンを引き継ぐ。
  const config = await loadConfig();
  const tabs = withAreas(await chrome.tabs.query({ windowId: divider.windowId }), { windowId: divider.windowId, dividerId });
  for (const tab of tabs) {
    if (tab.groupId !== UNGROUPED_AREA || session.tabs[tab.id]) continue;
    const closed = session.closed.find((c) => c.url === (tab.url || tab.pendingUrl));
    if (closed && findPin(config, closed.pinId)?.group.id === UNGROUPED_GROUP_ID) await adoptClosedPin(session, tab, closed);
  }
  await chrome.tabs.remove(dividerId);
}

/** 閉じたピンが Cmd+Shift+T で戻されたら、そのピンのタブとして引き継ぐ。処理したかを返す。 */
async function adoptRestoredTab(session, { id: tabId, openerTabId, url, pendingUrl }) {
  url ||= pendingUrl;
  if (!url) return false;
  // 代替ページは引き継がずに外へ出す。閉じると Cmd+Shift+T の記録の先頭に戻ってしまい、
  // それより前に閉じたタブを復元できなくなるため。
  if (isPlaceholder(url)) {
    if (tabIdOfPin(session, pinIdOfPlaceholder(url)) === null) return false;
    const tab = await findInStrip(session, tabId);
    // ウィンドウごと復元された代替ページは閉じる。ピンは別のウィンドウに作り直してある。
    if (tab && !tab.active) await chrome.tabs.remove(tab.id);
    else if (tab && isInAnyGroup(tab)) await moveOut(session, tab);
    return true;
  }

  const closed = session.closed.find((c) => c.url === url);
  const tab = closed && (await findInStrip(session, tabId));
  // グループに入っておらず、固定もされず、区切りより下にあれば、同じ URL を開いただけの通常タブ。
  if (!tab || !isInAnyGroup(tab)) return false;
  // 単独で復元されたタブには、開いた元が無い。あれば、リンクから開いたか、ウィンドウごと復元されたもの。
  if (openerTabId !== undefined && !(await isFormerGroup(session, tab, closed.pinId))) return false;
  await adoptClosedPin(session, tab, closed);
  return true;
}

/** 復元されたタブを、閉じたピン closed のタブとして、作り直した代替ページと入れ替える。 */
async function adoptClosedPin(session, tab, closed) {
  const placeholder = await getTab(tabIdOfPin(session, closed.pinId));
  // 作り直したピンをもう開いていたら、復元したほうは通常タブにする。
  if (!placeholder || !isPlaceholder(placeholder.url)) {
    await moveOut(session, tab);
    return;
  }

  session.closed.splice(session.closed.indexOf(closed), 1);
  delete session.tabs[placeholder.id];
  session.tabs[tab.id] = { pinId: closed.pinId, url: closed.url };
  const { group } = findPin(await loadConfig(), closed.pinId);
  await putInGroup(group, session, tab, placeholder.windowId);
  await chrome.tabs.move(tab.id, { index: (await chrome.tabs.get(placeholder.id)).index });
  await chrome.tabs.remove(placeholder.id);
}

const isInAnyGroup = (tab) => tab.pinned || tab.groupId !== NO_GROUP;

/** ウィンドウごと復元されて、以前の固定グループ（ピンの固定グループと同じ名前の、別のグループ）に入っているか。 */
async function isFormerGroup(session, tab, pinId) {
  const group = findPin(await loadConfig(), pinId)?.group;
  if (tab.pinned) return group?.id === PINNED_GROUP_ID;
  if (tab.groupId < 0) return false;
  if (Object.values(session.groups).includes(tab.groupId)) return false;
  return (await chrome.tabGroups.get(tab.groupId)).title === group?.title;
}

/** ドラッグ、グループの解除、固定と固定の解除、名前や色の変更を構成に取り込む。 */
async function syncStrip(session) {
  let allTabs = await chrome.tabs.query({ windowType: "normal" });
  if (allTabs.length === 0) return;
  // ドラッグの途中では、通り過ぎただけのグループにも一時的に入る。終わるまで待つ。
  if (!(await isStripEditable(allTabs[0].windowId))) {
    scheduleSync();
    return;
  }
  // ピンが 1 つも無ければ、固定タブが作られたウィンドウを置き場所にする。
  if (Object.keys(session.tabs).length === 0) {
    session.windowId = allTabs.find((t) => t.pinned)?.windowId ?? session.windowId;
  }
  const config = await loadConfig();
  // 区切りが無いまま読むと、グループなしのピンが、すべて外へ出されたように見えてしまう。
  if (allTabs.some((t) => t.windowId === session.windowId) && (await repairDivider(config, session))) {
    allTabs = await chrome.tabs.query({ windowType: "normal" });
  }
  // ピンから開かれたばかりのタブは、ドラッグで入れられたタブと見分けられない。外へ出すのを onTabCreated に任せる。
  const tabs = withAreas(allTabs, session).filter((t) => session.tabs[t.id] || !arriving.has(t.id));
  const next = readStrip(config, session, tabs, await chrome.tabGroups.query({}));
  if (next.removed.length > 0) {
    keepUndo(session, config, unregisteredMessage(next.removed.map(({ pin }) => pin)));
  }
  session.tabs = next.tabs;
  session.groups = next.groups;
  if (JSON.stringify(next.config) !== JSON.stringify(config)) await saveConfig(next.config);

  for (const tabId of next.excluded) await moveOut(session, tabs.find((t) => t.id === tabId));
  release(next.removed);

  const windowIds = [...new Set(tabs.filter((t) => session.tabs[t.id]).map((t) => t.windowId))];
  if (windowIds.length > 0) {
    // 別のウィンドウに移された固定グループがあれば、残りも同じウィンドウへ移す。
    await fillPins(next.config, session, windowIds.find((id) => id !== session.windowId) ?? session.windowId);
  } else {
    await placeGroups(next.config, session);
  }
  await leaveDivider(session);
  await suspendPlaceholders(run);
}

/** 登録を外したピン { pin, tabId } を通常のタブに戻す。元のページへ移し終わるのは待たない。 */
function release(items) {
  for (const { pin, tabId } of items) {
    if (pin.keepAwake) chrome.tabs.update(tabId, { autoDiscardable: true }).catch(() => {});
  }
  void releasePlaceholders(items.map(({ pin, tabId }) => ({ tabId, url: pin.url })));
}

const unregisteredMessage = (pins) => (pins.length === 1 ? msg("pinRemoved", pins[0].title) : msg("pinsRemoved", pins.length));

function keepUndo(session, config, message, whole = false) {
  session.undo = { config: structuredClone(config), message, whole };
}

/** 構成を next に入れ替え、タブを合わせる。ID が同じピンとグループは、今あるタブを使い続ける。 */
async function applyConfig(session, next, windowId) {
  const before = await loadConfig();
  const home = await homeWindowId(session, windowId);
  const { removed, kept } = comparePins(before, next);
  await saveConfig(next);

  for (const id of Object.keys(session.groups)) {
    if (!next.groups.some((g) => g.id === id)) delete session.groups[id];
  }
  const leaving = [];
  for (const pin of removed) {
    const tab = await getTab(tabIdOfPin(session, pin.id));
    if (!tab) continue;
    delete session.tabs[tab.id];
    // 代替ページには失うものが無いので閉じる。見ていたページは、通常タブとして残す。
    if (isPlaceholder(tab.url) && !tab.active) {
      await chrome.tabs.remove(tab.id);
    } else {
      await moveOut(session, tab);
      leaving.push({ pin, tabId: tab.id });
    }
  }
  release(leaving);

  for (const group of next.groups) await updateGroup(group, session);
  await fillPins(next, session, home);

  for (const pin of kept) {
    const { pin: former } = findPin(before, pin.id);
    const tab = await getTab(tabIdOfPin(session, pin.id));
    if (!tab) continue;
    if (former.keepAwake !== pin.keepAwake) await chrome.tabs.update(tab.id, { autoDiscardable: !pin.keepAwake });
    // 代替ページは読み込み直すと、新しい名前とアイコンになる。
    if (isPlaceholder(tab.url) && (former.title !== pin.title || former.url !== pin.url)) await chrome.tabs.reload(tab.id);
  }
}

/** 題名が分からないまま登録したピンに、開いたページの題名を付ける。 */
async function namePin(session, tabId) {
  if (!session.tabs[tabId]) return;
  const config = await loadConfig();
  const found = findPin(config, session.tabs[tabId].pinId);
  const tab = found && found.pin.title === found.pin.url ? await getTab(tabId) : null;
  const title = tab && titleForPin(found.pin, tab);
  if (!title) return;
  found.pin.title = title;
  await saveConfig(config);
}

// --- ポップアップと設定ページからの操作 ---

/** 登録できるタブ（すでにピンのものを含む）と、登録できないタブがあったときに伝える文を返す。1 つも無ければ失敗する。 */
async function pickRegistrable(session, tabIds) {
  const all = (await Promise.all(tabIds.map(getTab))).filter(Boolean);
  const tabs = all.filter((t) => session.tabs[t.id] || isRegistrableUrl(t.url));
  if (tabs.length === 0) throw new Error(msg("pageNotRegistrable"));
  const rest = all.length - tabs.length;
  return { tabs, message: rest > 0 ? plural("tabsSkipped", rest) : undefined };
}

/** タブを、グループなしのピンにする。ピンのあるウィンドウの外にあれば、そこへ移す。 */
async function registerTabs(session, tabIds) {
  const { tabs, message } = await pickRegistrable(session, tabIds);
  const config = await loadConfig();
  const windowId = hasPins(config) ? session.windowId : tabs[0].windowId;
  const { pins } = config.groups.find((g) => g.id === UNGROUPED_GROUP_ID);
  for (const tab of tabs) {
    const pin = createPin(tab);
    pins.push(pin);
    session.tabs[tab.id] = { pinId: pin.id, url: tab.url };
  }
  await saveConfig(config);
  await fillPins(config, session, windowId);
  if (message) return { message };
}

/** ピンの登録を外し、タブを通常タブの並びへ出す。 */
async function unregisterPins(session, pinIds) {
  const config = await loadConfig();
  const pins = pinIds.map((id) => findPin(config, id)?.pin).filter(Boolean);
  if (pins.length === 0) return;
  keepUndo(session, config, unregisteredMessage(pins));
  for (const group of config.groups) group.pins = group.pins.filter((p) => !pins.includes(p));
  dropEmptyGroups(config, session);
  await saveConfig(config);

  const removed = [];
  for (const pin of pins) {
    const tab = await getTab(tabIdOfPin(session, pin.id));
    if (!tab) continue;
    delete session.tabs[tab.id];
    await moveOut(session, tab);
    removed.push({ pin, tabId: tab.id });
  }
  await placeGroups(config, session);
  release(removed);
}

/** ピンが無くなった固定グループを、構成から除く。 */
function dropEmptyGroups(config, session) {
  for (const { id, pins } of config.groups) if (pins.length === 0 && !isBuiltInGroup(id)) delete session.groups[id];
  config.groups = config.groups.filter((g) => g.pins.length > 0 || isBuiltInGroup(g.id));
}

/** @type {Record<string, (session: import("./lib/session.js").Session, params: any) => Promise<object | void>>} */
const operations = {
  /** 登録できないタブは外へ出し、その件数を伝える。 */
  async registerGroup(session, { groupId }) {
    if (Object.values(session.groups).includes(groupId)) throw new Error(msg("groupAlreadyRegistered"));
    const chromeGroup = await chrome.tabGroups.get(groupId);
    const tabs = await chrome.tabs.query({ groupId });
    const pinned = tabs.filter((t) => isRegistrableUrl(t.url));
    const excluded = tabs.filter((t) => !isRegistrableUrl(t.url));
    if (pinned.length === 0) throw new Error(msg("noRegistrableTabs"));

    const config = await loadConfig();
    const group = createGroup(chromeGroup, pinned);
    const { windowId } = chromeGroup;
    addGroup(config, group);
    await saveConfig(config);
    session.groups[group.id] = groupId;
    pinned.forEach((tab, i) => {
      session.tabs[tab.id] = { pinId: group.pins[i].id, url: tab.url };
    });

    for (const tab of excluded) await moveOut(session, tab);
    await fillPins(config, session, windowId);
    if (excluded.length > 0) return { message: plural("tabsMovedOut", excluded.length) };
  },

  async registerTab(session, { tabId }) {
    if (session.tabs[tabId]) throw new Error(msg("tabAlreadyRegistered"));
    return registerTabs(session, [tabId]);
  },

  /** tabId のタブがピンなら、tabIds のピンの登録を外す。ピンでなければ、tabIds のタブをピンにする。 */
  async togglePins(session, { tabId, tabIds }) {
    if (!session.tabs[tabId]) return registerTabs(session, tabIds.filter((id) => !session.tabs[id]));
    await unregisterPins(session, tabIds.filter((id) => session.tabs[id]).map((id) => session.tabs[id].pinId));
  },

  /** タブの入っているグループを、固定グループにする。固定グループなら、登録を外す。 */
  async toggleGroup(session, { tabId }) {
    const { groupId } = await chrome.tabs.get(tabId);
    if (groupId === NO_GROUP) throw new Error(msg("tabNotInGroup"));
    const fixedId = Object.keys(session.groups).find((id) => session.groups[id] === groupId);
    if (!fixedId) return operations.registerGroup(session, { groupId });
    await operations.unregisterGroup(session, { groupId: fixedId });
  },

  /** タブを入れた、新しい固定グループを作る。タブがピンなら、登録を保ったまま移す。 */
  async createFixedGroup(session, { tabIds, title }) {
    const { tabs, message } = await pickRegistrable(session, tabIds);
    const config = await loadConfig();
    const windowId = hasPins(config) ? session.windowId : tabs[0].windowId;
    const group = createGroup({ title: title.replace(/\s+/g, " ").trim(), color: pickColor(config), collapsed: false }, []);
    for (const tab of tabs) {
      const found = findPin(config, session.tabs[tab.id]?.pinId);
      const pin = found?.pin ?? createPin(tab);
      if (found) found.group.pins = found.group.pins.filter((p) => p !== pin);
      else session.tabs[tab.id] = { pinId: pin.id, url: tab.url };
      group.pins.push(pin);
    }
    dropEmptyGroups(config, session);
    addGroup(config, group);
    await saveConfig(config);
    await fillPins(config, session, windowId);
    if (message) return { message };
  },

  async unregisterGroup(session, { groupId }) {
    const config = await loadConfig();
    const group = config.groups.find((g) => g.id === groupId);
    if (!group) return;
    keepUndo(session, config, msg("groupRemoved", groupName(group)));
    config.groups = config.groups.filter((g) => g !== group);
    await saveConfig(config);

    const items = group.pins.map((pin) => ({ pin, tabId: tabIdOfPin(session, pin.id) }));
    delete session.groups[groupId];
    for (const { tabId } of items) delete session.tabs[tabId];
    release(items.filter(({ tabId }) => tabId !== null));
    await placeGroups(config, session);
  },

  unregisterPin: (session, { pinId }) => unregisterPins(session, [pinId]),

  async undo(session, { windowId }) {
    if (!session.undo) return;
    const { config: snapshot, whole } = session.undo;
    session.undo = null;
    if (whole) {
      await applyConfig(session, snapshot, windowId);
      return;
    }
    const config = restoreRemoved(await loadConfig(), snapshot);
    await saveConfig(config);
    await fillPins(config, session, await homeWindowId(session, windowId));
  },

  async editPin(session, { pinId, title, url }) {
    const name = title.replace(/\s+/g, " ").trim();
    if (!name) throw new Error(msg("nameRequired"));
    const normalized = normalizeUrl(url);
    if (!normalized) throw new Error(msg("urlNotRegistrable"));
    const config = await loadConfig();
    const found = findPin(config, pinId);
    if (!found) return;
    Object.assign(found.pin, { title: name, url: normalized });
    await saveConfig(config);
    // 代替ページは読み込み直すと新しい名前とアイコンになり、その後また休止する。
    const tab = await getTab(tabIdOfPin(session, pinId));
    if (tab && isPlaceholder(tab.url)) await chrome.tabs.reload(tab.id);
  },

  async useCurrentPage(session, { pinId }) {
    const config = await loadConfig();
    const found = findPin(config, pinId);
    const tab = await getTab(tabIdOfPin(session, pinId));
    if (!found || !tab || !isRegistrableUrl(tab.url)) throw new Error(msg("cannotUseCurrentPage"));
    found.pin.url = tab.url;
    await saveConfig(config);
  },

  async setKeepAwake(session, { pinId, keepAwake }) {
    const config = await loadConfig();
    const found = findPin(config, pinId);
    if (!found) return;
    found.pin.keepAwake = keepAwake;
    await saveConfig(config);
    const tabId = tabIdOfPin(session, pinId);
    if (tabId !== null) await chrome.tabs.update(tabId, { autoDiscardable: !keepAwake });
  },

  /** 自動休止の対象をすべて、設定した時間を待たずに休止する。その件数を返す。 */
  async suspendAll(session) {
    const config = await loadConfig();
    const targets = (await openPages()).filter((tab) => canSuspend(config, session, tab));
    for (const { id } of targets) session.tabs[id].suspendSoon = true;
    await suspendIdlePins(session);
    // 使い終わったばかりのピンは残っているので、落ち着くのを待つ。
    scheduleSuspend();
    return { count: targets.length };
  },

  /** windowId のウィンドウの通常タブをすべて閉じる。書きかけのページは、Chrome が確認を出し、答えるまで残る。 */
  async closeNormalTabs(session, { windowId }) {
    const tabs = await chrome.tabs.query({ windowId });
    const targets = normalTabs(tabs, session);
    // 閉じた後の移動先を Chrome に任せると、休止中のピンが選ばれて起きる。すべて閉じると、ウィンドウも消える。
    if (targets.some((t) => t.active)) {
      const ids = targets.map((t) => t.id);
      await selectNextTab(session, tabs.filter((t) => !ids.includes(t.id)), windowId);
    }
    // 離脱の確認が出たタブは、答えるまで終わらない。ほかの処理を止めないよう、待たない。
    // まとめて渡すと、先に閉じられていたタブがあったときに残りが閉じられないので、1 つずつ渡す。
    for (const { id } of targets) chrome.tabs.remove(id).catch(() => {});
  },

  async setSuspendMinutes(_session, { minutes }) {
    if (!isSuspendMinutes(minutes)) throw new Error(msg("invalidMinutes"));
    const config = await loadConfig();
    config.settings.suspendAfterMinutes = minutes;
    await saveConfig(config);
  },

  /** 見ていない通常タブを自動で閉じるまでの時間を変え、今の対象をすぐに閉じる。その件数を返す。 */
  async setCloseAfterHours(session, { hours }) {
    if (!isCloseHours(hours)) throw new Error(msg("invalidHours"));
    const config = await loadConfig();
    config.settings.closeAfterHours = hours;
    await saveConfig(config);
    return { count: await closeOldTabs(session) };
  },

  /** エクスポートされた JSON をインポートする。mode は、今の構成と置き換える "replace" か、加える "add"。 */
  async importConfig(session, { text, mode, windowId }) {
    const imported = parseImport(text);
    const before = await loadConfig();
    const replaces = mode === "replace";
    keepUndo(session, before, msg(replaces ? "configReplaced" : "configAdded"), true);
    await applyConfig(session, replaces ? replaceConfig(before, imported) : addToConfig(before, imported), windowId);
  },

  /** 代替ページを表示しているピンを、すべて元のページへ移して休止する。終わるのは待たない。 */
  async releaseAll(session) {
    const config = await loadConfig();
    const items = Object.entries(session.tabs).map(([tabId, { pinId }]) => ({ tabId: Number(tabId), url: findPin(config, pinId)?.pin.url }));
    // 終わったら、休止しているかどうかを session に記録し直す。
    void releasePlaceholders(items.filter(({ url }) => url)).then(() => run(suspendIdlePins));
  },

  async openPin(session, { pinId, windowId }) {
    if (tabIdOfPin(session, pinId) === null) {
      await createPlaceholder(await loadConfig(), session, pinId, await homeWindowId(session, windowId));
    }
    const tab = await chrome.tabs.update(tabIdOfPin(session, pinId), { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  },
};
