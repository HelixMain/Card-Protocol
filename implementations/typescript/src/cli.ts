#!/usr/bin/env node
/**
 * card-verify: a thin wrapper over verifyCardMd.
 *
 * It exists so a person or a CI job can check a CARD.md without writing code.
 * It contains no parsing, no hashing and no policy of its own: every decision
 * is made by verifyCardMd and findSecretMaterial. If this file ever starts to
 * interpret CARD.md, that is the bug.
 *
 * Exit codes (documented in README.md and API-SURFACE.md):
 *   0  verified: hash and acting_hash both reproduce
 *   1  integrity failure: the document parsed, a hash does not match
 *   2  unreadable document: parse or frontmatter-format error
 *   3  usage error: no input, too many inputs, unknown flag, unreadable file
 *   4  secret-shaped content found (only with --secrets)
 */
import { readFileSync } from "fs";
import { verifyCardMd } from "./card-md-parse";
import { findSecretMaterial } from "./provider-ports";

export const EXIT = {
  VERIFIED: 0,
  INTEGRITY: 1,
  UNREADABLE: 2,
  USAGE: 3,
  SECRETS: 4,
} as const;

export interface CliResult {
  code: number;
  message: string;
  card?: any;
}

const USAGE =
  "usage: card-verify <CARD.md | -> [--secrets] [--json] [--quiet]\n" +
  "  - reads stdin\n" +
  "  exit 0 verified, 1 integrity failure, 2 unreadable document,\n" +
  "       3 usage error, 4 secret-shaped content found with --secrets";

export function runCli(argv: string[], readStdin: () => string): CliResult {
  const args = argv.slice();
  const flags = new Set<string>();
  const paths: string[] = [];
  for (const arg of args) {
    if (arg === "--secrets" || arg === "--json" || arg === "--quiet") flags.add(arg);
    else if (arg === "--help" || arg === "-h") flags.add("--help");
    else if (arg.startsWith("--")) return { code: EXIT.USAGE, message: `unknown flag: ${arg}\n${USAGE}` };
    else paths.push(arg);
  }

  if (flags.has("--help")) return { code: EXIT.VERIFIED, message: USAGE };
  if (paths.length === 0) return { code: EXIT.USAGE, message: USAGE };
  if (paths.length > 1) return { code: EXIT.USAGE, message: "exactly one document per run\n" + USAGE };

  const source = paths[0];
  let md: string;
  try {
    md = source === "-" ? readStdin() : readFileSync(source, "utf8");
  } catch (e: any) {
    return { code: EXIT.USAGE, message: `cannot read ${source}: ${e.message}` };
  }

  const result = verifyCardMd(md);
  if (!result.ok) {
    const code = result.reason.startsWith("parse error: ") ? EXIT.UNREADABLE : EXIT.INTEGRITY;
    return { code, message: result.reason };
  }

  const card = result.card;
  // Opt-in only: verification is about integrity, and a verified document can
  // still carry a key its author should not publish.
  if (flags.has("--secrets")) {
    const found = findSecretMaterial(card);
    if (found.length)
      return {
        code: EXIT.SECRETS,
        message: "secret-shaped content: " + found.join(", "),
        card,
      };
  }

  const label = `${card.id} v${card.version}`;
  return {
    code: EXIT.VERIFIED,
    message: flags.has("--quiet") ? "" : `verified ${label}: hash and acting_hash reproduce`,
    card,
  };
}

export function main(argv: string[] = process.argv.slice(2)): number {
  const wantsJson = argv.includes("--json");
  const result = runCli(argv, () => readFileSync(0, "utf8"));
  if (wantsJson)
    process.stdout.write(
      JSON.stringify({ ok: result.code === EXIT.VERIFIED, code: result.code, message: result.message, card: result.card }) + "\n"
    );
  else if (result.message) (result.code === EXIT.VERIFIED ? process.stdout : process.stderr).write(result.message + "\n");
  return result.code;
}

if (require.main === module) process.exit(main());
