// cspell:ignore vsprintf pxjq rfgr cjwv mrhx
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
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

// 経路の末尾で解決された package.json の版を返す。exports で package.json を
// 公開しないパッケージもあるので、入口のファイルから親ディレクトリをたどる。
function installedVersion(chain) {
  let resolveFrom = createRequire(__filename);
  let entry;
  for (const name of chain) {
    entry = resolveFrom.resolve(name);
    resolveFrom = createRequire(entry);
  }
  const name = chain[chain.length - 1];
  for (let dir = path.dirname(entry); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    const file = path.join(dir, "package.json");
    if (fs.existsSync(file)) {
      const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
      if (pkg.name === name) return pkg.version;
    }
  }
  throw new Error(`package.json for ${name} not found`);
}

function compareVersions(a, b) {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

const root = path.join(__dirname, "..");
// lockfile の packages にある name の版（同じメジャー版のもの）をすべて返す。
function lockedVersions(name, major) {
  const lock = fs.readFileSync(path.join(root, "pnpm-lock.yaml"), "utf8");
  const pattern = new RegExp(
    `^  '?${name.replace(/[/.]/g, "\\$&")}@(${major}\\.\\d+\\.\\d+)'?:$`,
    "gm",
  );
  return [...new Set([...lock.matchAll(pattern)].map((m) => m[1]))];
}

function integrity(file, name, version) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  const match = text.match(
    new RegExp(
      `^  '?${name}@${version.replace(/\\./g, "\\.")}'?:\\n    resolution: \\{integrity: (\\S+)\\}$`,
      "m",
    ),
  );
  assert.ok(match, `${name}@${version} not found in ${file}`);
  return match[1];
}

// 修正版以上が解決され、lockfile に脆弱な版が残らず、導入済みの配布物が lockfile と
// 同じ integrity であることを確かめる。実行時間に頼らないので、負荷で揺れない。
function assertFixed(chain, fixed) {
  const name = chain[chain.length - 1];
  const version = installedVersion(chain);
  assert.ok(compareVersions(version, fixed) >= 0, `${name} ${version} < ${fixed}`);
  for (const locked of lockedVersions(name, fixed.split(".")[0])) {
    assert.ok(compareVersions(locked, fixed) >= 0, `pnpm-lock.yaml has ${name}@${locked}`);
  }
  assert.equal(
    integrity("node_modules/.pnpm/lock.yaml", name, version),
    integrity("pnpm-lock.yaml", name, version),
  );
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
// 同梱版が 11.0.10（GHSA-cf2h-pxjq-68xw の修正版）になった glob 14.0.8 以上であることと、
// 14.0.7 以前の同梱版（minimatch 11.0.5）が戻っていないことをバンドルの挙動で確かめる。
const globChain = ["textlint", "glob"];
const glob = dependency(globChain);
{
  assertFixed(globChain, "14.0.8");
  // minimatch 11.0.8 以降は先頭の "!" もエスケープする。
  assert.equal(glob.escape("!a#b"), "\\!a#b");
  // 多数のセグメントのパターンも通常どおりコンパイルできる。
  const pattern = Array(8000).fill("*").join("/");
  assert.equal(new glob.Glob(pattern, { cwd: __dirname }).pattern[0], pattern);
}

// GHSA-rfgr-cjwv-66j6: semver 7.8.5 以前は "=" や "v" が続く範囲の解析が入力長の 2 乗で遅くなる。
const semverChain = ["textlint", "read-package-up", "read-pkg", "normalize-package-data", "semver"];
const semver = dependency(semverChain);
{
  assertFixed(semverChain, "7.8.6");
  // 通常の範囲は今までどおり解析し、"=" だけが続く入力は不正な範囲として扱う。
  assert.equal(semver.validRange(">=1.2.3 <2"), ">=1.2.3 <2.0.0-0");
  assert.equal(semver.validRange("=".repeat(16000)), null);
}

// GHSA-mrhx-c7xc-m3w5: zod 4.6.5 以前は上限付きの配列でも要素ごとに issue を積み上げる。
// 4.6.6 以降は要素を解析する前に上限の検査で打ち切る。
const zodChain = ["rulesync", "zod"];
const z = dependency(zodChain);
{
  assertFixed(zodChain, "4.6.6");
  const result = z.array(z.string()).max(2).safeParse(Array(100000).fill(1));
  assert.deepEqual(
    result.error.issues.map((issue) => issue.code),
    ["too_big"],
  );
}

console.log("Dependency security regression tests passed.");
