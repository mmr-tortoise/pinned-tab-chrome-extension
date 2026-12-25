import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createPackage } from "../../scripts/package.js";

const EXTENSION = fileURLToPath(new URL("../../extension", import.meta.url));
const manifest = JSON.parse(readFileSync(join(EXTENSION, "manifest.json"), "utf8"));

test("ストアに上げる zip: key だけを除き、ほかはすべて入れる", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pinned-tab-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const zip = createPackage(dir, `v${manifest.version}`);

  const { key, ...rest } = manifest;
  assert.ok(key);
  assert.deepEqual(JSON.parse(execFileSync("unzip", ["-p", zip, "manifest.json"], { encoding: "utf8" })), rest);
  const names = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).trim().split("\n").filter((name) => !name.endsWith("/"));
  const files = globSync("**/*", { cwd: EXTENSION, withFileTypes: true }).filter((entry) => entry.isFile() && entry.name !== ".DS_Store");
  assert.equal(names.length, files.length);
  assert.ok(names.includes("manifest.json"), "manifest.json は、フォルダに入れずに置く");
});

test("ストアに上げる zip: タグが version と合わなければ作らない", () => {
  assert.throws(() => createPackage("dist", "v0.0.0"), /合いません/);
});
