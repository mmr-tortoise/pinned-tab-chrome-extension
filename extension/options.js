// 設定ページ。状態の変更はすべて background.js に頼み、ここでは表示とファイルの読み書きだけを行う。

import { findPin, isSuspendMinutes, loadConfig } from "./lib/config.js";
import { isPlaceholder, pinIdOfPlaceholder } from "./lib/tabs.js";
import { addToConfig, comparePins, exportConfig, parseImport, replaceConfig } from "./lib/transfer.js";

const POLL_MS = 300;
// 1 件の読み込みは 10 秒で打ち切られる。それより長く減らなければ、進んでいないとみなす。
const STALL_MS = 15000;

/** @type {(id: string) => any} 入力欄やボタンなど、要素の種類は問わない */
const $ = (id) => document.getElementById(id);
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
    report("minutes-status", "0 から 1440 の整数を入力してください。", true);
    return;
  }
  const { error } = await send("setSuspendMinutes", { minutes: value });
  report("minutes-status", error ?? "保存しました。", Boolean(error));
};

// --- エクスポート ---

$("export").onclick = async () => {
  const json = `${JSON.stringify(exportConfig(await loadConfig()), null, 2)}\n`;
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const date = new Date().toLocaleDateString("sv-SE");
  Object.assign(document.createElement("a"), { href: url, download: `固定グループ-${date}.json` }).click();
  URL.revokeObjectURL(url);
  report("transfer-status", "");
};

// --- インポート ---

const file = $("file");
let text = null;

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
    text = await selected.text();
    showPreview(selected.name, await loadConfig(), parseImport(text));
  } catch (error) {
    closePreview();
    report("transfer-status", `インポートできませんでした。何も変更していません。\n${error.message}`, true);
  }
};

const names = (pins) => pins.map((pin) => `「${pin.title}」`).join("");

function showPreview(name, config, imported) {
  $("preview").querySelector("h3").textContent = name;
  const items = imported.groups
    .filter((group) => group.pins.length > 0)
    .map((group) => {
      const title = config.groups.find((g) => g.id === group.id)?.title ?? (group.title || "名前のないグループ");
      return Object.assign(document.createElement("li"), { textContent: `${title}: ${group.pins.map((p) => p.title).join("、")}` });
    });
  const empty = Object.assign(document.createElement("li"), { textContent: "ピンはありません" });
  $("preview").querySelector("ul").replaceChildren(...(items.length > 0 ? items : [empty]));

  const total = imported.groups.flatMap((g) => g.pins).length;
  const { added } = comparePins(config, addToConfig(config, imported));
  const skipped = total - added.length;
  $("add").disabled = added.length === 0;
  $("add-detail").textContent = `${added.length} 件を加えます。${skipped > 0 ? `すでにある ${skipped} 件は加えません。` : ""}`;

  const change = comparePins(config, replaceConfig(config, imported));
  $("replace-detail").textContent = [
    `${change.kept.length} 件を引き継ぎ、${change.added.length} 件を加えます。`,
    change.removed.length > 0 ? `${change.removed.length} 件の登録を外します: ${names(change.removed)}。開いているものは、通常タブとして残ります。` : "",
  ].join("");
  $("preview").hidden = false;
}

async function apply(mode) {
  const { error } = await send("importConfig", { text, mode, windowId });
  closePreview();
  if (error) report("transfer-status", error, true);
  else report("transfer-status", "インポートしました。ツールバーのアイコンの「元に戻す」で、直前の構成に戻せます。");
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
      report("release-status", `戻しています。残り ${left} 件`);
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      const now = await countPlaceholders();
      if (now < left) deadline = Date.now() + STALL_MS;
      left = now;
    }
    if (left > 0) report("release-status", `${left} 件を戻せませんでした。もう一度お試しください。`, true);
    else report("release-status", "すべて元のページに戻しました。");
  } catch (error) {
    report("release-status", error.message, true);
  } finally {
    $("release").disabled = false;
  }
};

chrome.storage.onChanged.addListener(() => {
  if (document.activeElement !== minutes) void showMinutes();
});

await showMinutes();
