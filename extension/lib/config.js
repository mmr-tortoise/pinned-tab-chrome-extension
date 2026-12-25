// 構成（固定グループとピン）の検証、変換、保存。
// chrome を使うのは loadConfig と saveConfig だけで、ほかは純粋関数。

const NEW_TAB_HOSTS = new Set(["newtab", "new-tab-page"]);

/** Chrome 標準の固定タブの並びを、固定グループと同じように扱うための ID。構成の先頭に必ず 1 つある。 */
export const PINNED_GROUP_ID = "pinned";
/** グループに入っていないピンの並び（区切りより上）の ID。構成の最後に必ず 1 つある。 */
export const UNGROUPED_GROUP_ID = "ungrouped";

/** Chrome のタブグループではなく、拡張がグループに見立てている並びか。 */
export const isBuiltInGroup = (id) => id === PINNED_GROUP_ID || id === UNGROUPED_GROUP_ID;

const builtInGroup = (id, title) => ({ id, title, color: null, collapsed: false, pins: [] });
const pinnedGroup = () => builtInGroup(PINNED_GROUP_ID, "固定タブ");
const ungroupedGroup = () => builtInGroup(UNGROUPED_GROUP_ID, "グループなし");

export const emptyConfig = () => ({
  version: 1,
  settings: { suspendAfterMinutes: 30 },
  groups: [pinnedGroup(), ungroupedGroup()],
});

/** 自動休止までの時間（分）として使える値か。0 は自動で休止しない。 */
export const isSuspendMinutes = (value) => Number.isInteger(value) && value >= 0 && value <= 1440;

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

export async function loadConfig() {
  const { config = emptyConfig() } = await chrome.storage.local.get("config");
  if (!config.groups.some((g) => g.id === PINNED_GROUP_ID)) config.groups.unshift(pinnedGroup());
  if (!config.groups.some((g) => g.id === UNGROUPED_GROUP_ID)) config.groups.push(ungroupedGroup());
  return config;
}

export const saveConfig = (config) => chrome.storage.local.set({ config });
