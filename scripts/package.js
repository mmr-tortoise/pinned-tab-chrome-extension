// Chrome ウェブストアに上げる zip を dist/ に作る: npm run package
// タグ（v1.0.0 など）を渡すと、manifest.json の version と合うかも確かめる: npm run package -- v1.0.0

import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const EXTENSION = fileURLToPath(new URL("../extension", import.meta.url));

/** zip を outDir に作り、その場所を返す。 */
export function createPackage(outDir, tag) {
  const manifest = JSON.parse(readFileSync(join(EXTENSION, "manifest.json"), "utf8"));
  if (tag && tag !== `v${manifest.version}`) throw new Error(`タグ ${tag} が、manifest.json の version ${manifest.version} と合いません`);
  // key は、フォルダを直接読み込むときに拡張の ID を固定するためのもの。ストアでは ID をストアが決めるので、入れない。
  delete manifest.key;

  const zip = join(resolve(outDir), `pinned-tabs-and-groups-${manifest.version}.zip`);
  const work = mkdtempSync(join(tmpdir(), "pinned-tab-package-"));
  try {
    cpSync(EXTENSION, work, { recursive: true, filter: (path) => !path.endsWith(".DS_Store") });
    writeFileSync(join(work, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    mkdirSync(outDir, { recursive: true });
    rmSync(zip, { force: true });
    execFileSync("zip", ["-q", "-X", "-r", zip, "."], { cwd: work });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return zip;
}

if (import.meta.main) console.log(createPackage("dist", process.argv[2]));
