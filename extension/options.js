// 設定ページ。状態の変更はすべて background.js に頼み、ここでは表示とファイルの読み書きだけを行う。

import { pinsOfSource, readBrowserFile, toExportData } from "./lib/browsers.js";
import { findPin, isSuspendMinutes, loadConfig } from "./lib/config.js";
import { groupName, localizePage, msg, plural } from "./lib/i18n.js";
import { pickOldTabs } from "./lib/idle.js";
import { emptySession, loadSession } from "./lib/session.js";
import { showSwitcher } from "./lib/switcher.js";
import { isPlaceholder, pinIdOfPlaceholder } from "./lib/tabs.js";
import { addToConfig, comparePins, exportConfig, parseImport, replaceConfig } from "./lib/transfer.js";

const POLL_MS = 300;
// 1 件の読み込みは 10 秒で打ち切られる。それより長く減らなければ、進んでいないとみなす。
const STALL_MS = 15000;

/** @type {(id: string) => any} 入力欄やボタンなど、要素の種類は問わない */
const $ = (id) => document.getElementById(id);
localizePage();
const { id: windowId } = await chrome.windows.getCurrent();

function report(id, text, isError = false) {
  $(id).textContent = text;
  $(id).classList.toggle("error", isError);
}

const send = (type, params = {}) => chrome.runtime.sendMessage({ type, ...params });

// --- 自動休止 ---

const minutes = $("minutes");
const showMinutes = async () => {
  minutes.value = (await loadConfig()).settings.suspendAfterMinutes;
};

minutes.onchange = async () => {
  const value = minutes.valueAsNumber;
  if (!isSuspendMinutes(value)) {
    report("minutes-status", msg("invalidMinutes"), true);
    return;
  }
  const { error } = await send("setSuspendMinutes", { minutes: value });
  report("minutes-status", error ?? msg("saved"), Boolean(error));
};

// --- 見ていない通常タブを自動で閉じる ---

/** オフのときに、はじめに示す時間。Arc の既定と同じ。 */
const DEFAULT_CLOSE_HOURS = 12;
const hours = $("hours");
/** 今の設定。オフなら 0、まだ読んでいなければ null。 */
let closeAfterHours = null;

/** 今のタブを読み、設定する時間を渡すと、すぐに閉じることになる通常タブの数を返す関数を作る。 */
async function oldTabCounter() {
  const [session, tabs] = await Promise.all([loadSession(), chrome.tabs.query({})]);
  const pages = tabs.filter((tab) => !isPlaceholder(tab.url));
  return (hours) => pickOldTabs(session ?? emptySession(), pages, hours).length;
}

/** 今の設定と、入力されている時間にすると何件を閉じるかを示す。まとめて閉じることがあるので、押すまでは変えない。 */
async function showHours() {
  const [{ settings }, countOldTabs] = await Promise.all([loadConfig(), oldTabCounter()]);
  // ここから先は待たない。待つと、続けて入力したときに、前の時間の件数が残ることがある。
  if (settings.closeAfterHours !== closeAfterHours) {
    ({ closeAfterHours } = settings);
    hours.value = closeAfterHours || DEFAULT_CLOSE_HOURS;
  }
  const isOn = closeAfterHours > 0;
  const isValid = hours.validity.valid;
  const isChanged = !isValid || hours.valueAsNumber !== closeAfterHours;
  const count = isValid ? countOldTabs(hours.valueAsNumber) : 0;
  const effect = count > 0 ? plural("closeOldCount", count) : msg("closeOldNone");
  $("hours-state").textContent = [
    isOn ? plural("closeOldOn", closeAfterHours) : msg("closeOldOff"),
    ...(isChanged ? [isValid ? effect : msg("invalidHours")] : []),
  ].join("\n");
  $("hours-apply").textContent = msg(isOn ? "changeHours" : "turnOn");
  $("hours-apply").hidden = !isChanged;
  $("hours-apply").disabled = !isValid;
  $("hours-off").hidden = !isOn;
}

async function setHours(value) {
  const { count, error } = await send("setCloseAfterHours", { hours: value });
  report("hours-status", error ?? (count > 0 ? plural("autoClosed", count) : msg("saved")), Boolean(error));
  await showHours();
}

hours.oninput = () => {
  report("hours-status", "");
  void showHours();
};
$("hours-apply").onclick = () => setHours(hours.valueAsNumber);
$("hours-off").onclick = () => setHours(0);

// --- キーボードショートカット ---

/** 勧めるキー。[macOS, ほかの OS] */
const RECOMMENDED_KEYS = {
  "close-normal-tabs": ["⇧⌘K", "Ctrl+Shift+K"],
  "toggle-pins": ["⌘D", "Ctrl+D"],
  "return-to-pinned-page": ["⇧⌘H", "Ctrl+Shift+H"],
  "copy-url": ["⇧⌘C", "Ctrl+Shift+C"],
  // Arc と Dia の ⌥⇧⌘C は、Chrome が受け付けない。
  "copy-markdown": ["⌃⇧C", "Alt+Shift+C"],
  "switch-recent": ["⌃Q", "Ctrl+Q"],
  "switch-recent-back": ["⌃⇧Q", "Ctrl+Shift+Q"],
};

/** Chrome の割り当て画面では入力できない Ctrl+Tab を、拡張機能の管理画面のコンソールで割り当てるコマンド。 */
const CTRL_TAB_COMMAND = `for (const [commandName, keybinding] of [["switch-recent", "Ctrl+Tab"], ["switch-recent-back", "Ctrl+Shift+Tab"]]) {
  chrome.developerPrivate.updateExtensionCommand({ extensionId: "${chrome.runtime.id}", commandName, keybinding });
}`;

async function showShortcuts() {
  const [commands, { os }] = await Promise.all([chrome.commands.getAll(), chrome.runtime.getPlatformInfo()]);
  const rows = Object.entries(RECOMMENDED_KEYS).map(([name, [mac, other]]) => {
    const { description, shortcut } = commands.find((command) => command.name === name);
    const row = document.createElement("tr");
    row.append(
      Object.assign(document.createElement("th"), { scope: "row", textContent: description }),
      ...[os === "mac" ? mac : other, shortcut || msg("shortcutNone")].map((textContent) =>
        Object.assign(document.createElement("td"), { textContent }),
      ),
    );
    return row;
  });
  $("shortcuts").tBodies[0].replaceChildren(...rows);
  $("ctrl-tab-console").textContent = msg("ctrlTabConsole", os === "mac" ? "⌥⌘J" : "Ctrl+Shift+J");
}

$("open-shortcuts").onclick = () => chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
$("open-extensions").onclick = () => chrome.tabs.create({ url: "chrome://extensions/" });
$("ctrl-tab-command").textContent = CTRL_TAB_COMMAND;
$("copy-command").onclick = async () => {
  await navigator.clipboard.writeText(CTRL_TAB_COMMAND);
  report("copy-status", msg("copied"));
};
// Chrome の画面で変えて戻ってきたら、新しい割り当てを出す。
window.addEventListener("focus", () => void showShortcuts());
document.addEventListener("visibilitychange", () => void showShortcuts());

// 切り替え一覧は、ほかのページには差し込まれるが、このページには差し込めない。頼まれたら自分で出す。
chrome.runtime.onMessage.addListener(({ type, args }, _sender, sendResponse) => {
  if (type === "showSwitcher") sendResponse(showSwitcher(.../** @type {Parameters<typeof showSwitcher>} */ (args)));
});

// --- エクスポート ---

$("export").onclick = async () => {
  const json = `${JSON.stringify(exportConfig(await loadConfig()), null, 2)}\n`;
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const date = new Date().toLocaleDateString("sv-SE");
  Object.assign(document.createElement("a"), { href: url, download: `pinned-tabs-${date}.json` }).click();
  URL.revokeObjectURL(url);
  report("transfer-status", "");
};

// --- インポート ---

const file = $("file");
/** インポートする JSON。Arc と Dia のファイルを選んだときは、取り込むものを選ぶたびに作り直す。 */
let text = null;

/** Arc がサイドバーを保存しているファイル。隠しフォルダの中にあるので、場所を示す。 */
const ARC_PATHS = {
  mac: "~/Library/Application Support/Arc/StorableSidebar.json",
  win: "%LOCALAPPDATA%\\Packages\\TheBrowserCompany.Arc_*\\LocalCache\\Local\\Arc\\StorableSidebar.json",
};

async function showArcPath() {
  const { os } = await chrome.runtime.getPlatformInfo();
  $("arc-file").textContent = msg(os === "mac" ? "arcFileMac" : "arcFile");
  $("arc-path").textContent = ARC_PATHS[os] ?? ARC_PATHS.win;
}

function closePreview() {
  text = null;
  file.value = "";
  $("preview").hidden = true;
}

$("choose").onclick = () => file.click();
$("cancel").onclick = closePreview;

file.onchange = async () => {
  const [selected] = file.files;
  if (!selected) return;
  report("transfer-status", "");
  try {
    const content = await selected.text();
    const sources = readBrowserFile(content);
    if (sources?.length === 0) throw new Error(msg("sourcesEmpty"));
    if (sources) {
      showSources(selected.name, sources);
      text = JSON.stringify(toExportData([]));
    } else {
      text = content;
    }
    $("sources").hidden = !sources;
    await showPreview(selected.name, await loadConfig(), parseImport(text));
  } catch (error) {
    closePreview();
    report("transfer-status", `${msg("importFailed")}\n${error.message}`, true);
  }
};

const SOURCE_NAMES = { favorites: "sourceFavorites", space: "sourceSpace", profile: "sourceProfile", loose: "sourceLoose" };

/** Arc のスペースや Dia のプロファイルを並べ、選ばれたものだけを取り込む形にする。 */
function showSources(fileName, sources) {
  const boxes = sources.map(() => Object.assign(document.createElement("input"), { type: "checkbox" }));
  const labels = sources.map((source, i) => {
    const label = document.createElement("label");
    const name = msg(SOURCE_NAMES[source.kind], source.name || msg("unnamedGroup"));
    label.append(boxes[i], plural("sourceItem", pinsOfSource(source).length, name));
    return label;
  });
  $("sources").querySelector("div").replaceChildren(...labels);
  $("sources-skipped").textContent = "";
  $("sources").onchange = async () => {
    const chosen = sources.filter((_, i) => boxes[i].checked);
    const skipped = chosen.reduce((sum, source) => sum + source.skipped, 0);
    $("sources-skipped").textContent = skipped > 0 ? plural("sourcesSkipped", skipped) : "";
    text = JSON.stringify(toExportData(chosen));
    await showPreview(fileName, await loadConfig(), parseImport(text));
  };
}

const names = (pins) => pins.map((pin) => pin.title).join(msg("separator"));

async function showPreview(name, config, imported) {
  $("preview").querySelector("h3").textContent = name;
  const items = imported.groups
    .filter((group) => group.pins.length > 0)
    .map((group) => Object.assign(document.createElement("li"), { textContent: `${groupName(group)}: ${names(group.pins)}` }));
  const empty = Object.assign(document.createElement("li"), { textContent: msg("noPins") });
  $("preview").querySelector("ul").replaceChildren(...(items.length > 0 ? items : [empty]));

  const total = imported.groups.flatMap((g) => g.pins).length;
  const { added } = comparePins(config, addToConfig(config, imported));
  const skipped = total - added.length;
  $("add").disabled = added.length === 0;
  $("add-detail").textContent = [
    plural("addDetail", added.length),
    ...(skipped > 0 ? [plural("addSkipped", skipped)] : []),
  ].join("\n");

  const replaced = replaceConfig(config, imported);
  const change = comparePins(config, replaced);
  const { closeAfterHours: nextHours } = replaced.settings;
  const closesTabs = nextHours > 0 && nextHours !== config.settings.closeAfterHours;
  const old = closesTabs ? (await oldTabCounter())(nextHours) : 0;
  // 何も選んでいないのに置き換えると、すべての登録が外れる。
  $("replace").disabled = total === 0 && !$("sources").hidden;
  $("replace-detail").textContent = [
    msg("replaceDetail", change.kept.length, change.added.length),
    ...(change.removed.length > 0 ? [plural("replaceRemoved", change.removed.length, names(change.removed))] : []),
    ...(closesTabs ? [msg("replaceCloseOld", nextHours, old)] : []),
  ].join("\n");
  $("preview").hidden = false;
}

async function apply(mode) {
  const { error } = await send("importConfig", { text, mode, windowId });
  closePreview();
  if (error) report("transfer-status", error, true);
  else report("transfer-status", msg("imported"));
}

$("add").onclick = () => apply("add");
$("replace").onclick = () => apply("replace");

// --- 代替ページを元のページに戻す ---

async function countPlaceholders() {
  const [config, tabs] = await Promise.all([loadConfig(), chrome.tabs.query({})]);
  return tabs.filter(({ url }) => isPlaceholder(url) && findPin(config, pinIdOfPlaceholder(url))).length;
}

$("release").onclick = async () => {
  $("release").disabled = true;
  try {
    const { error } = await send("releaseAll");
    if (error) throw new Error(error);
    let left = await countPlaceholders();
    let deadline = Date.now() + STALL_MS;
    while (left > 0 && Date.now() < deadline) {
      report("release-status", msg("releasing", left));
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      const now = await countPlaceholders();
      if (now < left) deadline = Date.now() + STALL_MS;
      left = now;
    }
    if (left > 0) report("release-status", plural("releaseFailed", left), true);
    else report("release-status", msg("released"));
  } catch (error) {
    report("release-status", error.message, true);
  } finally {
    $("release").disabled = false;
  }
};

chrome.storage.onChanged.addListener(() => {
  if (document.activeElement !== minutes) void showMinutes();
  void showHours();
});

await Promise.all([showMinutes(), showHours(), showShortcuts(), showArcPath()]);
