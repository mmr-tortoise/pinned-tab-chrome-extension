// 自動休止と、見ていない通常タブを自動で閉じるときの対象選び。Chrome API を呼ばない純粋関数だけを置く。
// tabs には、代替ページを除いたタブを渡す。

import { findPin } from "./config.js";
import { normalTabs } from "./layout.js";

/**
 * 使い終わってから休止するまでに、最低限空ける時間。Chrome が入力やスクロール位置を記録するまでに
 * 1 秒近くかかり（実測）、その前に休止すると、書きかけの内容が消える。余裕を見て長めにする。
 */
export const SETTLE_MS = 5000;

/** 休止の対象になるピンのタブか。 */
export function canSuspend(config, session, tab) {
  const pin = findPin(config, session.tabs[tab.id]?.pinId)?.pin;
  return Boolean(pin) && !pin.keepAwake && !tab.active && !tab.audible && !tab.discarded;
}

/**
 * 使われていない時間を session に記録し、休止するピンのタブを返す。定期的に呼ぶ。
 * 表示中や音声の再生中は数えず、終わってから数え直す。
 */
export function pickIdlePins(config, session, tabs, now = Date.now()) {
  const limit = config.settings.suspendAfterMinutes * 60_000;
  return tabs.filter((tab) => {
    const entry = session.tabs[tab.id];
    if (!entry) return false;
    entry.suspended = tab.discarded;
    if (!canSuspend(config, session, tab)) {
      delete entry.idleSince;
      delete entry.suspendSoon;
      return false;
    }
    entry.idleSince ??= now;
    if (tab.pendingUrl) return false;
    const idle = now - entry.idleSince;
    return (entry.suspendSoon && tab.status === "complete" && idle >= SETTLE_MS) || (limit > 0 && idle >= limit);
  });
}

const HOUR_MS = 3_600_000;

/** 見えているか。分割表示では、選ばれていないほうのタブも見えている。 */
const isVisible = (tab, tabs) =>
  tab.active || (tab.splitViewId >= 0 && tabs.some((t) => t.active && t.splitViewId === tab.splitViewId));

const isInUse = (tab, tabs) => tab.audible || isVisible(tab, tabs);

/**
 * 見えているタブと、音が鳴っているタブに、今使っていたと記録する。定期的に呼ぶ。
 * Chrome の lastAccessed は選ばれた時刻なので、それだけで数えると、長く見ていたタブを離れた途端に閉じてしまう。
 */
export function recordUse(session, tabs, now = Date.now()) {
  const entries = tabs.map((tab) => [tab.id, isInUse(tab, tabs) ? now : session.used[tab.id]]);
  session.used = Object.fromEntries(entries.filter(([, time]) => time !== undefined));
}

/** hours 時間のあいだ見ていない通常タブを、古い順に返す。この順に閉じると、新しいものから戻せる。 */
export function pickOldTabs(session, tabs, hours, now = Date.now()) {
  const usedAt = (tab) => Math.max(tab.lastAccessed ?? now, session.used[tab.id] ?? 0);
  return normalTabs(tabs, session)
    .filter((tab) => !isInUse(tab, tabs) && now - usedAt(tab) >= hours * HOUR_MS)
    .sort((a, b) => usedAt(a) - usedAt(b));
}
