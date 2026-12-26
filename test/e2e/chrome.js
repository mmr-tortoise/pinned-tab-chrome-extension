// Chrome for Testing の起動と操作。使い捨てのプロファイルを使い、普段の Chrome には触れない。

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { getMessage } from "../messages.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const CHROME_DIR = join(ROOT, ".chrome-for-testing");
const IS_MAC = process.platform === "darwin";
const BINARY = IS_MAC ? "chrome-mac-*/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing" : "chrome-linux*/chrome";
// Ubuntu は、決まった場所に入れた Chrome 以外にサンドボックスを使わせない。開くのは手元のサーバーだけなので切る。
const OS_ARGS = IS_MAC ? ["--use-mock-keychain"] : ["--no-sandbox", "--password-store=basic"];

// Chrome の表示言語（en か ja）。指定しなければ OS の言語になる。macOS の Chrome は、画面を出さないと指定を受け付けない。
const { E2E_LANG } = process.env;
if (IS_MAC && E2E_LANG) throw new Error("macOS では E2E_LANG を指定できません");
const LANG_ARGS = E2E_LANG ? [`--lang=${E2E_LANG}`] : [];

/** manifest.json の key から決まる拡張の ID。 */
const EXTENSION_ID = createHash("sha256")
  .update(Buffer.from(JSON.parse(readFileSync(join(ROOT, "extension/manifest.json"), "utf8")).key, "base64"))
  .digest("hex")
  .slice(0, 32)
  .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
const EXTENSION_URL = `chrome-extension://${EXTENSION_ID}/`;

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function until(check, what, timeout = 4000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`待っても成立しませんでした: ${what}`);
    await sleep(50);
  }
}

/** ピンのサイト役。ページの本体へのリクエストを requests に記録する。/guarded は離脱の確認を出す。 */
export async function startSite() {
  const requests = [];
  const server = http.createServer((req, res) => {
    if (req.url === "/favicon.ico") {
      res.writeHead(200, { "content-type": "image/svg+xml" });
      res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="green"/></svg>');
      return;
    }
    requests.push(req.url);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    const title = req.url.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    res.end(`<!doctype html><title>題名 ${title}</title>
      <a href="/child1" target="_blank">1</a><a href="/child2" target="_blank">2</a><input>
      ${req.url.startsWith("/guarded") ? '<script>addEventListener("beforeunload", (e) => e.preventDefault())</script>' : ""}`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    requests,
    origin: `http://127.0.0.1:${server.address().port}`,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}

class DevTools {
  #socket;
  #id = 0;
  #pending = new Map();

  static async connect(url) {
    const devtools = new DevTools();
    devtools.#socket = new WebSocket(url);
    devtools.#socket.onmessage = ({ data }) => {
      const { id, result, error } = JSON.parse(data);
      const pending = devtools.#pending.get(id);
      if (!pending) return;
      devtools.#pending.delete(id);
      if (error) pending.reject(new Error(error.message));
      else pending.resolve(result);
    };
    await new Promise((resolve, reject) => {
      devtools.#socket.onopen = resolve;
      devtools.#socket.onerror = reject;
    });
    return devtools;
  }

  send(method, params = {}, sessionId) {
    const id = ++this.#id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`応答がありません: ${method} ${params.expression ?? ""}`));
      }, 10000);
      const settle = (done) => (value) => {
        clearTimeout(timer);
        done(value);
      };
      this.#pending.set(id, { resolve: settle(resolve), reject: settle(reject) });
      this.#socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
}

/** hosts のサイトを操作できる権限を足した、拡張の写しを作る。 */
function copyWithHosts(dir, hosts) {
  cpSync(join(ROOT, "extension"), dir, { recursive: true });
  const file = join(dir, "manifest.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), host_permissions: hosts }));
  return dir;
}

/**
 * 拡張を読み込んだ Chrome を起動する。profile を渡すと、quit() した Chrome の続きから始める。
 * hosts は、画面なしでは本物のキーを押せず、キーを押したときだけもらえる権限（activeTab）が無いときの代わり。
 */
export async function launch({ headless = true, args = [], urls = ["about:blank"], profile, hosts } = {}) {
  const [binary] = globSync(BINARY, { cwd: CHROME_DIR });
  if (!binary) throw new Error("Chrome for Testing がありません。npm run e2e:install を実行してください");

  profile ??= mkdtempSync(join(tmpdir(), "pinned-tab-e2e-"));
  const portFile = join(profile, "DevToolsActivePort");
  rmSync(portFile, { force: true });
  const child = spawn(
    join(CHROME_DIR, binary),
    [
      // 画面を出さなくても音は鳴る。テストで利用者を驚かせないよう、必ず消音にする。
      ...(headless ? ["--headless=new", "--mute-audio"] : []),
      `--user-data-dir=${profile}`,
      `--load-extension=${hosts ? copyWithHosts(join(profile, "extension-with-hosts"), hosts) : join(ROOT, "extension")}`,
      "--disable-features=DisableLoadExtensionCommandLineSwitch",
      "--remote-debugging-port=0",
      "--no-first-run",
      "--no-default-browser-check",
      ...OS_ARGS,
      ...LANG_ARGS,
      ...args,
      ...urls,
    ],
    { stdio: "ignore" },
  );
  const exited = new Promise((resolve) => child.on("exit", resolve));

  const port = await until(() => existsSync(portFile) && readFileSync(portFile, "utf8").split("\n")[0], "Chrome の起動", 20000);
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const devtools = await DevTools.connect(webSocketDebuggerUrl);

  const attach = async (match, what) => {
    const target = await until(async () => {
      const { targetInfos } = await devtools.send("Target.getTargets");
      return targetInfos.find(match);
    }, what);
    const { sessionId } = await devtools.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
    return { ...target, sessionId };
  };

  // userGesture を付け、ページの中での click() を、利用者のクリックと同じ扱いにする。
  const evaluate = async (sessionId, fn, params) => {
    const { result, exceptionDetails } = await devtools.send(
      "Runtime.evaluate",
      { expression: `(${fn})(...${JSON.stringify(params)})`, awaitPromise: true, returnByValue: true, userGesture: true },
      sessionId,
    );
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };

  const isWorker = (t) => t.type === "service_worker" && t.url === `${EXTENSION_URL}background.js`;

  // 起動直後の Service Worker は、chrome の API を呼んでも応答しないことがある。
  const workerReady = () =>
    until(async () => {
      const { targetInfos } = await devtools.send("Target.getTargets");
      if (!targetInfos.some(isWorker)) return false;
      const { sessionId } = await attach(isWorker, "Service Worker の起動");
      const ready = evaluate(sessionId, () => globalThis.chrome.tabs.query({}).then(() => true), []).catch(() => false);
      return Promise.race([ready, sleep(500).then(() => false)]);
    }, "Service Worker の準備");
  await workerReady();

  /** プロファイルを残して終了する。 */
  const quit = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    devtools.send("Browser.close").catch(() => {});
    const timer = setTimeout(() => child.kill("SIGKILL"), 10000);
    await exited;
    clearTimeout(timer);
  };

  const run = async (fn, ...params) => {
    const worker = await attach(isWorker, "Service Worker の起動");
    try {
      return await evaluate(worker.sessionId, fn, params);
    } finally {
      await devtools.send("Target.detachFromTarget", { sessionId: worker.sessionId });
    }
  };
  const lang = await run(() => globalThis.chrome.i18n.getMessage("lang"));
  if (E2E_LANG && lang !== E2E_LANG) throw new Error(`${E2E_LANG} を指定したのに、${lang} で起動しました`);

  return {
    exited,
    profile,
    quit,
    /** 画面の文言の言語。 */
    lang,
    /** その言語での、画面の文言。 */
    msg: (key, ...values) => getMessage(lang, key, values),
    /** 拡張を再読み込みする。 */
    async reloadExtension() {
      // デベロッパーモードがオフのままだと、再読み込みした拡張は Chrome に無効化される。
      const { targetId: pageId } = await devtools.send("Target.createTarget", { url: "chrome://extensions/", background: true });
      const page = await attach((t) => t.targetId === pageId && t.url === "chrome://extensions/", "拡張機能の管理画面");
      await until(() => evaluate(page.sessionId, () => !!globalThis.chrome?.developerPrivate, []), "管理画面の読み込み");
      await evaluate(page.sessionId, () => globalThis.chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }), []);
      await devtools.send("Target.closeTarget", { targetId: pageId });

      const { targetId, sessionId } = await attach(isWorker, "Service Worker の起動");
      evaluate(sessionId, () => globalThis.chrome.runtime.reload(), []).catch(() => {});
      await until(async () => {
        const { targetInfos } = await devtools.send("Target.getTargets");
        return !targetInfos.some((t) => t.targetId === targetId);
      }, "拡張の停止");
      await workerReady();
    },
    /** 拡張の Service Worker の中で関数を実行する。 */
    run,
    /** 表示中のページの中で関数を実行する。 */
    async runInPage(url, fn, ...params) {
      const page = await attach((t) => t.type === "page" && t.url === url, `${url} の表示`);
      return evaluate(page.sessionId, fn, params);
    },
    /** 表示中のページで、キーを押すか離す。Chrome のショートカットには届かない。modifiers は Alt が 1、Ctrl が 2、Meta が 4、Shift が 8 の和。 */
    async sendKey(url, type, key, modifiers = 0) {
      const page = await attach((t) => t.type === "page" && t.url === url, `${url} の表示`);
      await devtools.send("Input.dispatchKeyEvent", { type, key, modifiers }, page.sessionId);
    },
    /** 拡張のページ（popup.html か options.html）を開いて、その中で関数を実行する。 */
    async runInExtensionPage(name, fn, ...params) {
      const url = EXTENSION_URL + name;
      const { targetId } = await devtools.send("Target.createTarget", { url, background: true });
      const page = await attach((t) => t.targetId === targetId && t.url === url, `${name} の表示`);
      try {
        await until(() => evaluate(page.sessionId, () => document.readyState === "complete" && !!globalThis.chrome?.runtime?.id, []), `${name} の読み込み`);
        return await evaluate(page.sessionId, fn, params);
      } finally {
        // 操作の結果、このタブ自身が閉じられていることもある。
        await devtools.send("Target.closeTarget", { targetId }).catch(() => {});
      }
    },
    runInPopup(fn, ...params) {
      return this.runInExtensionPage("popup.html", fn, ...params);
    },
    async close() {
      await quit();
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

/** サイトのタブを開いてグループにし、固定グループとして登録する。 */
export async function openFixedGroup(chrome, title, urls) {
  const groupId = await chrome.run(
    async (title, urls) => {
      const ids = [];
      for (const url of urls) ids.push((await globalThis.chrome.tabs.create({ url, active: false })).id);
      for (const id of ids) {
        while ((await globalThis.chrome.tabs.get(id)).status !== "complete") await new Promise((r) => setTimeout(r, 20));
      }
      const groupId = await globalThis.chrome.tabs.group({ tabIds: ids });
      await globalThis.chrome.tabGroups.update(groupId, { title, color: "blue" });
      return groupId;
    },
    title,
    urls,
  );
  const result = await chrome.runInPopup((groupId) => globalThis.chrome.runtime.sendMessage({ type: "registerGroup", groupId }), groupId);
  if (result.error) throw new Error(result.error);
  return result;
}

/** すべてのタブを、並び順に、グループの題名を付けて返す。区切りは、withDivider を渡したときだけ含める。 */
export const listTabs = (chrome, { withDivider = false } = {}) =>
  chrome.run(async (withDivider) => {
    const divider = globalThis.chrome.runtime.getURL("divider.html");
    const groups = new Map((await globalThis.chrome.tabGroups.query({})).map((g) => [g.id, g.title]));
    const tabs = (await globalThis.chrome.tabs.query({})).filter((t) => withDivider || t.url !== divider);
    return tabs.map((t) => ({
      id: t.id,
      group: groups.get(t.groupId) ?? null,
      title: t.title,
      url: t.url,
      active: t.active,
      pinned: t.pinned,
      discarded: t.discarded,
      placeholder: t.url.startsWith(globalThis.chrome.runtime.getURL("suspended.html")),
      divider: t.url === divider,
    }));
  }, withDivider);
