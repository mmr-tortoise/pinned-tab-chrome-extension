# Chrome ウェブストアの掲載内容

[公開中のページ](https://chromewebstore.google.com/detail/pinned-tabs-groups/mfmphflpfellblbjengclbbmpdlmendc)のために、開発者向けの管理画面に貼り付ける文章の控え。画面や動き、権限を変えたら、ここも直して管理画面に反映する。

## パッケージ

`npm run package` で作った zip、または GitHub の Releases にある zip を上げる。名前と短い説明は、zip の中の `_locales` から読み込まれる。

## ストアの掲載情報

検索の言葉を登録する欄は無いので、Arc と Dia の名前は、短い説明（`_locales` の `extDescription`）と長い説明の文の中に書く。公式の製品や公認だと誤解させないように、「〜のような」「着想を得た」と書き、関係がないことも明記する。同じ名前を 5 回以上は書かない（同じ言葉の不自然な繰り返しは、ストアの規約違反になる）。

管理画面の項目と、入れるもの。言語ごとの項目は、画面の上で言語を切り替えて入れる。

| 項目 | 入れるもの |
|---|---|
| 商品の詳細 > 説明 | 下の「説明（英語）」と「説明（日本語）」を、それぞれの言語に入れる（16,000 文字以内） |
| カテゴリ | ワークフローとプランニング（Workflow & Planning） |
| ショップアイコン（128×128） | `extension/icons/128.png` |
| ローカライズ版アセット > 動画 | 無し（任意） |
| ローカライズ版アセット > スクリーンショット（1280×800） | 日本語に `screenshots/ja-*.png` の 5 枚。英語は空のままにする |
| 全言語向けアセット > 動画 | 無し（任意） |
| 全言語向けアセット > スクリーンショット（1280×800） | `screenshots/en-*.png` の 5 枚 |
| プロモーション タイル（小）（440×280） | `promo-small.png`。元の絵は `promo-small.svg` |
| マーキー プロモーション タイル（1400×560） | 無し（任意） |
| 追加フィールド > 公式 URL | 無し。Google Search Console で所有を確認したサイトだけを選べる。GitHub のページは選べない |
| 追加フィールド > ホームページ URL | https://github.com/mmr-tortoise/pinned-tab-chrome-extension |
| 追加フィールド > サポート URL | https://github.com/mmr-tortoise/pinned-tab-chrome-extension/issues |
| 追加フィールド > 成人向けコンテンツ | オフ |

ストアは、言語ごとの画像の後に、全言語向けの画像を並べる。英語の画像を両方に入れると、英語のページで同じ画像が 2 回出る。

### 説明（英語）

```text
Arc- and Dia-style pinned tabs for Chrome.

Give the sites you use every day a reserved seat in your browser, apart from your temporary tabs. They stay put like bookmarks, and you work in them like tabs. The best of both.

WHAT YOU GET
• They don't disappear when you close them
Press Cmd+W or Ctrl+W and the tab stays in its place. Select it again to go right back to the page you pinned.
• They don't mix with temporary tabs
Pinned tabs stay together above a divider, and everything else opens below it. When you're done, close everything below in one go.
• Keep as many as you like
Tabs you haven't used for 30 minutes are suspended to free up memory. You can change the time or turn it off.
• Light startup
When Chrome starts, pinned tabs don't load. Only the ones you select do.
• It's still the Chrome you know
Works with tab groups, Chrome's own pinned tabs, and tabs outside groups, in vertical or horizontal tabs.
• Keyboard shortcuts
Set up some of the shortcuts you know from Arc and Dia. Close all regular tabs with Cmd+Shift+K or Ctrl+Shift+K. Hold Ctrl and press Q to switch between your loaded tabs, most recently used first (you can change it to Ctrl+Tab by following the steps in Settings). You can also set keys to pin a tab and to copy its URL.
• Take your setup with you
Export your pins and settings to a JSON file and import it on another computer.

HOW TO START
1. Right-click a tab and choose "Pinned Tabs & Groups".
2. Choose "Add to pins / Remove from pins" or "Add to new pinned group…".
3. Click the toolbar icon to see all your pins.

PRIVACY
The extension makes no network requests of its own. Your pins and settings stay in your Chrome, and it does not read the contents of web pages.

BEFORE YOU REMOVE THE EXTENSION
Open Settings, export your pins, and click "Restore all pinned pages" first. Otherwise, the tabs of suspended pins will close or stop opening.

GOOD TO KNOW
• Switching between profiles is not supported yet. Each Chrome profile has its own pins.
• Pins live in one window.
• Chrome asks for confirmation when you close one of its own pinned tabs, so those need the shortcut twice.
• Not available in Incognito windows.

This is an independent project. It is inspired by Arc and Dia, but not affiliated with or endorsed by their maker, The Browser Company.

The source code is on GitHub under the MIT License.
```

### 説明（日本語）

```text
よく使うサイトを、一時的なタブとは別に、いつも同じ場所に置いておける Chrome 拡張機能です。
ブックマークのようになくならず、タブのようにすぐ作業を再開できる。そんな使い勝手を Chrome に加えます。

■ できること
- 閉じても消えない
Cmd+W や Ctrl+W で閉じても、タブは同じ場所に残ります。もう一度クリックすれば、登録したページがすぐ開きます。
- 一時的なタブと混ざらない
固定したタブは区切り線の上にまとまり、調べものなどで開いたタブはその下に並びます。作業が終わったら、下のタブだけをまとめて閉じられます。
- たくさん置いても重くならない
30分使わなかったタブは自動で休止し、メモリを解放します。休止までの時間は変更でき、オフにすることも可能です。
- 起動が軽い
Chrome を起動した直後は、固定したタブを自動では読み込みません。選んだタブだけを読み込むため軽快です。
- いつもの Chrome のまま使える
タブグループ、Chrome 標準の固定タブ、グループに入れていないタブのいずれにも対応しています。縦タブ・横タブのどちらのレイアウトでも使えます。
- キーボード操作に対応
Arc や Dia でおなじみのショートカットキーの一部を設定できます。Cmd+Shift+K や Ctrl+Shift+K で、一時的なタブをまとめて閉じられます。Ctrl を押しながら Q を押すと、起動中のタブを最近使った順に切り替えられます（設定ページの手順で Ctrl+Tab にも変更可能）。タブの固定や URL コピーへのショートカット割り当ても可能です。
- 設定を持ち運べる
登録したタブと設定を JSON ファイルに書き出せるため、別のパソコンへの移行も簡単です。

■ 使い方
1. タブを右クリックして「Pinned Tabs & Groups」を開きます。
2. 「ピンにする / 登録を外す」または「新しい固定グループに入れる…」を選びます。
3. ツールバーのアイコンをクリックすると、登録したタブの一覧が開きます。

■ プライバシー
外部との通信は一切行いません。登録したタブや設定は、お使いの Chrome 内にのみ保存されます。また、ページの内容を読み取ることもありません。

■ アンインストールする前に
先に「設定」からデータをエクスポートし、「代替ページをすべて元のページに戻す」を実行してください。そのまま削除すると、休止中のタブが閉じられたり、開けなくなったりすることがあります。

■ ご利用にあたって
- プロファイル間での同期・切り替えにはまだ対応しておらず、登録したタブはプロファイルごとに独立して管理されます。
- 固定したタブを置けるウィンドウは1つだけです。
- Chrome 標準の固定タブは、閉じる際に確認ダイアログが表示されるため、ショートカットを2回押す必要があります。
- シークレットウィンドウでは利用できません。

※本拡張機能は個人開発によるものです。Arc および Dia に着想を得ていますが、開発元の The Browser Company とは無関係です。
※ソースコードは GitHub で公開しています（MIT ライセンス）。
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
| `alarms` | `Checks once a minute for pins that have not been used for the time the user set, so that they can be suspended, and, if the user turns it on, for regular tabs that have not been viewed for the time the user set, so that they can be closed.` |
| `favicon` | `Shows each site's icon on the tab of a suspended pin, using Chrome's local favicon cache, so that no request is sent to the site.` |
| `contextMenus` | `Adds items to the right-click menu of tabs to pin or unpin a tab or group and to edit a pin.` |
| `activeTab` | `When the user presses the shortcut to switch between recently used tabs, gives access to the current page only, so that the list of tabs can be shown on top of it. The page's contents are not read.` |
| `scripting` | `Shows the list of recently used tabs on top of the current page while the user holds the shortcut. The script is part of the package. It only draws the list and handles the keys and clicks used to choose a tab.` |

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
