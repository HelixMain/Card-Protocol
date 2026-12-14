/**
 * Docs parity guard. Run: npm test
 *
 * Wave 2 §17: the README contents table had drifted from the repo (missing
 * vectors, tier annex, errata; stale fixture description). This test makes
 * that class of drift fail the build: every spec, schema and conformance
 * runner on disk must be listed, and every command the README tells you to
 * run must exist.
 */
export {};
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "../../../..");
const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");

function listed(relPath: string): boolean {
  // Backticked in the contents table, plain in the command block: both count.
  return readme.includes(relPath);
}

test("every spec document is listed in the README contents table", () => {
  const specs = fs.readdirSync(path.join(ROOT, "spec")).filter((f: string) => f.endsWith(".md"));
  assert.ok(specs.length >= 5);
  for (const f of specs) {
    assert.ok(listed("spec/" + f), `README does not list spec/${f}`);
  }
});

test("every JSON schema is listed in the README", () => {
  const schemas = fs.readdirSync(path.join(ROOT, "schema")).filter((f: string) => f.endsWith(".json"));
  assert.ok(schemas.length >= 4);
  for (const f of schemas) {
    assert.ok(listed("schema/" + f), `README does not list schema/${f}`);
  }
});

test("every conformance directory or runner named in the repo is listed", () => {
  for (const rel of ["conformance/fixtures/", "conformance/vectors/", "conformance/providers/"]) {
    assert.ok(listed(rel), `README does not list ${rel}`);
  }
  for (const script of ["check_tier_parity.py", "check_provider_parity.py", "scan_secrets.py"]) {
    assert.ok(
      listed("conformance/" + script),
      `README does not mention conformance/${script}`
    );
  }
});

test("the README conformance commands all point at real files", () => {
  const commands = readme.match(/python3 (conformance\/[\w/.-]+)/g) || [];
  assert.ok(commands.length >= 4, "expected the conformance commands in the README");
  for (const cmd of commands) {
    const rel = cmd.replace("python3 ", "");
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `${rel} is in the README but not on disk`);
  }
});

test("the README does not claim Provenance is part of the quotable hash", () => {
  assert.match(readme, /field_provenance[^\n]*out of `acting_hash`/);
});

test("every API-SURFACE row points at a real symbol on the line it names", () => {
  const doc = fs.readFileSync(path.join(ROOT, "API-SURFACE.md"), "utf8");
  const rows = doc.match(/^\| `([^`]+)` \| `([^`]+):(\d+)` \|/gm) || [];
  assert.ok(rows.length >= 20, `expected the surface map rows, saw ${rows.length}`);
  for (const row of rows) {
    const m = row.match(/^\| `([^`]+)` \| `([^`]+):(\d+)` \|/)!;
    const [, symbol, file, lineNo] = m;
    const src = fs.readFileSync(path.join(ROOT, file), "utf8").split("\n");
    const line = src[Number(lineNo) - 1] ?? "";
    assert.ok(
      line.includes(symbol),
      `API-SURFACE.md: ${file}:${lineNo} should define ${symbol}, found: ${line.trim()}`
    );
  }
});

test("the API surface map is listed in the README", () => {
  assert.ok(readme.includes("API-SURFACE.md"), "README does not mention API-SURFACE.md");
});

test("every CLI exit code in the code is documented in the README", () => {
  const { EXIT } = require("../cli");
  const codes = Object.values(EXIT) as number[];
  assert.deepEqual(codes.sort(), [0, 1, 2, 3, 4]);
  const section = readme.slice(readme.indexOf("`card-verify` returns 0"));
  for (const code of codes) {
    assert.match(
      section.slice(0, 400),
      new RegExp(`\\b${code}\\b`),
      `README does not document exit code ${code}`
    );
  }
});
