import assert from "node:assert/strict";
import { test } from "node:test";
import { arcFile, diaFile } from "../browser-files.js";
import { launch, listTabs, startSite, until } from "./chrome.js";

test("Arc と Dia のファイルから、選んだものだけを取り込む", { timeout: 60000 }, async (t) => {
  const site = await startSite();
  const chrome = await launch({ urls: [`${site.origin}/normal`] });
  t.after(async () => {
    await chrome.close();
    site.close();
  });
  const strip = async () =>
    (await listTabs(chrome))
      .map((tab) => `${tab.pinned ? "固" : ""}${tab.group ? `[${tab.group}]` : ""}${tab.placeholder && tab.discarded ? "休" : ""}${tab.title.replace(`${site.origin}/`, "URL:")}`)
      .join(" ");
  const expectStrip = async (expected, what) => {
    await until(async () => (await strip()) === expected, what, 10000).catch(() => {});
    assert.equal(await strip(), expected, what);
  };
  /** 設定ページでファイルを選び、chosen の番号のものを選んで追加する。途中の画面の様子を返す。 */
  const importFrom = (name, text, chosen) =>
    chrome.runInExtensionPage(
      "options.html",
      async (name, text, chosen) => {
        const $ = (id) => document.getElementById(id);
        const wait = async (check) => {
          for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 50));
        };
        await wait(() => $("minutes").value !== "");
        const files = new DataTransfer();
        files.items.add(new File([text], name));
        $("file").files = files.files;
        $("file").dispatchEvent(new Event("change"));
        await wait(() => !$("preview").hidden || $("transfer-status").textContent);
        const labels = [...$("sources").querySelectorAll("label")];
        const locked = $("add").disabled && $("replace").disabled;
        for (const i of chosen) labels[i].querySelector("input").click();
        await wait(() => !$("add").disabled);
        const detail = $("add-detail").textContent;
        const skipped = $("sources-skipped").textContent;
        $("add").click();
        await wait(() => $("transfer-status").textContent);
        return { labels: labels.map((label) => label.textContent), locked, detail, skipped, status: $("transfer-status").textContent };
      },
      name,
      text,
      chosen,
    );
  const item = (key, name, count) => chrome.msg(count === 1 ? "sourceItemOne" : "sourceItem", count, chrome.msg(key, name));

  site.requests.length = 0;
  const arc = await importFrom("StorableSidebar.json", arcFile(site.origin), [1, 2]);
  assert.deepEqual(arc.labels, [
    item("sourceFavorites", "個人", 1),
    item("sourceFavorites", "仕事", 1),
    item("sourceSpace", "仕事", 4),
    item("sourceSpace", "個人", 1),
  ]);
  assert.ok(arc.locked, "何も選ばないうちは、追加も置き換えもできない");
  assert.equal(arc.detail, chrome.msg("addDetail", 5));
  assert.equal(arc.skipped, chrome.msg("sourcesSkippedOne", 1));
  assert.equal(arc.status, chrome.msg("imported"));
  await expectStrip("固休メール [資料]休保存 spec [資料]休保存 plan [資料 / 過去]休保存 old1 休社内 wiki 題名 /normal", "Arc");

  const dia = await importFrom("Dia Data Export.md", diaFile(site.origin), [0]);
  assert.deepEqual(dia.labels, [item("sourceProfile", "Work", 3), item("sourceLoose", "Work", 1), item("sourceProfile", "Personal", 1)]);
  assert.equal(dia.detail, `${chrome.msg("addDetail", 2)}\n${chrome.msg("addSkippedOne", 1)}`, "同じ場所にある同じ URL は加えない");
  const before = "固休メール [資料]休保存 spec [資料]休保存 plan [資料 / 過去]休保存 old1";
  await expectStrip(`${before} [docs]休URL:spec [docs / old]休URL:old1 休社内 wiki 題名 /normal`, "Dia");
  assert.deepEqual(site.requests, [], "取り込んでも、ピンのサイトとは通信しない");

  // 開くと、ページの題名が名前になる。閉じて代替ページになっても残る。
  const nameless = (await listTabs(chrome)).find((tab) => tab.title === `${site.origin}/spec`);
  await chrome.run((id) => globalThis.chrome.tabs.update(id, { active: true }), nameless.id);
  await until(async () => (await strip()).includes("[docs]題名 /spec"), "開く");
  const names = () => chrome.run(async () => (await globalThis.chrome.storage.local.get("config")).config.groups.flatMap((g) => g.pins.map((p) => p.title)));
  await until(async () => (await names()).includes("題名 /spec"), "名前が付く");
  assert.ok((await names()).includes("保存 spec"), "名前のあるピンは変えない");
  const opened = (await listTabs(chrome)).find((tab) => tab.title === "題名 /spec");
  await chrome.run((id) => globalThis.chrome.tabs.remove(id), opened.id);
  await expectStrip(`${before} [docs]休題名 /spec [docs / old]休URL:old1 休社内 wiki 題名 /normal`, "閉じる");
});
