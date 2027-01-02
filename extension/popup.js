// ポップアップ。状態の変更はすべて background.js に頼み、ここでは表示だけを行う。

import { hasPins, isBuiltInGroup, isRegistrableUrl, loadConfig } from "./lib/config.js";
import { groupName, localizePage, msg, plural } from "./lib/i18n.js";
import { normalTabs } from "./lib/layout.js";
import { emptySession, loadSession, tabIdOfPin } from "./lib/session.js";
import { isPlaceholder, isSuspended } from "./lib/tabs.js";

const GROUP_COLORS = {
  grey: "#5f6368",
  blue: "#1a73e8",
  red: "#d93025",
  yellow: "#e8a600",
  green: "#188038",
  pink: "#d01884",
  purple: "#9334e6",
  cyan: "#007b83",
  orange: "#e8710a",
};

localizePage();
const { id: windowId } = await chrome.windows.getCurrent();
const main = document.getElementById("groups");
const message = document.getElementById("message");
const undo = document.getElementById("undo");
const registerTab = document.getElementById("register-tab");
const suspendAll = document.getElementById("suspend-all");
const closeNormal = document.getElementById("close-normal");
const closeConfirm = document.getElementById("close-confirm");
/** 通常タブを閉じる前の確認も、メニューの 1 つとして扱う。ほかのメニューを開けば消える。 */
const CLOSE_NORMAL = "close-normal";
const newGroup = /** @type {HTMLFormElement} */ (document.getElementById("new-group"));
const openNewGroup = document.getElementById("open-new-group");
/** 固定グループを作る欄も、メニューの 1 つとして扱う。 */
const NEW_GROUP = "new-group";
/** 新しい固定グループに入れるタブの ID。 */
let newGroupTabs = [];

/** コピーしたことを伝えてから閉じるまでの時間。 */
const NOTICE_MS = 1200;

/** 開いているメニューの対象（ピンか固定グループの ID、CLOSE_NORMAL、NEW_GROUP のどれか）と、編集中か。 */
let menu = { id: null, editing: false };

/** @type {{ popupCollapsed?: string[] }} */
const { popupCollapsed = [] } = await chrome.storage.local.get("popupCollapsed");
/** 一覧で折りたたんでいるグループの ID。ポップアップの見た目だけの状態なので、構成には含めない。 */
const collapsed = new Set(popupCollapsed);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const button = (text, onclick, props) => el("button", { type: "button", textContent: text, onclick, ...props });

async function send(type, params = {}) {
  const result = await chrome.runtime.sendMessage({ type, ...params });
  // 編集中に失敗したら、入力を残して直せるようにする。
  if (result.error && menu.editing) return result;
  message.textContent = result.error ?? result.message ?? "";
  menu = { id: null, editing: false };
  await render();
  return result;
}

function openMenu(id, editing = false) {
  menu = menu.id === id && menu.editing === editing ? { id: null, editing: false } : { id, editing };
  message.textContent = "";
  void render(true);
}

function toggleGroup(id, isCollapsed) {
  if (isCollapsed) collapsed.delete(id);
  else collapsed.add(id);
  menu = { id: null, editing: false };
  message.textContent = "";
  void chrome.storage.local.set({ popupCollapsed: [...collapsed] });
  void render();
}

/** 描き直す。opened は、メニューか編集欄を開いた直後か。 */
async function render(opened = false) {
  const [config, session, chromeGroups, tabs] = await Promise.all([
    loadConfig(),
    loadSession().then((s) => s ?? emptySession()),
    chrome.tabGroups.query({ windowId }),
    chrome.tabs.query({}),
  ]);
  const fixedIds = Object.values(session.groups);
  const others = chromeGroups.filter((g) => !fixedIds.includes(g.id));

  const fixed = config.groups.filter((group) => group.pins.length > 0);
  const sections = [
    ...fixed.map((group) => fixedGroup(group, session, tabs)),
    ...others.map((group) => otherGroup(group)),
  ];
  // 描き直しても、キーボードの操作位置を保つ。メニューの中にいたなら、それを開いた「⋯」に戻す。
  const focused = main.contains(document.activeElement) && document.activeElement.closest("[data-key]")?.getAttribute("data-key");
  main.replaceChildren(...sections);
  if (focused) [...main.querySelectorAll("button")].find((b) => b.dataset.key === focused)?.focus();
  const panel = main.querySelector(".menu, form");
  if (opened && panel) {
    panel.classList.add("opened");
    panel.scrollIntoView({ block: "nearest" });
    const input = panel.querySelector("input");
    input?.focus();
    input?.select();
  }

  document.getElementById("hint").hidden = sections.length > 0;
  const activeTab = tabs.find((t) => t.active && t.windowId === windowId);
  registerTab.hidden = !activeTab || activeTab.pinned || Boolean(session.tabs[activeTab.id]) || !isRegistrableUrl(activeTab.url);
  registerTab.onclick = () => send("registerTab", { tabId: activeTab.id });
  const selected = tabs.filter((t) => t.highlighted && t.windowId === windowId);
  openNewGroup.hidden = !selected.some((t) => session.tabs[t.id] || isRegistrableUrl(t.url));
  openNewGroup.textContent = selected.length > 1 ? msg("newGroupFromTabs", selected.length) : msg("newGroupFromTab");
  openNewGroup.onclick = () => {
    newGroupTabs = selected.map((t) => t.id);
    openMenu(NEW_GROUP, true);
  };
  newGroup.hidden = menu.id !== NEW_GROUP;
  if (opened && !newGroup.hidden) {
    const { length: count } = newGroupTabs;
    newGroup.querySelector("span").textContent = count > 1 ? msg("newGroupNameCount", count) : msg("newGroupName");
    newGroup.querySelector("p").textContent = "";
    newGroup.reset();
    newGroup.querySelector("input").focus();
  }
  suspendAll.hidden = !hasPins(config);
  const { length } = normalTabs(tabs.filter((t) => t.windowId === windowId), session);
  closeNormal.hidden = length === 0;
  closeConfirm.hidden = length === 0 || menu.id !== CLOSE_NORMAL;
  closeConfirm.querySelector("span").textContent = plural("closeConfirm", length);
  if (opened && !closeConfirm.hidden) document.getElementById("close-ok").focus();
  undo.hidden = !session.undo;
  if (session.undo) undo.querySelector("span").textContent = session.undo.message;
}

function groupLabel(group) {
  const mark = el("span", { className: "color" });
  mark.style.setProperty("--group", GROUP_COLORS[group.color] ?? GROUP_COLORS.grey);
  return [mark, el("span", { className: "name", textContent: groupName(group) })];
}

const groupHeader = (heading, ...actions) => el("div", { className: "row" }, el("h2", {}, ...heading), ...actions);

/** 描き直しの前後で、同じものだと見分けるための印を付ける。 */
function keyed(key, node) {
  node.dataset.key = key;
  return node;
}

const moreButton = (id, name) =>
  keyed(id, button("⋯", () => openMenu(id), { className: "more", ariaLabel: msg("actionsFor", name), ariaExpanded: String(menu.id === id) }));

function fixedGroup(group, session, tabs) {
  // 固定タブとグループなしのピンは、Chrome のグループではないので、まとめて外す操作は出さない。
  const actions = isBuiltInGroup(group.id) ? [] : [moreButton(group.id, groupName(group))];
  // 折りたたんだグループのピンでも、右クリックメニューから編集するときは見せる。
  const isCollapsed = collapsed.has(group.id) && !group.pins.some((pin) => pin.id === menu.id);
  const pins = group.pins.map((pin) => ({ pin, tab: tabs.find((t) => t.id === tabIdOfPin(session, pin.id)) }));
  const awake = pins.filter(({ tab }) => isAwake(tab)).length;
  const label = plural("groupWithCount", pins.length, groupName(group), awake);
  const fold = keyed(
    `fold-${group.id}`,
    button("", () => toggleGroup(group.id, isCollapsed), {
      className: "fold",
      ariaExpanded: String(!isCollapsed),
      ariaLabel: label,
      title: label,
    }),
  );
  fold.append(...groupLabel(group), el("span", { className: awake > 0 ? "count awake" : "count", textContent: `${awake}/${pins.length}` }));
  const section = el("section", {}, groupHeader([fold], ...actions));
  if (menu.id === group.id) {
    section.append(
      keyed(group.id, el("div", { className: "menu" }, button(msg("unregisterGroup"), () => send("unregisterGroup", { groupId: group.id })))),
    );
  }
  if (isCollapsed) return section;
  for (const { pin, tab } of pins) section.append(...pinRow(pin, tab));
  return section;
}

const isAwake = (tab) => Boolean(tab) && !isSuspended(tab);

function pinRow(pin, tab) {
  const awake = isAwake(tab);
  const open = async () => {
    const { error } = await send("openPin", { pinId: pin.id, windowId });
    if (!error) window.close();
  };
  const row = el(
    "div",
    { className: "row" },
    el(
      "button",
      { type: "button", className: awake ? "pin awake" : "pin", title: pin.url, onclick: open },
      el("span", { textContent: pin.title }),
    ),
    moreButton(pin.id, pin.title),
  );
  keyed(`open-${pin.id}`, row.firstChild).ariaLabel = msg(awake ? "pinAwake" : "pinSuspended", pin.title);
  if (menu.id !== pin.id) return [row];
  return [row, keyed(pin.id, menu.editing ? editForm(pin) : pinMenu(pin, tab))];
}

function pinMenu(pin, tab) {
  // 代替ページのままなら、今のページは元のページと同じ。
  const canUse = Boolean(tab) && !isPlaceholder(tab.url) && isRegistrableUrl(tab.url) && tab.url !== pin.url;
  return el(
    "div",
    { className: "menu" },
    button(msg("useCurrentPage"), () => send("useCurrentPage", { pinId: pin.id }), { disabled: !canUse }),
    button(msg("edit"), () => openMenu(pin.id, true)),
    button(msg("keepAwake"), () => send("setKeepAwake", { pinId: pin.id, keepAwake: !pin.keepAwake }), {
      className: "toggle",
      ariaPressed: String(pin.keepAwake),
    }),
    button(msg("unregisterPin"), () => send("unregisterPin", { pinId: pin.id })),
  );
}

function editForm(pin) {
  const title = el("input", { value: pin.title, required: true });
  const url = el("input", { value: pin.url, required: true, inputMode: "url", spellcheck: false });
  const error = el("p", { role: "alert" });
  const onsubmit = async (event) => {
    event.preventDefault();
    const result = await send("editPin", { pinId: pin.id, title: title.value, url: url.value });
    error.textContent = result.error ?? "";
  };
  return el(
    "form",
    { onsubmit },
    el("label", {}, msg("name"), title),
    el("label", {}, "URL", url),
    error,
    el("div", {}, button(msg("cancel"), () => openMenu(null)), el("button", { textContent: msg("save") })),
  );
}

function otherGroup(group) {
  const register = () => send("registerGroup", { groupId: group.id });
  return el("section", {}, groupHeader(groupLabel(group), button(msg("registerGroup"), register, { className: "register" })));
}

undo.querySelector("button").onclick = () => send("undo", { windowId });

newGroup.onsubmit = async (event) => {
  event.preventDefault();
  const { error } = await send("createFixedGroup", { tabIds: newGroupTabs, title: newGroup.querySelector("input").value });
  newGroup.querySelector("p").textContent = error ?? "";
};
newGroup.querySelector("button").onclick = () => {
  openMenu(null);
  openNewGroup.focus();
};

closeNormal.onclick = () => openMenu(CLOSE_NORMAL);
document.getElementById("close-cancel").onclick = () => {
  openMenu(null);
  closeNormal.focus();
};
document.getElementById("close-ok").onclick = async () => {
  const { error } = await send("closeNormalTabs", { windowId });
  if (!error) message.textContent = msg("closingNormal");
};

document.getElementById("settings").onclick = async () => {
  await chrome.runtime.openOptionsPage();
  window.close();
};

suspendAll.onclick = async () => {
  const { count, error } = await send("suspendAll");
  if (error) return;
  message.textContent = count > 0 ? plural("suspending", count) : msg("nothingToSuspend");
};

/** text をクリップボードに入れ、done だけを伝えて閉じる。 */
function copy(text, done) {
  // navigator.clipboard は、開いた直後のポップアップでは使えない（まだ操作の対象になっていないため）。
  document.addEventListener(
    "copy",
    (event) => {
      event.clipboardData.setData("text/plain", text);
      event.preventDefault();
    },
    { once: true },
  );
  message.textContent = document.execCommand("copy") ? done : msg("copyFailed");
  document.body.classList.add("notice");
  setTimeout(() => window.close(), NOTICE_MS);
}

/** 右クリックメニューやキーから開かれたときに、頼まれたもの（background.js の showInPopup）を出す。無ければ false。 */
async function showRequest() {
  /** @type {{ popupRequest?: { pinId?: string, newGroup?: number[], closeNormal?: boolean, copy?: string, message?: string } }} */
  const { popupRequest: request } = await chrome.storage.session.get("popupRequest");
  if (!request) return false;
  await chrome.storage.session.remove("popupRequest");
  if (request.copy !== undefined) {
    copy(request.copy, request.message);
    return true;
  }
  newGroupTabs = request.newGroup ?? [];
  const editing = request.pinId ?? (request.newGroup ? NEW_GROUP : null);
  menu = { id: editing ?? (request.closeNormal ? CLOSE_NORMAL : null), editing: editing !== null };
  message.textContent = request.message ?? "";
  await render(menu.id !== null);
  return true;
}

chrome.storage.onChanged.addListener((changes) => {
  if (changes.popupRequest) {
    // 開いている間に、キーでほかのことを頼まれた。
    if (changes.popupRequest.newValue) void showRequest();
    return;
  }
  // 編集中は、入力が消えないよう描き直さない。
  if (!menu.editing) void render();
});

/** 前に開いた後に、見ていない通常タブを自動で閉じていたら、件数を 1 度だけ伝える。 */
async function showAutoClosed() {
  /** @type {{ autoClosed?: number }} */
  const { autoClosed } = await chrome.storage.session.get("autoClosed");
  if (!autoClosed) return;
  await chrome.storage.session.remove("autoClosed");
  message.textContent = plural("autoClosed", autoClosed);
}

if (!(await showRequest())) {
  await render();
  await showAutoClosed();
}
