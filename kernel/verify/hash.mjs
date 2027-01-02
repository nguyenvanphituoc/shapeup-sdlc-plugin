#!/usr/bin/env node
// hash — CLI subcommand `harness.mjs verify hash <path…> [--cwd <dir>]`.
//
// Prints `<sha256>  <path>` for each file, as it is on disk now. A verdict cites the digest of the evidence it rests
// on, and the kernel grant is all a headless worker is sure to have: a shell hashing tool is not in it.
// EXIT CODES: 0 every file hashed · 1 a path could not be read · 2 usage
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runArgs } from "../core/argv.mjs";

export const ARGV_SPEC = {
  usage: "harness.mjs verify hash <path…> [--cwd <dir>]",
  _: { arity: 1, name: "<path…>" },
  cwd: { type: "path" },
};

export function cli(rawArgv) {
  const args = runArgs(ARGV_SPEC, rawArgv);
  let failed = 0;
  for (const path of args._) {
    try {
      console.log(`${createHash("sha256").update(readFileSync(resolve(args.cwd || process.cwd(), path))).digest("hex")}  ${path}`);
    } catch (e) {
      failed++;
      console.error(`verify hash: ${path}: ${e.code ?? e.message}`);
    }
  }
  process.exit(failed ? 1 : 0);
}
