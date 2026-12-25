// 手動確認用。拡張を読み込んだ Chrome for Testing を、使い捨てのプロファイルで画面に表示する。
// 固定グループを 2 つ登録した状態で始まる。終了した後、続きから起動し直すこともできる。

import { once } from "node:events";
import { createInterface } from "node:readline/promises";
import { launch, openFixedGroup, startSite } from "./chrome.js";

const site = await startSite();
let chrome = await launch({ headless: false, urls: [`${site.origin}/通常タブ`] });
await openFixedGroup(chrome, "3 つのピン", ["a", "b", "c"].map((name) => `${site.origin}/${name}`));
await openFixedGroup(chrome, "1 つだけ", [`${site.origin}/solo`]);
console.log(`Chrome for Testing を開きました。
- 拡張のアイコンは、ツールバーのパズルのピースの中にあります。ピン留めすると常に表示されます。
- Chrome を終了すると、このターミナルで、続きから起動し直すか、やめるかを選べます。`);

const terminal = createInterface({ input: process.stdin, output: process.stdout });
const closed = once(terminal, "close").then(() => "q");
for (;;) {
  await chrome.exited;
  const question = terminal.question("Enter: 続きから起動し直す / q と Enter: やめる（ログインなどの記録も消える） > ");
  if ((await Promise.race([question, closed])).trim() === "q") break;
  chrome = await launch({ headless: false, args: ["--restore-last-session"], urls: [], profile: chrome.profile });
}
terminal.close();
await chrome.close();
site.close();
