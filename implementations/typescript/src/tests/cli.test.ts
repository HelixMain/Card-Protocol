/**
 * CLI contract: one test per documented exit code.
 * Run: npm test
 *
 * The CLI is a wrapper, so these tests do not re-check hashing. They pin the
 * contract a shell script or CI job depends on: the number that comes out of
 * the process. Exit table lives in README.md and API-SURFACE.md.
 */
export {};
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const CORE = path.resolve(__dirname, "../..");
const CLI = path.join(CORE, "dist", "cli.js");
const ROOT = path.resolve(CORE, "../..");
const { emitCardMd } = require("../card-md");

const fixture = JSON.parse(
  fs.readFileSync(path.join(ROOT, "conformance/fixtures/tiered-card.json"), "utf8")
);

function tmpCard(card: any = fixture): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "card-verify-"));
  const file = path.join(dir, "CARD.md");
  fs.writeFileSync(file, emitCardMd(card, card.changelog || []));
  return file;
}

function run(args: string[], stdin?: string) {
  const r = spawnSync("node", [CLI, ...args], { encoding: "utf8", input: stdin });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

// Shapes are built from parts: no literal key in source, no allow-list entry.
const secretShaped = () => ["sk", "live", "abcdef123456"].join("_");

test("exit 0: a valid CARD.md verifies", () => {
  const r = run([tmpCard()]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /verified dna_/);
  assert.match(r.out, /hash and acting_hash reproduce/);
});

test("exit 0: stdin is accepted with '-'", () => {
  const md = emitCardMd(fixture, fixture.changelog || []);
  const r = run(["-", "--quiet"], md);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, "");
});

test("exit 1: a tampered field fails the hash check", () => {
  const md = emitCardMd(fixture, fixture.changelog || []).replace("**Name:** ", "**Name:** Not The Diner ");
  const file = tmpCard();
  fs.writeFileSync(file, md);
  const r = run([file]);
  assert.equal(r.code, 1);
  assert.match(r.err, /hash mismatch/);
});

test("exit 2: a document that is not a CARD.md", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "card-verify-"));
  const file = path.join(dir, "notes.md");
  fs.writeFileSync(file, "# Shopping list\n\n- coffee\n");
  const r = run([file]);
  assert.equal(r.code, 2);
  assert.match(r.err, /parse error/);
});

test("exit 3: usage errors", () => {
  assert.equal(run([]).code, 3, "no input");
  const file = tmpCard();
  assert.equal(run([file, file]).code, 3, "two inputs");
  assert.equal(run(["--frobnicate", file]).code, 3, "unknown flag");
  assert.equal(run(["/nonexistent/CARD.md"]).code, 3, "unreadable file");
  assert.match(run([]).err, /usage: card-verify/);
});

test("exit 4: --secrets refuses a verified document that carries a key", () => {
  const card: any = JSON.parse(JSON.stringify(fixture));
  card.knowledge = [{ title: "Ops", detail: "api key " + secretShaped(), kind: "note" }];
  const file = tmpCard(card);

  // Without the flag the document is simply verified: integrity, not policy.
  assert.equal(run([file]).code, 0);

  const r = run([file, "--secrets"]);
  assert.equal(r.code, 4);
  assert.match(r.err, /secret-shaped content/);
});

test("--json speaks the same codes as the exit status", () => {
  const ok = run([tmpCard(), "--json"]);
  assert.equal(ok.code, 0);
  const parsed = JSON.parse(ok.out);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.code, 0);
  assert.equal(parsed.card.id, fixture.id);

  const missing = run(["/nonexistent/CARD.md", "--json"]);
  assert.equal(missing.code, 3);
  assert.equal(JSON.parse(missing.out).ok, false);
});
