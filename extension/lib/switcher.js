// 切り替え一覧。ショートカットを押している間だけ、起動中のタブの一覧を今のページに重ねて出す。
// ページに触れてよいのは、キーを押したときだけもらえる権限（activeTab）の範囲で、一覧を重ねることだけ。

import { loadedTabs } from "./layout.js";
import { emptySession, loadSession } from "./session.js";
import { isSuspended } from "./tabs.js";

/** 一覧を出せないページで続けて押されたとき、同じ操作の続きとみなす時間。 */
const CHAIN_MS = 1000;
/** ページが応答しないときに、一覧を出すのをあきらめるまでの時間。 */
const WAIT_MS = 300;

let pressing = Promise.resolve();
/**
 * 一覧を出さずに切り替えた直後の並びと位置。1 秒しか使わず、失っても最初から数え直すだけなので、保存しない。
 * @type {{ items: { id: number, title: string }[], index: number, at: number } | null}
 */
let direct = null;
/** 一覧を出しているタブと、並べるアイコンの URL。switcher-icons.js が、出した直後に受け取る。 */
let icons = { tabId: null, urls: [] };

/** 最近使った順に step だけ進む。続けて押されても、押された順に 1 つずつ進める。 */
export function switchRecent(windowId, step) {
  const pressedAt = Date.now();
  pressing = pressing.then(() => press(windowId, step, pressedAt)).catch((error) => console.error(error));
}

export const iconUrls = (tabId) => (tabId === icons.tabId ? icons.urls : []);

export async function switchTo(tabId) {
  // 一覧を出している間に閉じられたタブなら、何もしない。
  await chrome.tabs.update(tabId, { active: true }).catch(() => {});
}

async function press(windowId, step, pressedAt) {
  const session = (await loadSession()) ?? emptySession();
  const tabs = (await chrome.tabs.query({ windowId })).filter((tab) => tab.id !== session.dividerId);
  const active = tabs.find((tab) => tab.active);
  if (!active) return;
  const chain = direct && pressedAt - direct.at < CHAIN_MS && direct.items[direct.index].id === active.id ? direct : null;
  direct = null;
  const loaded = loadedTabs(tabs, session.recent, isSuspended);
  const items = chain?.items ?? loaded.map(({ id, title, url }) => ({ id, title: title || url }));
  if (items.length < 2) return;
  const index = ((chain?.index ?? 0) + step + items.length) % items.length;

  icons = { tabId: active.id, urls: items.map(({ id }) => tabs.find((tab) => tab.id === id)?.url ?? "") };
  /** @type {Parameters<typeof showSwitcher>} */
  const args = [items, index, step, chrome.runtime.getURL("switcher-icons.html")];
  const shown = (
    active.url.startsWith(chrome.runtime.getURL("options.html"))
      ? // 拡張のページには、拡張自身からも差し込めない。設定ページには、自分で出してもらう。
        chrome.tabs.sendMessage(active.id, { type: "showSwitcher", args })
      : chrome.scripting
          .executeScript({ target: { tabId: active.id }, injectImmediately: true, func: showSwitcher, args })
          .then(([{ result }]) => result)
  )
    // chrome:// やウェブストアのページには、一覧を出せない。
    .catch(() => false);
  if (await Promise.race([shown, new Promise((resolve) => setTimeout(() => resolve(false), WAIT_MS))])) return;
  direct = { items, index, at: Date.now() };
  await switchTo(items[index].id);
}

/**
 * ページの中で動く（設定ページだけは、options.js が呼ぶ）。外の変数は使えない。一覧を出しているときに呼ばれたら、選択だけを進める。
 * 一覧を出せたか、進められたら true。
 */
export function showSwitcher(items, index, step, iconsUrl) {
  const world = /** @type {any} */ (globalThis);
  if (world.pinnedTabsSwitcher) {
    world.pinnedTabsSwitcher.move(step);
    return true;
  }
  // アドレス欄などを操作していると、キーを離したことがページに届かない。
  if (!document.hasFocus()) return false;

  const focused = /** @type {HTMLElement | null} */ (document.activeElement);
  const host = document.createElement("div");
  host.style.cssText = "all: initial; display: block; position: fixed; inset: 0; width: auto; height: auto; z-index: 2147483647;";
  // ページが開いたダイアログや全画面の表示より手前に出す。
  host.popover = "manual";
  // closed なので、ページのスクリプトからは、ほかのタブの題名を読めない。
  const root = host.attachShadow({ mode: "closed" });
  const style = new CSSStyleSheet();
  style.replaceSync(`
    #panel {
      position: absolute; top: 50%; left: 50%; translate: -50% -50%;
      box-sizing: border-box; width: min(${items.length * 120 + 32}px, 92vw); max-height: 84vh; padding: 16px;
      overflow: hidden auto; scrollbar-width: none; user-select: none;
      color-scheme: light dark; color: light-dark(#1d1d1f, #f5f5f7);
      background: light-dark(#f2f2f4c7, #262628db); backdrop-filter: blur(40px) saturate(1.8);
      border-radius: 28px; box-shadow: 0 16px 56px #0006, 0 0 0 .5px #0005, inset 0 0 0 1px light-dark(#fff8, #fff2);
      font: 12px/16px system-ui, sans-serif;
    }
    #grid { position: relative; }
    /* 並べ方と寸法は、switcher-icons.css と揃える。 */
    ul {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(92px, 1fr)); grid-auto-rows: 112px;
      margin: 0; padding: 0; list-style: none; outline: none;
    }
    li {
      position: relative; box-sizing: border-box; padding: 90px 6px 0; text-align: center; opacity: .8;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer;
    }
    li::before {
      content: attr(data-initial); position: absolute; top: 12px; left: calc(50% - 32px); width: 64px; height: 64px;
      border-radius: 15px; background: light-dark(#fff, #fff3); font: 600 28px/64px system-ui, sans-serif;
      animation: initial 0s .5s backwards;
    }
    @keyframes initial { from { color: transparent; } }
    li[aria-selected="true"] { opacity: 1; font-weight: 600; }
    li[aria-selected="true"]::before { box-shadow: 0 0 0 8px light-dark(#0003, #fff6); }
    iframe { position: absolute; z-index: 1; width: 100%; height: 100%; border: 0; pointer-events: none; }
    iframe:not(.ready) { visibility: hidden; }
    .ready + ul li::before { content: ""; }`);
  root.adoptedStyleSheets = [style];

  const list = document.createElement("ul");
  list.role = "listbox";
  list.ariaOrientation = "horizontal";
  list.tabIndex = -1;
  const rows = items.map((item, i) => {
    const row = document.createElement("li");
    row.role = "option";
    row.id = `tab-${i}`;
    row.textContent = item.title;
    row.dataset.initial = [...item.title][0] ?? "";
    row.onpointerup = () => {
      index = i;
      finish(true);
    };
    return row;
  });
  // アイコンの URL からも開いているサイトが分かるので、ページから読めない拡張の枠の中に描く。
  // 枠を読み込めないページもある。描けたと知らせが来るまで隠しておき、来なければ題名の頭文字を出す。
  const frame = document.createElement("iframe");
  frame.src = iconsUrl;
  const onIcons = ({ type }) => {
    if (type === "switcherIconsReady") frame.className = "ready";
  };
  chrome.runtime.onMessage.addListener(onIcons);
  list.append(...rows);
  const grid = document.createElement("div");
  grid.id = "grid";
  grid.append(frame, list);
  const panel = document.createElement("div");
  panel.id = "panel";
  panel.append(grid);
  root.append(panel);

  const show = () => {
    rows.forEach((row, i) => (row.ariaSelected = String(i === index)));
    list.setAttribute("aria-activedescendant", rows[index].id);
    rows[index].scrollIntoView({ block: "nearest" });
  };
  const move = (by) => {
    index = (index + by + items.length) % items.length;
    show();
  };
  /** 1 行に収まらず折り返しているときに、上下の行へ移る。 */
  const moveRow = (by) => {
    const columns = rows.filter((row) => row.offsetTop === 0).length;
    if (rows[index + by * columns]) move(by * columns);
  };

  const listeners = new AbortController();
  const { signal } = listeners;
  const close = () => {
    listeners.abort();
    chrome.runtime.onMessage.removeListener(onIcons);
    clearTimeout(timer);
    delete world.pinnedTabsSwitcher;
    host.remove();
    focused?.focus?.({ preventScroll: true });
  };
  const finish = (isChosen) => {
    if (signal.aborted) return;
    close();
    if (isChosen) void chrome.runtime.sendMessage({ type: "switchTab", tabId: items[index].id });
  };

  // どのキーに割り当てられていても、押している間だけ出す。離した瞬間の知らせには、そのキー自身がまだ含まれることがある。
  const MODIFIERS = { Control: "ctrlKey", Alt: "altKey", Meta: "metaKey" };
  const isHeld = (event) => Object.entries(MODIFIERS).some(([key, flag]) => event[flag] && event.key !== key);
  /** 押したままだと分かったか。 */
  let held = false;
  const settle = (event) => {
    if (isHeld(event)) held = true;
    else finish(true);
  };
  const on = (type, handle) =>
    addEventListener(type, (event) => event.isTrusted && handle(event), { capture: true, signal });
  const onKey = (handle) => (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    handle(event);
  };
  on("keyup", onKey(settle));
  on(
    "keydown",
    onKey((event) => {
      if (event.key === "Escape") finish(false);
      else if (event.key === "Enter") finish(true);
      else if (event.key === "ArrowRight") move(1);
      else if (event.key === "ArrowLeft") move(-1);
      else if (event.key === "ArrowDown") moveRow(1);
      else if (event.key === "ArrowUp") moveRow(-1);
      // 修飾キーを押し直しただけなら、まだ選んでいる途中。
      else if (!(event.key in MODIFIERS)) settle(event);
    }),
  );
  // 一覧が出る前に離していたら、マウスの動きで気づける。
  on("mousemove", settle);
  on("blur", (event) => event.target === window && finish(false));
  document.addEventListener("visibilitychange", () => finish(false), { signal });
  // macOS では Control を押したままのクリックが右クリックになるので、click ではなく pointerup で選ぶ。
  for (const type of ["pointerdown", "pointerup", "click", "contextmenu"]) {
    host.addEventListener(type, (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
  }
  // 一覧の外を押したらやめる。題名を選んだときは、もう閉じている。
  host.addEventListener("pointerup", () => finish(false));
  // 離したことにも、押したままであることにも気づけなければ、離したとみなす。
  const timer = setTimeout(() => held || finish(true), 1000);

  document.documentElement.append(host);
  host.showPopover();
  list.focus({ preventScroll: true });
  show();
  world.pinnedTabsSwitcher = {
    move(by) {
      held = true;
      move(by);
    },
  };
  return true;
}
