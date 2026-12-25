# Chrome ウェブストアの掲載内容

開発者向けの管理画面に貼り付ける文章の控え。画面や動き、権限を変えたら、ここも直して管理画面に反映する。

## パッケージ

`npm run package` で作った zip、または GitHub の Releases にある zip を上げる。名前と短い説明は、zip の中の `_locales` から読み込まれる。

## ストアの掲載情報

Arc と Dia の名前は、長い説明にだけ書く。検索の言葉を登録する欄は無い。拡張の名前と短い説明には入れず、長い説明でも同じ名前を 5 回以上は書かない（ストアの決まりで、似た製品の名前を短い説明に出すことや、同じ言葉の繰り返しは避けるため）。

- **カテゴリ:** ワークフローとプランニング（Workflow & Planning）
- **言語ごとの画像:** `screenshots/` の `en-*.png` を英語に、`ja-*.png` を日本語に載せる（1280×800）
- **アイコン:** `extension/icons/128.png`
- **ホームページの URL:** https://github.com/mmr-tortoise/pinned-tab-chrome-extension
- **サポートの URL:** https://github.com/mmr-tortoise/pinned-tab-chrome-extension/issues

### 説明（英語）

```text
Keep the sites you use every day in one place, without keeping them all in memory.

Pinned Tabs & Groups turns tabs into pins. Close a pin and it stays where it is, suspended. Click it and the page opens again.

INSPIRED BY ARC AND DIA
If you like how pinned tabs work in the Arc and Dia browsers, this extension brings that way of working to Chrome:
• Pins stay together at the top, above a divider. Regular tabs go below it
• Closing a pin puts it to sleep instead of removing it. Select it to go back to the page you pinned
• When you're done, clear away all regular tabs at once and keep your pins
Switching between profiles is not supported yet. Each Chrome profile has its own pins.

WHAT IT DOES
• Pins survive closing: Cmd+W or Ctrl+W suspends a pin instead of losing it
• Frees up memory: pins you haven't used for 30 minutes are suspended automatically. You can change the time or turn it off
• Quiet startup: when Chrome starts, pins stay suspended and load nothing until you click them
• Works with Chrome's own tab strip: use tab groups, pinned tabs, or plain tabs above a divider, in horizontal or vertical tabs
• Back up and move: export your pins and settings to a JSON file, edit it if you like, and import it again

HOW TO START
1. Right-click a tab and choose "Pinned Tabs & Groups"
2. Choose "Add to pins / Remove from pins", or "Add to new pinned group…"
3. Click the toolbar icon to see all your pins

PRIVACY
The extension makes no network requests of its own. Your pins and settings stay in your Chrome, and it does not read the contents of web pages.

BEFORE YOU REMOVE THE EXTENSION
Suspended pins show a page provided by the extension, so their tabs close or stop opening once it is gone. Open Settings, export your pins, and click "Restore all pinned pages" first.

GOOD TO KNOW
• Pins live in one window
• Chrome asks for confirmation when you close one of its own pinned tabs, so those need the shortcut twice
• Not available in Incognito windows

This is an independent project. It is not affiliated with or endorsed by The Browser Company, the maker of Arc and Dia.

The source code is on GitHub under the MIT License.
```

### 説明（日本語）

```text
毎日使うサイトを決まった場所に置いておけます。使っていない間は、メモリを空けます。

「Pinned Tabs & Groups」は、タブを「ピン」にする拡張機能です。ピンは、閉じても休止した状態で同じ場所に残り、クリックすると元のページが開きます。

Arc と Dia に着想を得ました
Arc や Dia ブラウザの Pinned Tab のような使い方を、Chrome でできるようにします。
• ピンは区切りより上にまとまり、通常のタブはその下に並びます
• ピンは閉じても消えずに休止し、選ぶとピンにしたページに戻ります
• 用が済んだら、ピンを残して通常のタブだけを一度に片付けられます
プロファイルの切り替えには、まだ対応していません。ピンは Chrome のプロファイルごとに別々です。

できること
• 閉じても残る: Cmd+W や Ctrl+W で閉じても、ピンは消えずに休止します
• メモリを空ける: 30 分使わなかったピンは、自動で休止します。時間は変えられ、オフにもできます
• 起動が静か: Chrome を起動しても、クリックするまで読み込みません
• Chrome のタブのまま使える: タブグループ、固定タブ、区切りより上のタブのどれでもピンにできます。縦のタブにも対応しています
• 控えと引っ越し: ピンと設定を JSON ファイルに書き出し、編集して読み込み直せます

はじめ方
1. タブを右クリックして「Pinned Tabs & Groups」を選びます
2. 「ピンにする / 登録を外す」か「新しい固定グループに入れる…」を選びます
3. ツールバーのアイコンを押すと、ピンの一覧が出ます

プライバシー
拡張機能が外部と通信することはありません。ピンと設定はお使いの Chrome の中にだけ保存し、ページの中身は読み取りません。

削除する前に
休止中のピンは、拡張機能が用意したページを表示しています。そのまま削除すると、タブは閉じられるか、開けなくなります。先に「設定」でエクスポートし、「代替ページをすべて元のページに戻す」を押してください。

知っておくこと
• ピンを置けるウィンドウは 1 つです
• Chrome の固定タブは、閉じるときに Chrome が確認を出すので、ショートカットを 2 回押します
• シークレットウィンドウでは使えません

個人が作った拡張機能です。Arc と Dia を開発する The Browser Company とは関係がなく、承認も受けていません。

ソースコードは GitHub で公開しています（MIT ライセンス）。
```

## プライバシーへの取り組み

審査をする人が読むので、英語で書く。

**単一用途（Single purpose）**

```text
Keep the tabs a user chooses in place as pins: a pin stays in the tab strip when it is closed, is suspended while it is not in use, and opens its page again when it is selected.
```

**権限が必要な理由（Permission justification）**

| 権限 | 入力する文 |
|---|---|
| `tabs` | `Reads the URL and title of tabs to register the ones the user pins, to tell pins from regular tabs, and to reopen the right page after a pin is closed or Chrome restarts.` |
| `tabGroups` | `Creates the tab groups that hold the user's pins, keeps their names, colors, and positions, and detects which tabs are in them.` |
| `storage` | `Saves the user's pins and settings on the user's computer. Only storage.local and storage.session are used.` |
| `alarms` | `Checks once a minute for pins that have not been used for the time the user set, so that they can be suspended.` |
| `favicon` | `Shows each site's icon on the tab of a suspended pin, using Chrome's local favicon cache, so that no request is sent to the site.` |
| `contextMenus` | `Adds items to the right-click menu of tabs to pin or unpin a tab or group and to edit a pin.` |

**リモートコード:** 使用していない（No, I am not using remote code）

**データの使用**

- 集めるデータの種類は「ウェブ履歴（Web history）」を選ぶ。ピンの URL と題名を保存するため。外部へ送らず、手元で扱うだけでも申告が要る。
- 下の 3 つの確認（第三者に販売しない、用途と関係なく使わない、信用力の判断に使わない）は、すべてチェックする。

**プライバシーポリシーの URL**

```text
https://github.com/mmr-tortoise/pinned-tab-chrome-extension/blob/main/PRIVACY.md
```

リポジトリを公開するまでは開けない。審査に出す前に公開しておく。

## 配布

- **公開設定:** 公開
- **地域:** すべての地域
- **料金:** 無料

## テスト手順

```text
No account is needed.
1. Open any website in two or three tabs.
2. Right-click a tab, choose "Pinned Tabs & Groups", then "Add to new pinned group…". Enter a name and press Enter.
3. Close that tab with Cmd+W or Ctrl+W. If Chrome asks about deleting the group, accept. The tab comes back in the same place, suspended.
4. Select the tab. The page opens again.
5. Click the toolbar icon to see the list of pins.
```
