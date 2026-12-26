// 画面の文言。本文は _locales の messages.json にあり、Chrome の表示言語のもの（無ければ英語）が使われる。

import { PINNED_GROUP_ID, UNGROUPED_GROUP_ID } from "./config.js";

/** key の文を返す。文の中の $1、$2 は、values に置き換わる。 */
export const msg = (key, ...values) => chrome.i18n.getMessage(key, values.map(String));

/** 件数を含む文を返す。$1 が件数になる。英語は 1 件のときだけ形が変わるので、名前に One の付いた文を使う。 */
export const plural = (key, count, ...values) => msg(count === 1 ? `${key}One` : key, count, ...values);

const BUILT_IN_NAMES = { [PINNED_GROUP_ID]: "pinnedTabs", [UNGROUPED_GROUP_ID]: "ungrouped" };

/** グループの名前。固定タブとグループなしの名前は、構成には保存せず、表示言語に合わせる。 */
export const groupName = ({ id, title }) => (id in BUILT_IN_NAMES ? msg(BUILT_IN_NAMES[id]) : title || msg("unnamedGroup"));

/** url を開けなかったときに伝える文。 */
export const openFailure = (url, error) => (url.startsWith("file:") ? msg("fileBlocked") : msg("openFailed", error.message));

/** HTML の data-msg と data-placeholder に書いた文を入れる。 */
export function localizePage() {
  document.documentElement.lang = msg("lang");
  /** @type {NodeListOf<HTMLElement>} */
  const nodes = document.querySelectorAll("[data-msg]");
  for (const node of nodes) node.textContent = msg(node.dataset.msg);
  /** @type {NodeListOf<HTMLInputElement>} */
  const inputs = document.querySelectorAll("[data-placeholder]");
  for (const input of inputs) input.placeholder = msg(input.dataset.placeholder);
}
