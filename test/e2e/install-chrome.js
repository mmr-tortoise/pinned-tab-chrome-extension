// Chrome for Testing を .chrome-for-testing/ に取得する。
// 通常の Chrome は --load-extension を受け付けないため、E2E テストにはこちらを使う。

import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { CHROME_DIR } from "./chrome.js";

const VERSIONS = "https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json";
const platform = process.arch === "arm64" ? "mac-arm64" : "mac-x64";

const { version, downloads } = (await (await fetch(VERSIONS)).json()).channels.Stable;
const { url } = downloads.chrome.find((d) => d.platform === platform);
console.log(`Chrome for Testing ${version} を取得します`);

const response = await fetch(url);
if (!response.ok) throw new Error(`取得できませんでした: ${response.status} ${url}`);
rmSync(CHROME_DIR, { recursive: true, force: true });
mkdirSync(CHROME_DIR, { recursive: true });
const zip = `${CHROME_DIR}/chrome.zip`;
writeFileSync(zip, Buffer.from(await response.arrayBuffer()));
execFileSync("ditto", ["-x", "-k", zip, CHROME_DIR]);
rmSync(zip);
console.log(`${CHROME_DIR} に入れました`);
