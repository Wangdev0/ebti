import { createHash } from "node:crypto";
import { canonicalize } from "../schema/canonical.js";
import type { AssetRef, EventDraft, MarketEvent } from "../schema/event.js";
import { validateDraft } from "../schema/validate.js";

export function contentHash(draft: EventDraft): string {
  return createHash("sha256").update(canonicalize(bodyOf(draft))).digest("hex");
}

export function seal(draft: EventDraft): MarketEvent {
  validateDraft(draft);
  const hash = contentHash(draft);
  return {
    id: hash,
    venue: draft.venue,
    account: draft.account,
    action: draft.action,
    asset: draft.asset,
    amount: draft.amount,
    ...(draft.quoteAsset ? { quoteAsset: draft.quoteAsset } : {}),
    ...(draft.quoteAmount !== undefined ? { quoteAmount: draft.quoteAmount } : {}),
    ...(draft.counterparty !== undefined ? { counterparty: draft.counterparty } : {}),
    ...(draft.side !== undefined ? { side: draft.side } : {}),
    time: draft.time,
    proof: {
      ...draft.proof,
      contentHash: hash,
    },
  };
}

export function draftFromEvent(event: MarketEvent): EventDraft {
  const proof: EventDraft["proof"] = {
    method: event.proof.method,
    ref: event.proof.ref,
  };
  if (event.proof.block !== undefined) {
    proof.block = event.proof.block;
  }
  if (event.proof.chainId !== undefined) {
    proof.chainId = event.proof.chainId;
  }
  const draft: EventDraft = {
    venue: event.venue,
    account: event.account,
    action: event.action,
    asset: copyAsset(event.asset),
    amount: event.amount,
    time: event.time,
    proof,
  };
  if (event.quoteAsset) {
    draft.quoteAsset = copyAsset(event.quoteAsset);
  }
  if (event.quoteAmount !== undefined) {
    draft.quoteAmount = event.quoteAmount;
  }
  if (event.counterparty !== undefined) {
    draft.counterparty = event.counterparty;
  }
  if (event.side !== undefined) {
    draft.side = event.side;
  }
  return draft;
}

function bodyOf(draft: EventDraft): Record<string, unknown> {
  const proof: Record<string, string> = {
    method: draft.proof.method,
    ref: draft.proof.ref,
  };
  if (draft.proof.block !== undefined) {
    proof.block = draft.proof.block;
  }
  if (draft.proof.chainId !== undefined) {
    proof.chainId = draft.proof.chainId;
  }
  const body: Record<string, unknown> = {
    account: draft.account,
    action: draft.action,
    amount: draft.amount,
    asset: assetBody(draft.asset),
    proof,
    time: draft.time,
    venue: draft.venue,
  };
  if (draft.counterparty !== undefined) {
    body.counterparty = draft.counterparty;
  }
  if (draft.side !== undefined) {
    body.side = draft.side;
  }
  if (draft.quoteAmount !== undefined) {
    body.quoteAmount = draft.quoteAmount;
  }
  if (draft.quoteAsset !== undefined) {
    body.quoteAsset = assetBody(draft.quoteAsset);
  }
  return body;
}

function assetBody(asset: AssetRef): Record<string, string | number> {
  const body: Record<string, string | number> = {
    address: asset.address,
    kind: asset.kind,
    symbol: asset.symbol,
  };
  if (asset.decimals !== undefined) {
    body.decimals = asset.decimals;
  }
  if (asset.tokenId !== undefined) {
    body.tokenId = asset.tokenId;
  }
  return body;
}

function copyAsset(asset: AssetRef): AssetRef {
  return {
    kind: asset.kind,
    symbol: asset.symbol,
    address: asset.address,
    ...(asset.decimals !== undefined ? { decimals: asset.decimals } : {}),
    ...(asset.tokenId !== undefined ? { tokenId: asset.tokenId } : {}),
  };
}
