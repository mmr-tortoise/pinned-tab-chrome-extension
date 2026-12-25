// 切り替え一覧のアイコンの列。一覧を出しているページの中に、拡張の枠として読み込まれる。

const [tab, urls] = await Promise.all([chrome.tabs.getCurrent(), chrome.runtime.sendMessage({ type: "switcherIcons" })]);
const images = urls.map((pageUrl) =>
  Object.assign(new Image(), { src: `/_favicon/?${new URLSearchParams({ pageUrl, size: "32" })}`, alt: "" }),
);
document.body.append(...images);
await Promise.allSettled(images.map((image) => image.decode()));
// 描いている間に一覧が閉じられていれば、受け取る相手がいない。
if (urls.length > 0) await chrome.tabs.sendMessage(tab.id, { type: "switcherIconsReady" }).catch(() => {});

// 型検査に、import の無いこのファイルもモジュールだと伝える。
export {};
