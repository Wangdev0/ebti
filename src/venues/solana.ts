import type { Action, AssetKind, AssetRef, EventDraft } from "../schema/event.js";
import { toIso } from "../schema/time.js";
import type { VenueAdapter } from "./types.js";

const FEE_NOISE = 10_000n;
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;

interface Delta {
  owner: string;
  mint: string;
  symbol: string;
  kind: AssetKind;
  delta: bigint;
  tokenId?: string;
  hint?: Action;
}

interface TxMeta {
  signature: string;
  slot: number;
  time: string;
}

interface CompactDelta {
  owner?: string;
  mint?: string;
  symbol?: string;
  kind?: AssetKind;
  delta?: string;
  tokenId?: string;
  hint?: Action;
}

interface RpcTokenBalance {
  mint?: string;
  owner?: string;
  uiTokenAmount?: { amount?: string; decimals?: number };
}

interface SolanaTx {
  signature?: string;
  slot?: number;
  blockTime?: number;
  deltas?: CompactDelta[];
  meta?: {
    err?: unknown;
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: RpcTokenBalance[];
    postTokenBalances?: RpcTokenBalance[];
  } | null;
  transaction?: {
    message?: {
      accountKeys?: Array<string | { pubkey?: string }>;
    };
  };
}

export const solanaAdapter: VenueAdapter = {
  id: "solana",
  ingest(input: unknown): EventDraft[] {
    const bundle = asRecord(input, "solana input must be an object");
    if (!Array.isArray(bundle.transactions)) {
      throw new Error("solana input requires transactions[]");
    }
    const symbols = readSymbols(bundle.symbols);
    const drafts: EventDraft[] = [];
    for (const tx of bundle.transactions) {
      drafts.push(...draftsFromTx(tx, symbols));
    }
    return drafts;
  },
};

function draftsFromTx(value: unknown, symbols: Record<string, string>): EventDraft[] {
  const tx = asRecord(value, "solana transaction must be an object") as unknown as SolanaTx;
  if (tx.meta && tx.meta.err != null) {
    return [];
  }
  const signature = requiredString(tx.signature, "signature");
  if (!BASE58.test(signature)) {
    throw new Error("solana signature must be base58");
  }
  const slot = requiredInt(tx.slot, "slot");
  if (typeof tx.blockTime !== "number") {
    throw new Error("blockTime is required");
  }
  const meta: TxMeta = { signature, slot, time: toIso(tx.blockTime) };
  const deltas = Array.isArray(tx.deltas)
    ? tx.deltas.map((delta) => parseCompact(delta))
    : deltasFromRpc(tx, symbols);
  const drafts: EventDraft[] = [];
  for (const [owner, rows] of byOwner(deltas)) {
    drafts.push(...toDrafts(owner, rows, meta));
  }
  return drafts;
}

function parseCompact(value: CompactDelta): Delta {
  const mint = requiredString(value.mint, "mint");
  const kind = value.kind ?? (mint === "native" ? "native" : "token");
  const row: Delta = {
    owner: requiredString(value.owner, "owner"),
    mint,
    symbol: value.symbol?.trim() || (kind === "native" ? "SOL" : mint),
    kind,
    delta: signed(requiredString(value.delta, "delta")),
  };
  if (value.tokenId !== undefined) {
    row.tokenId = value.tokenId;
  }
  if (value.hint !== undefined) {
    row.hint = value.hint;
  }
  return row;
}

function deltasFromRpc(tx: SolanaTx, symbols: Record<string, string>): Delta[] {
  const keys = (tx.transaction?.message?.accountKeys ?? []).map((key) =>
    typeof key === "string" ? key : key.pubkey ?? "",
  );
  const deltas: Delta[] = [];
  const pre = tx.meta?.preBalances ?? [];
  const post = tx.meta?.postBalances ?? [];
  for (let index = 0; index < Math.max(pre.length, post.length); index += 1) {
    const before = pre[index];
    const after = post[index];
    const owner = keys[index];
    if (before === undefined || after === undefined || !owner) {
      continue;
    }
    const delta = BigInt(after) - BigInt(before);
    if (delta !== 0n) {
      deltas.push({ owner, mint: "native", symbol: "SOL", kind: "native", delta });
    }
  }
  const earlier = indexTokens(tx.meta?.preTokenBalances);
  const later = indexTokens(tx.meta?.postTokenBalances);
  for (const id of new Set([...earlier.keys(), ...later.keys()])) {
    const before = earlier.get(id);
    const after = later.get(id);
    const owner = after?.owner ?? before?.owner;
    const mint = after?.mint ?? before?.mint;
    if (!owner || !mint) {
      continue;
    }
    const delta = BigInt(after?.amount ?? "0") - BigInt(before?.amount ?? "0");
    if (delta === 0n) {
      continue;
    }
    const decimals = after?.decimals ?? before?.decimals ?? 0;
    const size = delta < 0n ? -delta : delta;
    deltas.push({
      owner,
      mint,
      symbol: symbols[mint] ?? mint,
      kind: decimals === 0 && size === 1n ? "nft" : "token",
      delta,
    });
  }
  return deltas;
}

function indexTokens(balances: RpcTokenBalance[] | undefined): Map<string, { owner: string; mint: string; amount: string; decimals: number }> {
  const map = new Map<string, { owner: string; mint: string; amount: string; decimals: number }>();
  for (const balance of balances ?? []) {
    const owner = balance.owner?.trim() ?? "";
    const mint = balance.mint?.trim() ?? "";
    if (!owner || !mint) {
      continue;
    }
    map.set(`${owner}:${mint}`, {
      owner,
      mint,
      amount: balance.uiTokenAmount?.amount ?? "0",
      decimals: balance.uiTokenAmount?.decimals ?? 0,
    });
  }
  return map;
}

function byOwner(deltas: Delta[]): Map<string, Delta[]> {
  const map = new Map<string, Delta[]>();
  for (const delta of deltas) {
    const list = map.get(delta.owner) ?? [];
    list.push(delta);
    map.set(delta.owner, list);
  }
  return map;
}

function toDrafts(owner: string, deltas: Delta[], meta: TxMeta): EventDraft[] {
  const rows = deltas.filter((row) => row.delta !== 0n && !(row.kind === "native" && abs(row.delta) <= FEE_NOISE));
  if (rows.length === 0) {
    return [];
  }
  const proof = {
    method: "signature" as const,
    ref: meta.signature,
    block: String(meta.slot),
    chainId: "solana",
  };
  const incoming = rows.filter((row) => row.delta > 0n);
  const outgoing = rows.filter((row) => row.delta < 0n);
  if (incoming.length === 1 && outgoing.length === 1 && incoming[0] && outgoing[0]) {
    return [
      {
        venue: "solana",
        account: owner,
        action: "swap",
        asset: assetOf(incoming[0]),
        amount: abs(incoming[0].delta).toString(),
        quoteAsset: assetOf(outgoing[0]),
        quoteAmount: abs(outgoing[0].delta).toString(),
        time: meta.time,
        proof,
      },
    ];
  }
  return rows.map((row) => ({
    venue: "solana",
    account: owner,
    action: row.delta > 0n && row.hint ? row.hint : "transfer",
    asset: assetOf(row),
    amount: abs(row.delta).toString(),
    time: meta.time,
    proof,
  }));
}

function assetOf(row: Delta): AssetRef {
  return {
    kind: row.kind,
    symbol: row.symbol,
    address: row.mint,
    ...(row.tokenId !== undefined ? { tokenId: row.tokenId } : {}),
  };
}

function abs(value: bigint): bigint {
  return value < 0n ? -value : value;
}

function signed(value: string): bigint {
  if (!/^-?(0|[1-9][0-9]*)$/.test(value)) {
    throw new Error(`delta must be an integer, got ${value}`);
  }
  return BigInt(value);
}

function readSymbols(value: unknown): Record<string, string> {
  if (value === undefined) {
    return {};
  }
  const record = asRecord(value, "symbols must be an object");
  const symbols: Record<string, string> = {};
  for (const [key, entry] of Object.entries(record)) {
    if (typeof entry === "string") {
      symbols[key] = entry;
    }
  }
  return symbols;
}

function asRecord(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(message);
  }
  return value as Record<string, unknown>;
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} is required`);
  }
  return value.trim();
}

function requiredInt(value: unknown, label: string): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(number) || number < 0) {
    throw new Error(`${label} must be a non-negative integer`);
  }
  return number;
}
