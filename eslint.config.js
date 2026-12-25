import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import ts from "typescript-eslint";

const NO_NETWORK = "外部へ通信しない（CLAUDE.md の「守ること」）";

export default defineConfig(
  globalIgnores([".chrome-for-testing/", ".claude/"]),
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  js.configs.recommended,
  { rules: { eqeqeq: ["error", "always", { null: "ignore" }], "no-var": "error", "prefer-const": "error" } },
  {
    files: ["extension/**/*.js"],
    plugins: { ts: ts.plugin },
    languageOptions: {
      parser: ts.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.browser, chrome: "readonly" },
    },
    rules: {
      // await の付け忘れを見つける。待たないと決めた処理には void を付ける。
      // background.js の run は、失敗を中で記録し、順番に実行するので、待たなくてよい。
      "ts/no-floating-promises": ["error", { allowForKnownSafeCalls: [{ from: "file", name: "run", path: "extension/background.js" }] }],
      "ts/no-misused-promises": ["error", { checksVoidReturn: false }],
      "ts/await-thenable": "error",
      "no-restricted-globals": [
        "error",
        ...["fetch", "XMLHttpRequest", "WebSocket", "WebTransport", "EventSource", "RTCPeerConnection"].map((name) => ({ name, message: NO_NETWORK })),
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "MemberExpression[property.name='sendBeacon']", message: NO_NETWORK },
        {
          selector: "MemberExpression[object.property.name='storage'][property.name='sync']",
          message: "storage.sync を使わない。Chrome の同期で外部に出る（CLAUDE.md の「守ること」）",
        },
      ],
    },
  },
  {
    // E2E テストは、Node.js から拡張のページの中へ関数を送って実行する。
    files: ["test/**/*.js"],
    languageOptions: { globals: { ...globals.node, ...globals.browser, chrome: "readonly" } },
  },
  { files: ["*.js"], languageOptions: { globals: globals.node } },
);
