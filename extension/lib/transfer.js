// 構成のエクスポートとインポート。文言のほかは Chrome API を呼ばない純粋関数だけを置く。

import { addGroup, COLORS, isBuiltInGroup, isCloseHours, isSuspendMinutes, normalizeUrl, PINNED_GROUP_ID, UNGROUPED_GROUP_ID } from "./config.js";
import { msg } from "./i18n.js";

const VERSION = 1;

/** エクスポートする形にする。内部 ID は含めない。 */
export function exportConfig(config) {
  const toPins = ({ pins }) => pins.map(({ title, url, keepAwake }) => ({ title, url, keepAwake }));
  const pinsOf = (id) => toPins(config.groups.find((g) => g.id === id));
  return {
    version: VERSION,
    settings: { ...config.settings },
    pinnedTabs: pinsOf(PINNED_GROUP_ID),
    groups: config.groups
      .filter((g) => !isBuiltInGroup(g.id))
      .map((g) => ({ title: g.title, color: g.color, collapsed: g.collapsed, pins: toPins(g) })),
    ungroupedPins: pinsOf(UNGROUPED_GROUP_ID),
  };
}

/** 条件を満たさなければ、場所と、key の文を示して断る。 */
function check(condition, where, key, ...values) {
  if (!condition) throw new Error(`${where}: ${msg(key, ...values)}`);
}

function readObject(value, where, keys) {
  check(typeof value === "object" && value !== null && !Array.isArray(value), where, "importNotObject");
  const unknown = Object.keys(value).find((key) => !keys.includes(key));
  check(unknown === undefined, where, "importUnknownKey", unknown);
  return value;
}

function readList(value, where, readItem) {
  check(Array.isArray(value), where, "importNotList");
  return value.map((item, i) => readItem(item, `${where} #${i + 1}`));
}

function readBoolean(value, where) {
  check(typeof value === "boolean", where, "importNotBoolean");
  return value;
}

function readPin(value, where) {
  const { title, url, keepAwake = false } = readObject(value, where, ["title", "url", "keepAwake"]);
  const normalized = typeof url === "string" ? normalizeUrl(url) : null;
  check(normalized, where, "importBadUrl", url ?? msg("importNoUrl"));
  check(title === undefined || typeof title === "string", where, "importTitleNotText");
  return {
    title: title?.replace(/\s+/g, " ").trim() || normalized,
    url: normalized,
    keepAwake: readBoolean(keepAwake, `${where} > keepAwake`),
  };
}

function readGroup(value, where) {
  const keys = ["title", "color", "collapsed", "pins"];
  const { title = "", color = "grey", collapsed = false, pins = [] } = readObject(value, where, keys);
  check(typeof title === "string", where, "importTitleNotText");
  check(COLORS.includes(color), where, "importBadColor", color, COLORS.join(msg("separator")));
  return {
    title,
    color,
    collapsed: readBoolean(collapsed, `${where} > collapsed`),
    pins: readList(pins, `${where} > pins`, readPin),
  };
}

/**
 * エクスポートされた JSON を読み、ID の無い構成にして返す。1 つでも不正なら、場所と理由の付いた Error を投げる。
 * 手で編集しやすいよう、version、url 以外は省略できる。ピンの無いグループは取り除く。
 */
export function parseImport(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(msg("importNotJson", error.message), { cause: error });
  }
  const keys = ["version", "settings", "pinnedTabs", "groups", "ungroupedPins"];
  const { version, settings = {}, pinnedTabs = [], groups = [], ungroupedPins = [] } = readObject(data, msg("importWholeFile"), keys);
  check(version === VERSION, "version", "importBadVersion", VERSION);
  const { suspendAfterMinutes, closeAfterHours } = readObject(settings, "settings", ["suspendAfterMinutes", "closeAfterHours"]);
  check(suspendAfterMinutes === undefined || isSuspendMinutes(suspendAfterMinutes), "settings > suspendAfterMinutes", "invalidMinutes");
  check(closeAfterHours === undefined || isCloseHours(closeAfterHours), "settings > closeAfterHours", "importBadHours");
  return {
    settings,
    groups: [
      { id: PINNED_GROUP_ID, pins: readList(pinnedTabs, "pinnedTabs", readPin) },
      ...readList(groups, "groups", readGroup).filter((g) => g.pins.length > 0),
      { id: UNGROUPED_GROUP_ID, pins: readList(ungroupedPins, "ungroupedPins", readPin) },
    ],
  };
}

/** 同じ場所とみなせるグループか。固定グループどうしは、名前で比べる。 */
const isSameGroup = (a, b) => (isBuiltInGroup(a.id) || isBuiltInGroup(b.id) ? a.id === b.id : a.title === b.title);

/**
 * 今の構成を、読み込んだものに置き換えた構成を返す。
 * URL が同じピンは ID を引き継ぐので、開いているタブもそのまま使われる。
 */
export function replaceConfig(config, imported, newId = () => crypto.randomUUID()) {
  const rest = config.groups.flatMap((group) => group.pins.map((pin) => ({ group, pin })));
  const former = new Map();
  // 同じ URL のピンが複数あれば、同じグループのものから先に対応付ける。
  for (const matches of [isSameGroup, () => true]) {
    for (const group of imported.groups) {
      for (const pin of group.pins) {
        const i = former.has(pin) ? -1 : rest.findIndex((r) => r.pin.url === pin.url && matches(r.group, group));
        if (i !== -1) former.set(pin, rest.splice(i, 1)[0]);
      }
    }
  }

  // グループも、名前が同じものか、引き継ぐピンが入っていたものを使い続ける。
  const ids = new Map();
  const canUse = (g) => !isBuiltInGroup(g.id) && ![...ids.values()].includes(g.id);
  const fixed = imported.groups.filter((g) => !isBuiltInGroup(g.id));
  for (const findFormer of [
    (group) => config.groups.find((g) => canUse(g) && g.title === group.title),
    (group) => group.pins.map((pin) => former.get(pin)?.group).find((g) => g && canUse(g)),
  ]) {
    for (const group of fixed) {
      const id = ids.has(group) ? null : findFormer(group)?.id;
      if (id) ids.set(group, id);
    }
  }

  const toPins = (group) => group.pins.map((pin) => ({ id: former.get(pin)?.pin.id ?? newId(), ...pin }));
  return {
    ...config,
    settings: { ...config.settings, ...imported.settings },
    groups: imported.groups.map((group) =>
      isBuiltInGroup(group.id)
        ? { ...config.groups.find((g) => g.id === group.id), pins: toPins(group) }
        : { id: ids.get(group) ?? newId(), ...group, pins: toPins(group) },
    ),
  };
}

/**
 * 今の構成に、読み込んだピンを加えた構成を返す。設定は変えない。
 * 同じ名前の固定グループがあれば、その末尾に加える。そこに同じ URL のピンがあれば加えない。
 */
export function addToConfig(config, imported, newId = () => crypto.randomUUID()) {
  const next = structuredClone(config);
  for (const group of imported.groups) {
    const to = next.groups.find((g) => isSameGroup(g, group));
    const pins = group.pins
      .filter((pin) => !to?.pins.some((p) => p.url === pin.url))
      .map((pin) => ({ id: newId(), ...pin }));
    if (pins.length === 0) continue;
    if (to) to.pins.push(...pins);
    else addGroup(next, { id: newId(), ...group, pins });
  }
  return next;
}

/** 2 つの構成を比べ、加わったピン、無くなったピン、両方にあるピンを返す。 */
export function comparePins(before, after) {
  const [old, now] = [before, after].map((config) => config.groups.flatMap((g) => g.pins));
  const has = (pins, { id }) => pins.some((p) => p.id === id);
  return {
    added: now.filter((pin) => !has(old, pin)),
    removed: old.filter((pin) => !has(now, pin)),
    kept: now.filter((pin) => has(old, pin)),
  };
}
