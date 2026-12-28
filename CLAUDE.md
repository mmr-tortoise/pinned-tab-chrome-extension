# CLAUDE.md

Chrome のタブグループ、固定タブ、区切りより上のタブを、閉じても残り、メモリを食わない「ピン」として扱う拡張機能（Manifest V3）。

仕様は [docs/design.md](docs/design.md)、用語は [GLOSSARY.md](GLOSSARY.md) にある。実装の前に読むこと。仕様を変えるときは、設計書も同じ変更に含める。

**現状:** 設計書 12 章のすべてを実装済み。使い方と制限は [README.md](README.md)（英語）と [README.ja.md](README.ja.md)（日本語）にあり、画面や動きを変えたら両方を直す。拡張を無効化、削除すると、休止中のピンのタブは閉じられるか、開けなくなる。先に設定ページで元のページへ戻す。

- 静的解析: 初回だけ `npm install`、以後は `npm run lint`（oxlint）と `npm run typecheck`（JavaScript のまま型検査）
- 単体テスト: `npm test`
- E2E テスト: 初回だけ `npm run e2e:install`（Chrome for Testing を `.chrome-for-testing/` に取得）、以後は `npm run e2e`。Linux では `E2E_LANG=en` か `ja` で表示言語を選べる
- 手動確認: `npm run try`（使い捨てのプロファイルで Chrome for Testing を開く。終了した後、続きから起動し直せる）
- リリース: `manifest.json` の `version` を上げ、同じ番号のタグ（`v1.0.0`）をプッシュすると、GitHub Actions が zip を Releases に置く。手元では `npm run package`。ストアへは手で上げ、文章は [docs/store/listing.md](docs/store/listing.md) を使う
- Chrome への読み込み: `chrome://extensions` でデベロッパーモードをオンにし、`extension/` を読み込む

## 守ること

- **外部へ通信しない。** `fetch` などの通信、外部の CDN やフォント、解析ツールを入れない。CSP の `connect-src 'none'` を緩めない。
- **`storage.sync` を使わない。** Chrome の同期で外部に出るため、`storage.local` と `storage.session` だけを使う。
- **権限を増やさない。** `tabs`、`tabGroups`、`storage`、`alarms`、`favicon`、`contextMenus`、`activeTab`、`scripting` のみ。`host_permissions` と content script は使わない。増やす必要が出たら、先にユーザーに確認する。
- **ページの中身を読まない。** `activeTab` と `scripting` は、切り替え一覧（`lib/switcher.js`）をキーが押されたページに重ねるためだけに使う。ほかのタブの題名や URL を、ページから読めるところに置かない。
- **作業中のタブを遷移させない。** `tabs.update` で URL を変えてよいのは、ピンと、拡張が作った代替ページや区切りだけ。
- **扱う情報を変えたら、[PRIVACY.md](PRIVACY.md) とストアの申告も直す。** 食い違うと、ストアから外されることがある。
- **実行時の依存ライブラリとビルド工程を入れない。** 素の JavaScript（ES Modules）で書く。`npm run package` も、`key` を除いて zip にするだけ。`package.json` の `devDependencies` は検査用で、`extension/` から読み込まない。
- スペース管理や、切り替え一覧のほかの独自のタブ一覧など、設計書の「やらないこと」を足さない。

## Chrome の挙動で間違えやすい点

Chrome 159 で実際に確認したもの。

- 作った直後のタブを `tabs.discard()` すると、URL を失った空のタブになる。代替ページの読み込み完了と、題名、アイコンが揃うのを待つ。
- `tabs.discard()` でタブ ID が変わることがある（Chrome の内部設定しだい）。`tabs.onReplaced` が届く場合と、`onUpdated` の `discarded` だけの場合の両方に対応する。
- 起動中のピンを `tabs.update` で代替ページへ移すと、離脱の確認で止まり、裏のタブが前面に出ることがある。自動休止では置き換えず、そのまま休止する。
- 使い終わった直後や、起きた直後のタブを `tabs.discard()` すると、書きかけの内容が消える。Chrome が記録するまで 1 秒近くかかるので、5 秒空ける（`idle.js` の `SETTLE_MS`）。
- グループ ID とタブ ID は再起動で変わる。保存データのキーにしない。
- 利用者のページを `tabs.remove()` すると、離脱の確認に答えるまで終わらないことがある。`run` の中で待つと、拡張のほかの処理が止まる。
- タブを閉じると、`onRemoved` の直前に「グループから外れた」イベントが届く。`onUpdated` のタブの `index` が -1 なら閉じる途中、0 以上ならグループの外への移動。
- 並びの取り込みの最中にタブが閉じられると、`onRemoved` の処理より先に、`fillPins` がピンを作り直す。閉じたときの処理でピンだったと分かるよう、`session.refilled` に残す。
- 固定タブも、区切りより上のタブも、`groupId` は -1 のまま。`withAreas` で番号を付け替え、グループと同じ処理に通す。位置や所属を調べるときは、これを通すのを忘れない。
- 区切りが無いまま並びを読むと、グループなしのピンがすべて外されたように見える。`repairDivider` で直してから読む。
- 固定を解除したタブは、区切りより上に移る。登録を外す操作なので、グループなしのピンにはしない。
- ピンを閉じると Chrome が隣のタブを一瞬選び、休止中のピンを起こすことがある。
- 起動時に復元された代替ページは、読み込み直してから休止しないと題名が戻らない。
- `Cmd+Shift+T` でウィンドウごと復元されたタブは、`url` が空で `pendingUrl` に URL が入り、`openerTabId` も付く。1 つだけ復元したタブとは違う。
- `action.openPopup()` は前面のウィンドウにしか開けず、`windows.update` で前面に出した直後は失敗する。開けるまで少し待って試す。
- メニューの文の `&` は、記号とみなされて消える。Chrome が拡張の名前で作るサブメニューも同じなので、`&&` にした名前で自分で作る（`background.js` の `menuItems`）。
- Chrome が更新された後の起動では、`onStartup` と `onInstalled`（`chrome_update`）が続けて届く。両方で同じものを作ったり直したりすると重なる（`background.js` の `buildMenu`）。
- タブの右クリックメニューの項目（`contextMenus` の `tab`）は、選ばれるまでどのタブか分からない。ピンにだけ出すことはできない。
- `commands` の `suggested_key` に Chrome が使っているキーを書いても、何も言わずに無視される。割り当ては拡張から変えられず、利用者が `chrome://extensions/shortcuts` で変える。
- `suggested_key` の `Ctrl` は、macOS では `Cmd` になる。macOS でも Ctrl にするには、`mac` に `MacCtrl` と書く。
- `Cmd` と `Option`（ほかの OS では `Ctrl` と `Alt`）を組み合わせたキーと、`Enter` は、拡張のショートカットに割り当てられない。
- `Ctrl+Tab` は Chrome の割り当て画面では入力できない。拡張機能の管理画面で `developerPrivate.updateExtensionCommand` を呼ぶと割り当てられる。
- `scripting.executeScript` は、拡張自身のページ（設定ページなど）には使えない。そのページに頼んで、自分で実行させる。
- `activeTab` は、本物のキーやメニューの操作でだけもらえる。テストで `onCommand` を起こしてももらえないので、E2E では `launch` の `hosts` で代わりの権限を足す。
- ポップアップは出るまで約 0.3 秒かかり、macOS ではキーを離したことを受け取れない。押している間だけ出す画面には使えない（Linux では動くので、気づきにくい）。
- ページで `pointerdown` を打ち消すと、その後の `mousedown` と `mouseup` は届かない。
- 開いた直後のポップアップで `navigator.clipboard` を使うと失敗する。`copy` イベントと `document.execCommand("copy")` なら、権限なしで書き込める。
- `runtime.getContexts` で開いているポップアップを探すとき、`windowIds` で絞ると見つからない。ポップアップの `windowId` は -1 になる。
- Service Worker は随時停止する。状態をグローバル変数だけに置かず、`storage.session` に保存する。
- ピンのリンクから開いたタブは、まずピンの隣（グループの中や、区切りより上）に作られる。`onCreated` の処理が済むまで、ドラッグで入れられたタブと見分けられない（`background.js` の `arriving`）。
- タブのイベントは続けて届く。状態を読み書きする処理と休止は、`background.js` の `run` で 1 件ずつ順番に実行する。
- 続けて閉じられると、処理の途中でグループが消えたり位置がずれたりする。取得した情報が古い前提で書く。

## テスト

- 照合と構成の検証は、Chrome API を呼ばない純粋関数にして `node:test` で確認する。文言の取り出し（`i18n.js` の `msg`）だけは例外で、テストでは `test/messages.js` に代える。
- 画面の文言をテストに直接書かない。`chrome.msg("名前")` で、動いている Chrome の言語の文を取り出す。
- 画面を出さない Chrome に、起動時に開くページを 2 つ以上渡すと終了する。macOS で言語を指定する引数も、ページとみなされて同じことになる。
- テスト用の Chrome は、画面を出さない場合も必ず `--mute-audio` を付けて起動する。付けないと音が鳴る。
- テストで、本物のクリップボードを書き換えない。`copy` のイベントだけを起こして確かめる。
- 休止や起動時の動作は、Chrome for Testing で確認する。通常の Chrome は `--load-extension` を受け付けない。
- 「読み込まれていない」ことは見た目で判断せず、ローカルサーバーへのリクエスト数で確かめる。
- テストには使い捨てのプロファイルを使い、普段の Chrome のプロファイルに触れない。
- テスト用の Chrome で実サイトにログインする手動確認を頼まない。Cookie は手元のサーバーで確かめる。

## 書き方

- ドキュメントとコメントは日本語。README だけは英語（`README.md`）と日本語（`README.ja.md`）の両方を書く。
- 画面の文言は `extension/_locales` の `en` と `ja` の両方に書き、コードには直接書かない。英語の用語は [GLOSSARY.md](GLOSSARY.md) に合わせる。
- コードの識別子と、`console` に出す記録は英語。
