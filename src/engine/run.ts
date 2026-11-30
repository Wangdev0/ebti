import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { verifyAll } from "../proof/verify.js";
import { getAdapter } from "../venues/registry.js";
import { ingest } from "./ingest.js";
import { queryEvents, type EventQuery } from "./query.js";
import { dumpJsonl, mergeEvents, parseJsonl } from "./store.js";

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function run(argv: string[]): RunResult {
  try {
    return dispatch(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { code: 1, stdout: "", stderr: `${message}\n` };
  }
}

function dispatch(argv: string[]): RunResult {
  const [command, ...rest] = argv;
  const flags = readFlags(rest);
  if (command === undefined || command === "help" || flags.help) {
    return { code: command === undefined ? 1 : 0, stdout: usage(), stderr: "" };
  }
  if (command === "ingest") {
    return ingestCommand(flags);
  }
  if (command === "query") {
    return queryCommand(flags);
  }
  if (command === "verify") {
    return verifyCommand(flags);
  }
  return { code: 1, stdout: "", stderr: `unknown command ${command}\n${usage()}` };
}

function ingestCommand(flags: Flags): RunResult {
  if (!flags.venue || !flags.input || !flags.out) {
    return { code: 1, stdout: "", stderr: `ingest requires --venue, --input, and --out\n${usage()}` };
  }
  const incoming = ingest(flags.venue, loadRaw(flags.venue, flags.input));
  const existing = flags.append && existsSync(flags.out) ? parseJsonl(readFileSync(flags.out, "utf8")) : [];
  const merged = mergeEvents(existing, incoming);
  mkdirSync(dirname(flags.out), { recursive: true });
  writeFileSync(flags.out, dumpJsonl(merged.events));
  return {
    code: 0,
    stdout: "",
    stderr: `wrote ${merged.added} new, skipped ${merged.skipped} duplicate, ${merged.events.length} total\n`,
  };
}

function queryCommand(flags: Flags): RunResult {
  if (!flags.events) {
    return { code: 1, stdout: "", stderr: `query requires --events\n${usage()}` };
  }
  const query: EventQuery = {};
  if (flags.account) {
    query.account = flags.account;
  }
  if (flags.venue) {
    query.venue = flags.venue;
  }
  if (flags.action) {
    query.action = flags.action;
  }
  if (flags.asset) {
    query.asset = flags.asset;
  }
  if (flags.since) {
    query.since = flags.since;
  }
  if (flags.until) {
    query.until = flags.until;
  }
  return { code: 0, stdout: dumpJsonl(queryEvents(parseJsonl(readFileSync(flags.events, "utf8")), query)), stderr: "" };
}

function verifyCommand(flags: Flags): RunResult {
  if (!flags.events) {
    return { code: 1, stdout: "", stderr: `verify requires --events\n${usage()}` };
  }
  const events = parseJsonl(readFileSync(flags.events, "utf8"));
  const result = verifyAll(events);
  if (result.ok) {
    return { code: 0, stdout: `ok ${events.length}\n`, stderr: "" };
  }
  const lines = result.failures.map((failure) => `fail ${failure.id} ${failure.reason}`);
  lines.push(`checked ${events.length}, failed ${result.failures.length}`);
  return { code: 1, stdout: `${lines.join("\n")}\n`, stderr: "" };
}

function loadRaw(venue: string, path: string): unknown {
  const text = readFileSync(path, "utf8");
  if (getAdapter(venue).id === "file") {
    return { filename: basename(path), csv: text };
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`invalid JSON in ${path}`);
  }
}

interface Flags {
  help: boolean;
  append: boolean;
  venue?: string;
  input?: string;
  out?: string;
  events?: string;
  account?: string;
  action?: string;
  asset?: string;
  since?: string;
  until?: string;
}

function readFlags(args: string[]): Flags {
  const flags: Flags = { help: false, append: false };
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (token === "--help" || token === "-h") {
      flags.help = true;
      continue;
    }
    if (token === "--append") {
      flags.append = true;
      continue;
    }
    const value = args[index + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`missing value for ${token ?? "flag"}`);
    }
    assignFlag(flags, token, value);
    index += 1;
  }
  return flags;
}

function assignFlag(flags: Flags, token: string | undefined, value: string): void {
  switch (token) {
    case "--venue":
      flags.venue = value;
      return;
    case "--input":
      flags.input = value;
      return;
    case "--out":
      flags.out = value;
      return;
    case "--events":
      flags.events = value;
      return;
    case "--account":
      flags.account = value;
      return;
    case "--action":
      flags.action = value;
      return;
    case "--asset":
      flags.asset = value;
      return;
    case "--since":
      flags.since = value;
      return;
    case "--until":
      flags.until = value;
      return;
    default:
      throw new Error(`unknown flag ${token ?? ""}`);
  }
}

function usage(): string {
  return `ebti ingest --venue <solana|robinhood-chain|file> --input <path> --out <events.jsonl> [--append]
ebti query --events <events.jsonl> [--account a] [--venue v] [--action swap] [--asset SYM] [--since ISO] [--until ISO]
ebti verify --events <events.jsonl>
`;
}
