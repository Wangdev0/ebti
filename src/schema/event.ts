export const ACTIONS = [
  "buy",
  "sell",
  "swap",
  "mint",
  "transfer",
  "list",
  "cancel",
  "fill",
  "open",
  "close",
  "liquidate",
  "fund",
  "settle",
  "redeem",
] as const;

export type Action = (typeof ACTIONS)[number];

export const SIDES = ["long", "short"] as const;

export type Side = (typeof SIDES)[number];

export const ASSET_KINDS = ["native", "token", "nft"] as const;

export type AssetKind = (typeof ASSET_KINDS)[number];

export const PROOF_METHODS = ["signature", "log", "source"] as const;

export type ProofMethod = (typeof PROOF_METHODS)[number];

export interface AssetRef {
  kind: AssetKind;
  symbol: string;
  address: string;
  tokenId?: string;
  decimals?: number;
}

export interface ProofAnchor {
  method: ProofMethod;
  ref: string;
  block?: string;
  chainId?: string;
}

export interface Proof extends ProofAnchor {
  contentHash: string;
}

export interface MarketEvent {
  id: string;
  venue: string;
  account: string;
  action: Action;
  asset: AssetRef;
  amount: string;
  quoteAsset?: AssetRef;
  quoteAmount?: string;
  counterparty?: string;
  side?: Side;
  time: string;
  proof: Proof;
}

export interface EventDraft {
  venue: string;
  account: string;
  action: Action;
  asset: AssetRef;
  amount: string;
  quoteAsset?: AssetRef;
  quoteAmount?: string;
  counterparty?: string;
  side?: Side;
  time: string;
  proof: ProofAnchor;
}
