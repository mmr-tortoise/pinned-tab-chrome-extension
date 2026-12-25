// Chrome for Testing を .chrome-for-testing/ に取得する。macOS と Linux に対応する。
// 通常の Chrome は --load-extension を受け付けないため、E2E テストにはこちらを使う。

import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { CHROME_DIR } from "./chrome.js";

const VERSIONS = "https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json";
const PLATFORMS = { "darwin-arm64": "mac-arm64", "darwin-x64": "mac-x64", "linux-arm64": "linux-arm64", "linux-x64": "linux64" };
const platform = PLATFORMS[`${process.platform}-${process.arch}`];
if (!platform) throw new Error(`対応していない環境です: ${process.platform}-${process.arch}`);

const { version, downloads } = (await (await fetch(VERSIONS)).json()).channels.Stable;
const { url } = downloads.chrome.find((d) => d.platform === platform);
console.log(`Chrome for Testing ${version} を取得します`);

const response = await fetch(url);
if (!response.ok) throw new Error(`取得できませんでした: ${response.status} ${url}`);
rmSync(CHROME_DIR, { recursive: true, force: true });
mkdirSync(CHROME_DIR, { recursive: true });
const zip = `${CHROME_DIR}/chrome.zip`;
writeFileSync(zip, Buffer.from(await response.arrayBuffer()));
if (process.platform === "darwin") execFileSync("ditto", ["-x", "-k", zip, CHROME_DIR]);
else execFileSync("unzip", ["-q", zip, "-d", CHROME_DIR]);
rmSync(zip);
console.log(`${CHROME_DIR} に入れました`);
