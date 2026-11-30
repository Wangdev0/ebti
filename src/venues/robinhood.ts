import { ACTIONS, type Action, type AssetKind, type AssetRef, type EventDraft } from "../schema/event.js";
import { toIso } from "../schema/time.js";
import type { VenueAdapter } from "./types.js";

export const ROBINHOOD_CHAIN_ID = "4663";
const ZERO = "0x0000000000000000000000000000000000000000";
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const TX_HASH = /^0x[0-9a-fA-F]{64}$/;

interface RhLog {
  txHash: string;
  blockNumber: string;
  timestamp: string;
  from: string;
  to: string;
  token: string;
  symbol: string;
  amount: string;
  kind: AssetKind;
  tokenId?: string;
  action?: Action;
  account?: string;
}

export const robinhoodAdapter: VenueAdapter = {
  id: "robinhood-chain",
  ingest(input: unknown): EventDraft[] {
    const bundle = asRecord(input, "robinhood input must be an object");
    const chainId = typeof bundle.chainId === "string" && bundle.chainId.trim() !== ""
      ? bundle.chainId.trim()
      : ROBINHOOD_CHAIN_ID;
    const rows = Array.isArray(bundle.events)
      ? bundle.events
      : Array.isArray(bundle.transfers)
        ? bundle.transfers
        : undefined;
    if (!rows) {
      throw new Error("robinhood input requires events[] or transfers[]");
    }
    const logs = rows.map(parseLog);
    const drafts = logs.filter((log) => log.action).map((log) => explicitDraft(log, chainId));
    const inferred = logs.filter((log) => !log.action);
    const grouped = new Map<string, RhLog[]>();
    for (const log of inferred) {
      const list = grouped.get(log.txHash) ?? [];
      list.push(log);
      grouped.set(log.txHash, list);
    }
    for (const group of grouped.values()) {
      drafts.push(...inferredDrafts(group, chainId));
    }
    return drafts;
  },
};

function parseLog(value: unknown): RhLog {
  const log = asRecord(value, "robinhood event must be an object");
  if (log.timestamp === undefined || (typeof log.timestamp !== "string" && typeof log.timestamp !== "number")) {
    throw new Error("timestamp is required");
  }
  if (log.blockNumber === undefined || (typeof log.blockNumber !== "string" && typeof log.blockNumber !== "number")) {
    throw new Error("blockNumber is required");
  }
  const kind = isKind(log.kind) ? log.kind : "token";
  const parsed: RhLog = {
    txHash: normalizeTx(requiredString(log.txHash, "txHash")),
    blockNumber: String(log.blockNumber),
    timestamp: toIso(log.timestamp),
    from: normalizeAddress(requiredString(log.from, "from")),
    to: normalizeAddress(requiredString(log.to, "to")),
    token: kind === "native" ? "native" : normalizeAddress(requiredString(log.token, "token")),
    symbol: requiredString(log.symbol, "symbol"),
    amount: integerString(requiredString(log.amount, "amount")),
    kind,
  };
  if (typeof log.tokenId === "string") {
    parsed.tokenId = log.tokenId;
  }
  if (typeof log.action === "string") {
    if (!isAction(log.action)) {
      throw new Error(`unknown action ${log.action}`);
    }
    parsed.action = log.action;
  }
  if (typeof log.account === "string") {
    parsed.account = normalizeAddress(log.account);
  }
  return parsed;
}

function explicitDraft(log: RhLog, chainId: string): EventDraft {
  return {
    venue: "robinhood-chain",
    account: log.account ?? log.from,
    action: log.action ?? "transfer",
    asset: assetOf(log),
    amount: log.amount,
    counterparty: log.to,
    time: log.timestamp,
    proof: proofOf(log, chainId),
  };
}

function inferredDrafts(logs: RhLog[], chainId: string): EventDraft[] {
  const accounts = new Set<string>();
  for (const log of logs) {
    accounts.add(log.from);
    accounts.add(log.to);
  }
  const drafts: EventDraft[] = [];
  for (const account of accounts) {
    if (account === ZERO) {
      continue;
    }
    const incoming = logs.filter((log) => log.to === account);
    const outgoing = logs.filter((log) => log.from === account);
    const received = incoming[0];
    const spent = outgoing[0];
    if (incoming.length === 1 && outgoing.length === 1 && received && spent && assetKey(received) !== assetKey(spent)) {
      drafts.push({
        venue: "robinhood-chain",
        account,
        action: "swap",
        asset: assetOf(received),
        amount: received.amount,
        quoteAsset: assetOf(spent),
        quoteAmount: spent.amount,
        time: received.timestamp,
        proof: proofOf(received, chainId),
      });
      continue;
    }
    for (const log of incoming) {
      drafts.push(leg(account, log.from === ZERO ? "mint" : "transfer", log, log.from, chainId));
    }
    for (const log of outgoing) {
      drafts.push(leg(account, "transfer", log, log.to, chainId));
    }
  }
  return drafts;
}

function leg(account: string, action: Action, log: RhLog, counterparty: string, chainId: string): EventDraft {
  return {
    venue: "robinhood-chain",
    account,
    action,
    asset: assetOf(log),
    amount: log.amount,
    counterparty,
    time: log.timestamp,
    proof: proofOf(log, chainId),
  };
}

function proofOf(log: RhLog, chainId: string): EventDraft["proof"] {
  return { method: "log", ref: log.txHash, block: log.blockNumber, chainId };
}

function assetOf(log: RhLog): AssetRef {
  return {
    kind: log.kind,
    symbol: log.symbol,
    address: log.kind === "native" ? "native" : log.token,
    ...(log.tokenId !== undefined ? { tokenId: log.tokenId } : {}),
  };
}

function assetKey(log: RhLog): string {
  return `${log.kind}:${log.token}:${log.tokenId ?? ""}`;
}

function normalizeAddress(value: string): string {
  if (!ADDRESS.test(value)) {
    throw new Error(`address must be a 20-byte hex address, got ${value}`);
  }
  return value.toLowerCase();
}

function normalizeTx(value: string): string {
  if (!TX_HASH.test(value)) {
    throw new Error("tx hash must be 32 bytes hex");
  }
  return value.toLowerCase();
}

function integerString(value: string): string {
  if (!/^[0-9]+$/.test(value)) {
    throw new Error("amount must be a base-unit integer");
  }
  return BigInt(value).toString();
}

function isAction(value: string): value is Action {
  return (ACTIONS as readonly string[]).includes(value);
}

function isKind(value: unknown): value is AssetKind {
  return value === "native" || value === "token" || value === "nft";
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} is required`);
  }
  return value.trim();
}

function asRecord(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(message);
  }
  return value as Record<string, unknown>;
}
