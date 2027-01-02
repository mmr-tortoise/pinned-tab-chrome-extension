// 構成（固定グループとピン）の検証、変換、保存。
// chrome を使うのは loadConfig と saveConfig だけで、ほかは純粋関数。

/**
 * @typedef {{ id: string, title: string, url: string, keepAwake: boolean }} Pin
 * @typedef {{ id: string, title: string, color: `${chrome.tabGroups.Color}` | null, collapsed: boolean, pins: Pin[] }} Group
 *   color が null なのは、Chrome のタブグループではない並び（isBuiltInGroup）だけ
 * @typedef {{ suspendAfterMinutes: number, closeAfterHours: number }} Settings
 * @typedef {{ version: 1, settings: Settings, groups: Group[] }} Config
 */

/** Chrome のタブグループで使える色。 */
export const COLORS = /** @type {const} */ (["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"]);

const NEW_TAB_HOSTS = new Set(["newtab", "new-tab-page"]);

/** Chrome 標準の固定タブの並びを、固定グループと同じように扱うための ID。構成の先頭に必ず 1 つある。 */
export const PINNED_GROUP_ID = "pinned";
/** グループに入っていないピンの並び（区切りより上）の ID。構成の最後に必ず 1 つある。 */
export const UNGROUPED_GROUP_ID = "ungrouped";

/** Chrome のタブグループではなく、拡張がグループに見立てている並びか。 */
export const isBuiltInGroup = (id) => id === PINNED_GROUP_ID || id === UNGROUPED_GROUP_ID;

// 名前は保存せず、表示するときに決める（i18n.js の groupName）。
const builtInGroup = (id) => ({ id, title: "", color: null, collapsed: false, pins: [] });
const pinnedGroup = () => builtInGroup(PINNED_GROUP_ID);
const ungroupedGroup = () => builtInGroup(UNGROUPED_GROUP_ID);

/** @returns {Config} */
export const emptyConfig = () => ({
  version: 1,
  settings: { suspendAfterMinutes: 30, closeAfterHours: 0 },
  groups: [pinnedGroup(), ungroupedGroup()],
});

/** 自動休止までの時間（分）として使える値か。0 は自動で休止しない。 */
export const isSuspendMinutes = (value) => Number.isInteger(value) && value >= 0 && value <= 1440;

/** 見ていない通常タブを自動で閉じるまでの時間として使える値か。0 は自動で閉じない。 */
export const isCloseHours = (value) => Number.isInteger(value) && value >= 0 && value <= 720;

/** 元のページとして登録できる URL か。 */
export function isRegistrableUrl(value) {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.protocol === "chrome:") return !NEW_TAB_HOSTS.has(url.hostname);
  return ["http:", "https:", "file:"].includes(url.protocol);
}

/** 入力された URL を整える。https://（手元のサーバーなら http://）は省略できる。登録できなければ null。 */
export function normalizeUrl(input) {
  const value = input.trim();
  // 「localhost:3000」のように、コロンの後が数字ならポート番号とみなす。
  const hasScheme = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(value);
  const isLocal = /^(localhost|127\.0\.0\.1)(?![^:/])/i.test(value);
  const url = hasScheme ? value : `${isLocal ? "http" : "https"}://${value}`;
  return isRegistrableUrl(url) ? new URL(url).href : null;
}

/** タブからピンを作る。 */
export const createPin = (tab, newId = () => crypto.randomUUID()) => ({
  id: newId(),
  title: tab.title || tab.url,
  url: tab.url,
  keepAwake: false,
});

/**
 * 名前が URL のままのピンに付ける、ページの題名。付けなくてよいときと、まだ付けられないときは null。
 * ログイン画面などへ移された後の題名を付けないよう、元のページを表示しているときだけにする。
 */
export function titleForPin(pin, { url, title, status }) {
  if (pin.title !== pin.url || url !== pin.url || status !== "complete") return null;
  // 題名の無いページでは、Chrome が URL の一部を題名として返す。
  const name = (title ?? "").replace(/\s+/g, " ").trim();
  return name && !pin.url.includes(name) ? name : null;
}

/** Chrome のグループとタブから、固定グループを作る。タブは登録できるものだけを渡す。 */
export function createGroup({ title = "", color, collapsed }, tabs, newId = () => crypto.randomUUID()) {
  return {
    id: newId(),
    title,
    color,
    collapsed,
    pins: tabs.map((tab) => createPin(tab, newId)),
  };
}

/** 新しい固定グループの色。見分けやすいよう、使っている固定グループが一番少ない色にする。 */
export function pickColor(config) {
  const uses = (color) => config.groups.filter((g) => g.color === color).length;
  return COLORS.reduce((best, color) => (uses(color) < uses(best) ? color : best));
}

/** 固定グループを、グループなしのピンの並びの直前に加える。 */
export const addGroup = (config, group) => config.groups.splice(-1, 0, group);

export const hasPins = (config) => config.groups.some((g) => g.pins.length > 0);

/** ピンと、それが入っている固定グループを返す。無ければ null。 */
export function findPin(config, pinId) {
  for (const group of config.groups) {
    const pin = group.pins.find((p) => p.id === pinId);
    if (pin) return { group, pin };
  }
  return null;
}

/** @returns {Promise<Config>} */
export async function loadConfig() {
  /** @type {{ config?: Config }} */
  const { config = emptyConfig() } = await chrome.storage.local.get("config");
  // 前の版で保存した構成には、後から増えた設定が無い。
  config.settings = { ...emptyConfig().settings, ...config.settings };
  if (!config.groups.some((g) => g.id === PINNED_GROUP_ID)) config.groups.unshift(pinnedGroup());
  if (!config.groups.some((g) => g.id === UNGROUPED_GROUP_ID)) config.groups.push(ungroupedGroup());
  return config;
}

/** @param {Config} config */
export const saveConfig = (config) => chrome.storage.local.set({ config });
