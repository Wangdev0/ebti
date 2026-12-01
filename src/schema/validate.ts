import {
  ACTIONS,
  ASSET_KINDS,
  PROOF_METHODS,
  SIDES,
  type AssetRef,
  type EventDraft,
} from "./event.js";
import { isIsoMs } from "./time.js";

const INTEGER = /^(0|[1-9][0-9]*)$/;

export function validateDraft(draft: EventDraft): void {
  requireText(draft.venue, "venue");
  requireText(draft.account, "account");
  if (!ACTIONS.includes(draft.action)) {
    throw new Error(`unknown action ${draft.action}`);
  }
  validateAsset(draft.asset, "asset");
  if (!INTEGER.test(draft.amount)) {
    throw new Error("amount must be a base-unit integer string");
  }
  const hasQuoteAsset = draft.quoteAsset !== undefined;
  const hasQuoteAmount = draft.quoteAmount !== undefined;
  if (hasQuoteAsset !== hasQuoteAmount) {
    throw new Error("quoteAsset and quoteAmount must be set together");
  }
  if (draft.quoteAsset) {
    validateAsset(draft.quoteAsset, "quoteAsset");
  }
  if (draft.quoteAmount !== undefined && !INTEGER.test(draft.quoteAmount)) {
    throw new Error("quoteAmount must be a base-unit integer string");
  }
  if (draft.counterparty !== undefined) {
    requireText(draft.counterparty, "counterparty");
  }
  if (draft.side !== undefined && !SIDES.includes(draft.side)) {
    throw new Error(`unknown side ${draft.side}`);
  }
  if (!isIsoMs(draft.time)) {
    throw new Error("time must be UTC ISO-8601 with milliseconds");
  }
  if (!PROOF_METHODS.includes(draft.proof.method)) {
    throw new Error(`unknown proof method ${draft.proof.method}`);
  }
  requireText(draft.proof.ref, "proof.ref");
}

function validateAsset(asset: AssetRef, label: string): void {
  if (!ASSET_KINDS.includes(asset.kind)) {
    throw new Error(`${label}.kind is invalid`);
  }
  requireText(asset.symbol, `${label}.symbol`);
  requireText(asset.address, `${label}.address`);
  if (asset.tokenId !== undefined) {
    requireText(asset.tokenId, `${label}.tokenId`);
  }
  if (asset.decimals !== undefined && (!Number.isInteger(asset.decimals) || asset.decimals < 0 || asset.decimals > 36)) {
    throw new Error(`${label}.decimals must be an integer from 0 to 36`);
  }
}

function requireText(value: string, label: string): void {
  if (value.trim() === "") {
    throw new Error(`${label} is required`);
  }
}
