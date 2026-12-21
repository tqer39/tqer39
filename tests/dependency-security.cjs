// cspell:ignore vsprintf pxjq rfgr cjwv mrhx
const assert = require("node:assert/strict");
const { createRequire } = require("node:module");

// Follow the real dependency chains used by the linters.
function dependency(chain) {
  let resolveFrom = createRequire(__filename);
  for (const name of chain) {
    const entry = resolveFrom.resolve(name);
    resolveFrom = createRequire(entry);
  }
  return resolveFrom(chain[chain.length - 1]);
}

const { sprintf, vsprintf } = dependency([
  "textlint-rule-preset-ja-technical-writing",
  "textlint-rule-ja-no-abusage",
  "textlint-rule-prh",
  "prh",
  "js-yaml",
  "argparse",
  "sprintf-js",
]);
{
  assert.equal(sprintf("%.2f", 1.25), "1.25");
  assert.equal(vsprintf("%s: %d", ["count", 3]), "count: 3");
  for (const type of ["e", "f", "g"]) {
    for (const precision of ["101", "999999999999999999999999999999999999"]) {
      const result = sprintf(`%.${precision}${type}`, 1.25);
      assert.equal(result, sprintf(`%.100${type}`, 1.25));
    }
  }
  assert.equal(sprintf("%.0g", 1.25), "1");
}

const braces = dependency(["markdownlint-cli2", "micromatch", "braces"]);
{
  assert.deepEqual(braces.expand("file.{js,{ts,tsx}}"), ["file.js", "file.ts", "file.tsx"]);
  for (const [open, close] of [
    ["{", "}"],
    ["(", ")"],
  ]) {
    const pattern = open.repeat(4000) + "a,b" + close.repeat(4000);
    assert.throws(() => braces(pattern), {
      name: "SyntaxError",
      message: "Pattern nesting exceeds the maximum depth of 64",
    });
  }
  assert.doesNotThrow(() => braces("{".repeat(64) + "a,b" + "}".repeat(64)));
}

// glob の既定の入口は minimatch を同梱したバンドルで、node_modules の minimatch を読まない。
// 14.0.7 以前の同梱版（minimatch 11.0.5）が戻っていないことを、バンドルの挙動で確かめる。
const glob = dependency(["textlint", "glob"]);
{
  // minimatch 11.0.8 以降は先頭の "!" もエスケープする。
  assert.equal(glob.escape("!a#b"), "\\!a#b");
  // GHSA-cf2h-pxjq-68xw: 11.0.5 では数百 ms かかる多数のセグメントのパターン。
  const pattern = Array(8000).fill("*").join("/");
  const start = process.hrtime.bigint();
  new glob.Glob(pattern, { cwd: __dirname });
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  assert.ok(elapsedMs < 100, `glob pattern compilation took ${elapsedMs.toFixed(1)} ms`);
}

// GHSA-rfgr-cjwv-66j6: semver 7.8.5 以前は "=" や "v" が続く範囲の解析が入力長の 2 乗で遅くなる。
const semver = dependency([
  "textlint",
  "read-package-up",
  "read-pkg",
  "normalize-package-data",
  "semver",
]);
{
  // 7.8.5 では約 0.7 秒、7.8.6 では 1 ms 未満。
  const start = process.hrtime.bigint();
  assert.equal(semver.validRange("=".repeat(16000)), null);
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  assert.ok(elapsedMs < 100, `semver range parsing took ${elapsedMs.toFixed(1)} ms`);
}

// GHSA-mrhx-c7xc-m3w5: zod 4.6.5 以前は上限付きの配列でも要素ごとに issue を積み上げる。
// 4.6.6 以降は要素を解析する前に上限の検査で打ち切る。
const z = dependency(["rulesync", "zod"]);
{
  const result = z.array(z.string()).max(2).safeParse(Array(100000).fill(1));
  assert.deepEqual(
    result.error.issues.map((issue) => issue.code),
    ["too_big"],
  );
}

console.log("Dependency security regression tests passed.");
