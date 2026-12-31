import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { verifyAll } from "../proof/verify.js";
import type { MarketEvent } from "../schema/event.js";
import { getAdapter } from "../venues/registry.js";
import { explainEvent, orderEvents, reportEvents } from "./explain.js";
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
  if (command === "build") {
    return buildCommand(flags);
  }
  if (command === "ingest") {
    return ingestCommand(flags);
  }
  if (command === "show") {
    return showCommand(flags);
  }
  if (command === "report") {
    return reportCommand(flags);
  }
  if (command === "query") {
    return queryCommand(flags);
  }
  if (command === "verify") {
    return verifyCommand(flags);
  }
  return { code: 1, stdout: "", stderr: `unknown command ${command}\n${usage()}` };
}

function buildCommand(flags: Flags): RunResult {
  if (!flags.out) {
    return { code: 1, stdout: "", stderr: `build requires --out\n${usage()}` };
  }
  if (flags.solana.length + flags.robinhood.length + flags.file.length === 0) {
    return { code: 1, stdout: "", stderr: `build needs --solana, --robinhood, or --file\n${usage()}` };
  }
  let events: MarketEvent[] = [];
  const take = (venue: string, paths: string[]): void => {
    for (const path of paths) {
      events = mergeEvents(events, ingest(venue, loadRaw(venue, path))).events;
    }
  };
  take("solana", flags.solana);
  take("robinhood-chain", flags.robinhood);
  take("file", flags.file);
  return writeEvents(flags.out, orderEvents(events), true);
}

function ingestCommand(flags: Flags): RunResult {
  if (!flags.venue || !flags.input || !flags.out) {
    return { code: 1, stdout: "", stderr: `ingest requires --venue, --input, and --out\n${usage()}` };
  }
  const incoming = ingest(flags.venue, loadRaw(flags.venue, flags.input));
  const existing = flags.append && existsSync(flags.out) ? parseJsonl(readFileSync(flags.out, "utf8")) : [];
  const merged = mergeEvents(existing, incoming);
  writeEvents(flags.out, orderEvents(merged.events), false);
  return {
    code: 0,
    stdout: "",
    stderr: `wrote ${merged.added} new, skipped ${merged.skipped} duplicate, ${merged.events.length} total\n`,
  };
}

function writeEvents(path: string, events: MarketEvent[], story: boolean): RunResult {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, dumpJsonl(events));
  return {
    code: 0,
    stdout: story ? reportEvents(events) : "",
    stderr: `wrote ${events.length} ${events.length === 1 ? "record" : "records"}\n`,
  };
}

function showCommand(flags: Flags): RunResult {
  const loaded = loadFiltered(flags);
  if (loaded.code !== 0 || !loaded.events) {
    return { code: loaded.code, stdout: "", stderr: loaded.stderr };
  }
  const lines = orderEvents(loaded.events).map(explainEvent);
  return { code: 0, stdout: lines.length === 0 ? "No records match.\n" : `${lines.join("\n")}\n`, stderr: "" };
}

function reportCommand(flags: Flags): RunResult {
  const loaded = loadFiltered(flags);
  if (loaded.code !== 0 || !loaded.events) {
    return { code: loaded.code, stdout: "", stderr: loaded.stderr };
  }
  return { code: 0, stdout: reportEvents(loaded.events), stderr: "" };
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
    const noun = events.length === 1 ? "record matches" : "records match";
    return { code: 0, stdout: `All ${events.length} ${noun} their proof.\n`, stderr: "" };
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
  solana: string[];
  robinhood: string[];
  file: string[];
}

function readFlags(args: string[]): Flags {
  const flags: Flags = { help: false, append: false, solana: [], robinhood: [], file: [] };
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
    case "--solana":
      flags.solana.push(value);
      return;
    case "--robinhood":
      flags.robinhood.push(value);
      return;
    case "--file":
      flags.file.push(value);
      return;
    default:
      throw new Error(`unknown flag ${token ?? ""}`);
  }
}

function loadFiltered(flags: Flags): { code: number; stderr: string; events?: MarketEvent[] } {
  if (!flags.events) {
    return { code: 1, stderr: `this command requires --events\n${usage()}` };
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
  return { code: 0, stderr: "", events: queryEvents(parseJsonl(readFileSync(flags.events, "utf8")), query) };
}

function usage(): string {
  return `ebti build --out <events.jsonl> [--solana f] [--robinhood f] [--file f]
ebti fetch-hyperliquid --account <public-address> --out <events.jsonl> [--since ISO] [--until ISO] [--coin market] [--testnet] [--save-input file.json] [--append]
ebti show --events <events.jsonl> [--account a] [--venue v] [--action swap] [--asset SYM]
ebti report --events <events.jsonl>
ebti verify --events <events.jsonl>
ebti query --events <events.jsonl> [--account a] [--venue v] [--action swap] [--asset SYM] [--since ISO] [--until ISO]
ebti ingest --venue <solana|robinhood-chain|hyperliquid|hyperliquid-testnet|file> --input <path> --out <events.jsonl> [--append]
`;
}
