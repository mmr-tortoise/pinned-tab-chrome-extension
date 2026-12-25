import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { LANGS, messages } from "../messages.js";

const ROOT = new URL("../../extension/", import.meta.url);
const files = globSync("**/*.{js,css,html,json}", { cwd: ROOT, exclude: ["_locales"] }).map((name) => ({
  name,
  // コメントは日本語で書くので除く。
  code: readFileSync(new URL(name, ROOT), "utf8").replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, ""),
}));

test("文言: どの言語にも、同じ名前と同じ $1、$2 がある", () => {
  const holes = (lang) =>
    Object.entries(messages[lang]).map(([key, { message }]) => `${key} ${[...new Set(message.match(/\$\d/g))].sort().join("")}`);
  for (const lang of LANGS) {
    assert.deepEqual(holes(lang), holes("en"), lang);
    for (const [key, { message }] of Object.entries(messages[lang])) assert.ok(message.trim(), `${lang} の ${key}`);
  }
});

test("文言: 使う文はすべてあり、使わない文は無い", () => {
  const all = files.map(({ code }) => code).join("\n");
  const names = (pattern) => [...all.matchAll(pattern)].map(([, key]) => key);
  const plurals = names(/\bplural\("(\w+)"/g).flatMap((key) => [key, `${key}One`]);
  const used = [...names(/\bmsg\("(\w+)"/g), ...names(/data-(?:msg|placeholder)="(\w+)"/g), ...names(/__MSG_(\w+)__/g), ...plurals];
  for (const key of used) assert.ok(Object.hasOwn(messages.en, key), `${key} が無い`);
  // メニューの項目のように、名前を変数で渡しているものもある。引用符で囲まれて出てくれば、使っているとみなす。
  for (const key of Object.keys(messages.en)) assert.ok(used.includes(key) || all.includes(`"${key}"`), `${key} を使っていない`);
});

test("文言: 画面に出す文を、コードに直接書かない", () => {
  for (const { name, code } of files) assert.doesNotMatch(code, /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u, name);
});

test("文言: 名前と説明は、Chrome ウェブストアの文字数に収まる", () => {
  for (const lang of LANGS) {
    assert.ok(messages[lang].extName.message.length <= 75, lang);
    assert.equal(messages[lang].extName.message, messages.en.extName.message, "名前は訳さない");
    assert.ok(messages[lang].extDescription.message.length <= 132, lang);
  }
});
