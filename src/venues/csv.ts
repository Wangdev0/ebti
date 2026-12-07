import { ACTIONS, type Action, type AssetKind, type EventDraft } from "../schema/event.js";
import { toIso } from "../schema/time.js";
import type { VenueAdapter } from "./types.js";

const REQUIRED = ["time", "account", "action", "asset_symbol", "asset_address", "asset_kind", "amount"] as const;

export const csvAdapter: VenueAdapter = {
  id: "file",
  ingest(input: unknown): EventDraft[] {
    const source = readSource(input);
    const rows = parseCsv(source.csv);
    if (rows.length === 0) {
      throw new Error("csv is empty");
    }
    const header = rows[0]?.map((item) => item.trim()) ?? [];
    const index = Object.fromEntries(header.map((name, position) => [name, position]));
    for (const column of REQUIRED) {
      if (index[column] === undefined) {
        throw new Error(`csv missing column ${column}`);
      }
    }
    const drafts: EventDraft[] = [];
    for (let position = 1; position < rows.length; position += 1) {
      drafts.push(draftFromRow(rows[position] ?? [], index, source.filename, position + 1));
    }
    return drafts;
  },
};

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index] ?? "";
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((item) => item.trim() !== ""));
}

function draftFromRow(row: string[], index: Record<string, number>, filename: string, line: number): EventDraft {
  const action = requiredCell(row, index, "action");
  if (!isAction(action)) {
    throw new Error(`unknown action ${action}`);
  }
  const kind = requiredCell(row, index, "asset_kind");
  if (!isKind(kind)) {
    throw new Error(`asset_kind is invalid: ${kind}`);
  }
  const quoteSymbol = cell(row, index, "quote_symbol");
  const quoteAddress = cell(row, index, "quote_address");
  const quoteKind = cell(row, index, "quote_kind");
  const quoteAmount = cell(row, index, "quote_amount");
  const hasQuote = [quoteSymbol, quoteAddress, quoteKind, quoteAmount].some((value) => value !== "");
  const assetDecimals = optionalDecimals(cell(row, index, "asset_decimals"));
  const draft: EventDraft = {
    venue: cell(row, index, "venue") || "file",
    account: requiredCell(row, index, "account"),
    action,
    asset: {
      kind,
      symbol: requiredCell(row, index, "asset_symbol"),
      address: requiredCell(row, index, "asset_address"),
      ...(cell(row, index, "asset_token_id") ? { tokenId: cell(row, index, "asset_token_id") } : {}),
      ...(assetDecimals !== undefined ? { decimals: assetDecimals } : {}),
    },
    amount: integerString(requiredCell(row, index, "amount"), "amount"),
    time: toIso(requiredCell(row, index, "time")),
    proof: {
      method: "source",
      ref: cell(row, index, "proof_ref") || `${filename}:${line}`,
    },
  };
  if (hasQuote) {
    if (!isKind(quoteKind)) {
      throw new Error("quote_kind is invalid");
    }
    const quoteDecimals = optionalDecimals(cell(row, index, "quote_decimals"));
    draft.quoteAsset = {
      kind: quoteKind,
      symbol: quoteSymbol,
      address: quoteAddress,
      ...(quoteDecimals !== undefined ? { decimals: quoteDecimals } : {}),
    };
    draft.quoteAmount = integerString(quoteAmount, "quote_amount");
  }
  const counterparty = cell(row, index, "counterparty");
  if (counterparty) {
    draft.counterparty = counterparty;
  }
  const side = cell(row, index, "side");
  if (side) {
    if (side !== "long" && side !== "short") {
      throw new Error(`unknown side ${side}`);
    }
    draft.side = side;
  }
  return draft;
}

function readSource(input: unknown): { filename: string; csv: string } {
  if (typeof input === "string") {
    return { filename: "file", csv: input };
  }
  if (!input || typeof input !== "object" || typeof (input as { csv?: unknown }).csv !== "string") {
    throw new Error("file input requires csv text");
  }
  const record = input as { filename?: unknown; csv: string };
  const filename = typeof record.filename === "string" && record.filename.trim() !== "" ? record.filename.trim() : "file";
  return { filename, csv: record.csv };
}

function cell(row: string[], index: Record<string, number>, name: string): string {
  const position = index[name];
  if (position === undefined) {
    return "";
  }
  return (row[position] ?? "").trim();
}

function requiredCell(row: string[], index: Record<string, number>, name: string): string {
  const value = cell(row, index, name);
  if (value === "") {
    throw new Error(`csv missing ${name}`);
  }
  return value;
}

function isAction(value: string): value is Action {
  return (ACTIONS as readonly string[]).includes(value);
}

function isKind(value: string): value is AssetKind {
  return value === "native" || value === "token" || value === "nft";
}

function optionalDecimals(value: string): number | undefined {
  if (value === "") {
    return undefined;
  }
  if (!/^(0|[1-9][0-9]*)$/.test(value)) {
    throw new Error("decimals must be an integer");
  }
  const decimals = Number(value);
  if (decimals > 36) {
    throw new Error("decimals must be from 0 to 36");
  }
  return decimals;
}

function integerString(value: string, label: string): string {
  if (!/^[0-9]+$/.test(value)) {
    throw new Error(`${label} must be a base-unit integer`);
  }
  return BigInt(value).toString();
}
