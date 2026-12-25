// 代替ページ。選ばれた状態が続いたら、元のページを開く。

import { findPin, isRegistrableUrl, loadConfig } from "./lib/config.js";
import { msg } from "./lib/i18n.js";
import { loadSession } from "./lib/session.js";

// 隣のタブを閉じたとき、Chrome が一瞬だけこのタブを選ぶことがある。それでは開かない。
const OPEN_DELAY_MS = 150;

document.documentElement.lang = msg("lang");
const message = document.getElementById("message");
const pinId = new URLSearchParams(location.search).get("p");
const undo = (await loadSession())?.undo;
// 登録を外した直後は構成に無い。元のページへ移す前に選ばれても開けるよう、直前の構成も見る。
const { pin } = findPin(await loadConfig(), pinId) ?? (undo && findPin(undo.config, pinId)) ?? {};

if (pin && isRegistrableUrl(pin.url)) {
  showIcon(pin.url);
  document.title = pin.title;

  let timer;
  const schedule = () => {
    clearTimeout(timer);
    if (document.visibilityState === "visible") timer = setTimeout(() => open(pin.url), OPEN_DELAY_MS);
  };
  document.addEventListener("visibilitychange", schedule);
  schedule();
} else {
  document.title = msg("unknownPin");
  message.textContent = msg("unknownPinDetail");
}

function showIcon(pageUrl) {
  const icon = document.createElement("link");
  icon.rel = "icon";
  icon.href = `/_favicon/?${new URLSearchParams({ pageUrl, size: "32" })}`;
  document.head.append(icon);
}

async function open(url) {
  if (/^https?:/.test(url)) {
    // 履歴に代替ページを残さない。残すと「戻る」で代替ページに戻り、また元のページが開く。
    location.replace(url);
    return;
  }
  try {
    // chrome: と file: は、ページからは移動できない。
    const tab = await chrome.tabs.getCurrent();
    await chrome.tabs.update(tab.id, { url });
  } catch (error) {
    message.textContent = url.startsWith("file:") ? msg("fileBlocked") : msg("openFailed", error.message);
  }
}
