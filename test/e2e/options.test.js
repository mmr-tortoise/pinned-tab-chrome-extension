import assert from "node:assert/strict";
import { test } from "node:test";
import { launch, listTabs, openFixedGroup, startSite, until } from "./chrome.js";

// 休止でタブ ID が変わらない設定と、変わる設定の両方で確かめる。
for (const args of [[], ["--disable-field-trial-config"]]) {
  const label = args.length > 0 ? "（タブ ID が変わる設定）" : "";

  test(`エクスポートした構成を編集して置き換えると、開いているピンを引き継いで並べ直す${label}`, { timeout: 60000 }, async (t) => {
    const site = await startSite();
    const chrome = await launch({ args, urls: [`${site.origin}/normal`] });
    t.after(async () => {
      await chrome.close();
      site.close();
    });
    const strip = async () =>
      (await listTabs(chrome))
        .map((tab) => `${tab.group ? `[${tab.group}]` : ""}${tab.placeholder && tab.discarded ? "休" : ""}${tab.title.replace("題名 /", "")}`)
        .join(" ");
    const expectStrip = async (expected, what) => {
      await until(async () => (await strip()) === expected, what, 8000).catch(() => {});
      assert.equal(await strip(), expected, what);
    };
    /** 設定ページでファイルを選び、mode のボタンを押す。画面に出た文を返す。 */
    const importFile = (text, mode) =>
      chrome.runInExtensionPage(
        "options.html",
        async (text, mode) => {
          const $ = (id) => document.getElementById(id);
          const wait = async (check) => {
            for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 50));
          };
          await wait(() => $("minutes").value !== "");
          const files = new DataTransfer();
          files.items.add(new File([text], "構成.json", { type: "application/json" }));
          $("file").files = files.files;
          $("file").dispatchEvent(new Event("change"));
          await wait(() => !$("preview").hidden || $("transfer-status").textContent);
          const detail = $(`${mode}-detail`).textContent;
          if (!$("preview").hidden) {
            $(mode).click();
            await wait(() => $("transfer-status").textContent);
          }
          return { detail, status: $("transfer-status").textContent };
        },
        text,
        mode,
      );

    await openFixedGroup(chrome, "仕事", ["a", "b", "c"].map((name) => `${site.origin}/${name}`));
    const closed = (await listTabs(chrome)).find((tab) => tab.title === "題名 /c");
    await chrome.run((id) => globalThis.chrome.tabs.remove(id), closed.id);
    await expectStrip("[仕事]a [仕事]b [仕事]休c normal", "はじめ");
    const before = await listTabs(chrome);

    const exported = await chrome.runInExtensionPage("options.html", async () => {
      const create = URL.createObjectURL.bind(URL);
      let blob;
      URL.createObjectURL = (b) => create((blob = b));
      document.addEventListener("click", (event) => event.target.download && event.preventDefault());
      document.getElementById("export").click();
      while (!blob) await new Promise((r) => setTimeout(r, 20));
      return blob.text();
    });
    const data = JSON.parse(exported);
    assert.deepEqual(data.groups[0].pins.map((pin) => pin.title), ["題名 /a", "題名 /b", "題名 /c"]);

    site.requests.length = 0;
    const broken = await importFile(exported.replace('"blue"', '"black"'), "replace");
    assert.ok(broken.status.startsWith(`${chrome.msg("importFailed")}\ngroups #1: `), broken.status);
    await expectStrip("[仕事]a [仕事]b [仕事]休c normal", "不正なら何も変えない");

    // b を先頭にして名前を変え、a を外し、c を区切りの上へ移し、d を足す。
    const [a, b, c] = data.groups[0].pins;
    data.groups = [{ ...data.groups[0], title: "しごと", color: "red", pins: [b, { title: "ディー", url: `${site.origin}/d` }] }];
    data.ungroupedPins = [{ ...c, title: "シー" }];
    const { detail, status } = await importFile(JSON.stringify(data), "replace");
    assert.equal(detail, `${chrome.msg("replaceDetail", 2, 1)}\n${chrome.msg("replaceRemovedOne", 1, a.title)}`);
    assert.equal(status, chrome.msg("imported"));
    await expectStrip("[しごと]b [しごと]休ディー 休シー a normal", "置き換え");
    const idOf = (tabs, title) => tabs.find((tab) => tab.title === title).id;
    assert.equal(idOf(await listTabs(chrome), "題名 /b"), idOf(before, "題名 /b"), "開いているピンは、同じタブのまま");
    assert.deepEqual(site.requests, [], "置き換えても、ピンのサイトとは通信しない");

    await chrome.runInPopup(() => globalThis.chrome.runtime.sendMessage({ type: "undo", windowId: 0 }));
    await expectStrip("[仕事]休a [仕事]b [仕事]休c a normal", "元に戻す");

    const added = await importFile(JSON.stringify(data), "add");
    assert.equal(added.detail, chrome.msg("addDetail", 3));
    await expectStrip("[仕事]休a [仕事]b [仕事]休c [しごと]休b [しごと]休ディー 休シー a normal", "追加");
    assert.deepEqual(site.requests, []);

    const released = await chrome.runInExtensionPage("options.html", async () => {
      const $ = (id) => document.getElementById(id);
      $("release").click();
      while ($("release").disabled) await new Promise((r) => setTimeout(r, 50));
      return $("release-status").textContent;
    });
    assert.equal(released, chrome.msg("released"));
    await expectStrip("[仕事]a [仕事]b [仕事]c [しごと]b [しごと]d c a normal", "代替ページを元のページに戻す");
    assert.deepEqual([...site.requests].sort(), ["/a", "/b", "/c", "/c", "/d"], "1 件につき 1 回だけ通信する");
  });
}
