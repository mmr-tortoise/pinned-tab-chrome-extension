// Chrome を終了するまで有効な状態。Service Worker が止まっても残るよう storage.session に置く。
//
// tabs:   タブ ID → { pinId, url }。ピンのタブと、そのタブが今表示している URL
//         idleSince は使われなくなった時刻、suspended は見ていたページのまま休止しているか、
//         suspendSoon は設定した時間を待たず、落ち着いたらすぐ休止するか
// groups: 固定グループの内部 ID → Chrome のグループ ID（固定タブの並びは PINNED_AREA、
//         グループなしのピンの並びは UNGROUPED_AREA）
// recent: 選ばれた順（新しいものが先頭）の { tabId, windowId }
// closed: 閉じられたピンの { pinId, url }（新しいものが先頭）。Cmd+Shift+T の判定に使う
// skip:   Chrome が自動で選んだだけのタブ。次に届く選択イベントを数えない
// opened: 固定グループの外へ出したタブの ID → 開いた元のタブの ID（無ければ null）
// used:   タブ ID → 最後に見えていたか、音が鳴っていた時刻。見ていない通常タブを閉じる判定に使う
// undo:   ピンが減る操作やインポートの直前の { config, message, whole }。「元に戻す」に使う。
//         message は何をしたかの説明、whole は外したピンだけでなく、構成をすべて戻すか
// windowId: ピンを置いているウィンドウ。ほかのウィンドウの固定タブは、ピンとして扱わない
// dividerId: 区切りのタブの ID。無ければ null
//
// 拡張を再読み込みすると storage.session は消えるが、タブ ID は変わらない。起動中のピンを
// 見失わないよう、タブとピンの対応だけは storage.local の links にも残す。

/**
 * @typedef {{ pinId: string, url: string, idleSince?: number, suspended?: boolean, suspendSoon?: boolean }} PinTab
 * @typedef {object} Session
 * @property {Record<string, PinTab>} tabs
 * @property {Record<string, number>} groups
 * @property {{ tabId: number, windowId: number }[]} recent
 * @property {{ pinId: string, url: string }[]} closed
 * @property {{ tabId: number, until: number } | null} skip
 * @property {Record<string, number | null>} opened
 * @property {Record<string, number>} used
 * @property {{ config: import("./config.js").Config, message: string, whole: boolean } | null} undo
 * @property {number | null} windowId
 * @property {number | null} dividerId
 * @property {boolean} [ended] 処理の後、保存せずに消して、照合からやり直させる
 */

const RECENT_LIMIT = 200;
const CLOSED_LIMIT = 50;
const SKIP_MS = 1000;
const KNOWN_LIMIT = 20;

/** @returns {Session} */
export const emptySession = () => ({
  tabs: {},
  groups: {},
  recent: [],
  closed: [],
  skip: null,
  opened: {},
  used: {},
  undo: null,
  windowId: null,
  dividerId: null,
});

/**
 * Chrome の起動や拡張の再読み込みの後、まだ照合していなければ null。
 * @returns {Promise<Session | null>}
 */
export async function loadSession() {
  /** @type {{ session?: Session }} */
  const { session } = await chrome.storage.session.get("session");
  return session ?? null;
}

let savedLinks;

export async function saveSession(session) {
  await chrome.storage.session.set({ session });
  const links = {
    tabs: Object.fromEntries(Object.entries(session.tabs).map(([tabId, { pinId }]) => [tabId, pinId])),
    groups: session.groups,
    known: session.recent.slice(0, KNOWN_LIMIT).map((r) => r.tabId),
  };
  const serialized = JSON.stringify(links);
  if (serialized === savedLinks) return;
  await chrome.storage.local.set({ links });
  savedLinks = serialized;
}

/** 照合をやり直させる。固定グループを置くウィンドウが無くなったときに使う。 */
export const clearSession = () => chrome.storage.session.remove("session");

/**
 * 拡張を再読み込みする前の対応。Chrome が起動し直されていたら null。
 * タブ ID は起動のたびに変わるので、覚えているタブが 1 つでもあれば起動し直されていない。
 */
export async function loadLinks(tabs) {
  /** @type {{ links?: { tabs: Record<string, string>, groups: Record<string, number>, known: number[] } }} */
  const { links } = await chrome.storage.local.get("links");
  const known = new Set([...Object.keys(links?.tabs ?? {}).map(Number), ...(links?.known ?? [])]);
  return tabs.some((t) => known.has(t.id)) ? links : null;
}

/** ピンのタブ ID。タブが無ければ null。 */
export function tabIdOfPin(session, pinId) {
  const entry = Object.entries(session.tabs).find(([, value]) => value.pinId === pinId);
  return entry ? Number(entry[0]) : null;
}

export function recordActivation(session, tabId, windowId, now = Date.now()) {
  const { skip } = session;
  session.skip = null;
  if (skip?.tabId === tabId && now < skip.until) return;
  const previous = session.recent.find((r) => r.windowId === windowId)?.tabId;
  if (previous !== undefined) session.used[previous] = now;
  if (session.tabs[previous]) session.tabs[previous].idleSince = now;
  if (session.tabs[tabId]) {
    const { pinId, url } = session.tabs[tabId];
    session.tabs[tabId] = { pinId, url };
  }
  session.recent = [{ tabId, windowId }, ...session.recent.filter((r) => r.tabId !== tabId)].slice(0, RECENT_LIMIT);
}

export function skipNextActivation(session, tabId, now = Date.now()) {
  session.skip = { tabId, until: now + SKIP_MS };
}

export function recordClosed(session, { pinId, url }) {
  session.closed = [{ pinId, url }, ...session.closed].slice(0, CLOSED_LIMIT);
}

/** 閉じたタブを記録から消す。ウィンドウ内で選ばれていたタブだったかを返す。 */
export function forgetTab(session, tabId, windowId) {
  const wasActive = session.recent.find((r) => r.windowId === windowId)?.tabId === tabId;
  session.recent = session.recent.filter((r) => r.tabId !== tabId);
  const pin = session.tabs[tabId] ?? null;
  delete session.tabs[tabId];
  delete session.opened[tabId];
  if (session.dividerId === tabId) session.dividerId = null;
  return { wasActive, pin };
}

/** 休止でタブ ID が変わったときに付け替える。 */
export function replaceTabId(session, addedId, removedId) {
  if (session.dividerId === removedId) session.dividerId = addedId;
  for (const byTabId of [session.tabs, session.opened, session.used]) {
    if (removedId in byTabId) {
      byTabId[addedId] = byTabId[removedId];
      delete byTabId[removedId];
    }
  }
  for (const [tabId, openerId] of Object.entries(session.opened)) {
    if (openerId === removedId) session.opened[tabId] = addedId;
  }
  for (const r of session.recent) if (r.tabId === removedId) r.tabId = addedId;
}
