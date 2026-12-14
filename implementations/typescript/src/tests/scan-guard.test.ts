/**
 * The secret scan must pass, and must see files the way a reader does.
 * Run: npm test
 *
 * Why this exists (2026-12-14): a PASS was reported against `git ls-files`
 * while the new test file was still untracked, so the file that broke the
 * scan was invisible to it. The scanner now covers untracked, non-ignored
 * files too, and this test fails the suite if either property regresses: the
 * scan is green, or it silently stops looking at something.
 */
export {};
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("path");

const ROOT = path.resolve(__dirname, "../../../..");
const BINARY_SUFFIXES = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip"];

function git(...args: string[]): string[] {
  const r = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.split("\n").filter(Boolean);
}

test("scan_secrets.py passes on this tree and reports no unexpected hit", () => {
  const r = spawnSync("python3", ["conformance/scan_secrets.py", "--json"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(r.status, 0, `secret scan failed:\n${r.stdout}\n${r.stderr}`);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.unexpected, [], "unexpected secret-shaped hits");
  assert.deepEqual(out.stale_allowlist, [], "stale allow-list entries");
  assert.equal(out.ok, true);

  // A test file that exists to hold shaped strings must never need an
  // allow-list entry: fix the test, not the allow-list.
  const allowedPaths = new Set(out.allowed_hits.map((h: any) => h.path));
  assert.equal(allowedPaths.has("implementations/typescript/src/tests/credential-fixtures.test.ts"), false);
  assert.equal(allowedPaths.has("implementations/typescript/src/tests/scan-guard.test.ts"), false);
});

test("the scanner counts every non-ignored file, tracked or not", () => {
  // This is the regression that produced a false PASS: a new, still-untracked
  // file was not scanned, so the gate passed on a tree that did not.
  const tracked = git("ls-files");
  const untracked = git("ls-files", "--others", "--exclude-standard");
  const expected = new Set([...tracked, ...untracked]);
  for (const rel of [...expected]) {
    if (BINARY_SUFFIXES.some((s) => rel.toLowerCase().endsWith(s))) expected.delete(rel);
  }

  const r = spawnSync("python3", ["conformance/scan_secrets.py", "--json"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  const out = JSON.parse(r.stdout);
  assert.equal(
    out.files_scanned,
    expected.size,
    `scanner saw ${out.files_scanned} files, git sees ${expected.size} non-ignored non-binary files`
  );
});
