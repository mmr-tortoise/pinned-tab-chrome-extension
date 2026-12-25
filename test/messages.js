// extension/_locales の文を、Chrome と同じ規則で組み立てる。

import { readFileSync } from "node:fs";

export const LANGS = ["en", "ja"];

/** @type {Record<string, Record<string, { message: string }>>} */
export const messages = Object.fromEntries(
  LANGS.map((lang) => [lang, JSON.parse(readFileSync(new URL(`../extension/_locales/${lang}/messages.json`, import.meta.url), "utf8"))]),
);

export function getMessage(lang, key, values = []) {
  const { message } = messages[lang][key] ?? messages.en[key] ?? { message: "" };
  return message.replace(/\$(\d)/g, (_, n) => values[n - 1] ?? "");
}
