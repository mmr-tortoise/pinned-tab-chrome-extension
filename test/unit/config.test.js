import assert from "node:assert/strict";
import { test } from "node:test";
import {
  COLORS,
  createGroup,
  findPin,
  isRegistrableUrl,
  normalizeUrl,
  pickColor,
  titleForPin,
} from "../../extension/lib/config.js";

test("登録できる URL", () => {
  for (const url of ["https://a.test/", "http://a.test/x", "chrome://settings/", "file:///tmp/a.html"]) {
    assert.equal(isRegistrableUrl(url), true, url);
  }
});

test("登録できない URL", () => {
  for (const url of [
    "chrome://newtab/",
    "chrome://new-tab-page/",
    "chrome-extension://abc/options.html",
    "about:blank",
    "javascript:alert(1)",
    "data:text/html,x",
    "",
    undefined,
  ]) {
    assert.equal(isRegistrableUrl(url), false, String(url));
  }
});

test("グループとタブから固定グループを作る", () => {
  let n = 0;
  const group = createGroup(
    { title: "仕事", color: "blue", collapsed: false, id: 9 },
    [{ title: "Gmail", url: "https://mail.test/" }, { title: "", url: "https://b.test/" }],
    () => `id${++n}`,
  );
  assert.deepEqual(group, {
    id: "id1",
    title: "仕事",
    color: "blue",
    collapsed: false,
    pins: [
      { id: "id2", title: "Gmail", url: "https://mail.test/", keepAwake: false },
      { id: "id3", title: "https://b.test/", url: "https://b.test/", keepAwake: false },
    ],
  });
  assert.equal(findPin({ groups: [group] }, "id3").pin.url, "https://b.test/");
  assert.equal(findPin({ groups: [group] }, "none"), null);
});

test("入力された URL は、https:// を補い、登録できなければ null にする", () => {
  assert.equal(normalizeUrl(" https://a.test/x?y=1#z "), "https://a.test/x?y=1#z");
  assert.equal(normalizeUrl("a.test/x"), "https://a.test/x");
  assert.equal(normalizeUrl("localhost.test"), "https://localhost.test/");
  assert.equal(normalizeUrl("localhost:3000/x"), "http://localhost:3000/x");
  assert.equal(normalizeUrl("chrome://settings/"), "chrome://settings/");
  for (const input of ["", "  ", "chrome://newtab", "javascript:alert(1)", "chrome-extension://abc/x.html", "a b"]) {
    assert.equal(normalizeUrl(input), null, input);
  }
});

test("新しい固定グループの色は、使っている固定グループが一番少ない色にする", () => {
  const withColors = (...colors) => ({ groups: colors.map((color) => ({ color })) });
  assert.equal(pickColor(withColors(null, null)), "grey");
  assert.equal(pickColor(withColors(null, "grey", "red", null)), "blue");
  assert.equal(pickColor(withColors(...COLORS, "grey", "blue")), "red");
});

test("名前が URL のままのピンには、元のページを開いたときの題名を付ける", () => {
  const url = "https://a.test/docs";
  const nameless = { title: url, url };
  const tab = { url, title: "  資料 \n 一覧 ", status: "complete" };
  assert.equal(titleForPin(nameless, tab), "資料 一覧");
  assert.equal(titleForPin({ title: "自分で付けた名前", url }, tab), null);
  assert.equal(titleForPin(nameless, { ...tab, url: "https://a.test/login" }), null, "別のページへ移された");
  assert.equal(titleForPin(nameless, { ...tab, status: "loading" }), null);
  assert.equal(titleForPin(nameless, { ...tab, title: "a.test/docs" }), null, "題名の無いページ");
  assert.equal(titleForPin(nameless, { ...tab, title: "" }), null);
});
