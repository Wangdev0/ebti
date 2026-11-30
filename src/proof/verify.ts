import { contentHash, draftFromEvent } from "./anchor.js";
import type { MarketEvent, ProofMethod } from "../schema/event.js";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;
const TX_HASH = /^0x[0-9a-fA-F]{64}$/;

export interface VerifyResult {
  ok: boolean;
  reason?: string;
}

export function verify(event: MarketEvent): VerifyResult {
  const hash = contentHash(draftFromEvent(event));
  if (hash !== event.proof.contentHash) {
    return { ok: false, reason: "content hash mismatch" };
  }
  if (hash !== event.id) {
    return { ok: false, reason: "id is not the content hash" };
  }
  const anchor = anchorError(event);
  if (anchor) {
    return { ok: false, reason: anchor };
  }
  return { ok: true };
}

export function verifyAll(events: MarketEvent[]): {
  ok: boolean;
  failures: Array<{ id: string; reason: string }>;
} {
  const failures: Array<{ id: string; reason: string }> = [];
  for (const event of events) {
    const result = verify(event);
    if (!result.ok) {
      failures.push({ id: event.id, reason: result.reason ?? "invalid" });
    }
  }
  return { ok: failures.length === 0, failures };
}

function anchorError(event: MarketEvent): string | undefined {
  const method: ProofMethod = event.proof.method;
  switch (method) {
    case "source":
      return event.proof.ref.includes(":")
        ? undefined
        : "source proof ref must be file:line";
    case "signature":
      return chainRefError(event, "signature");
    case "log":
      return chainRefError(event, "log");
    default: {
      const unexpected: never = method;
      return `unsupported proof method ${String(unexpected)}`;
    }
  }
}

function chainRefError(event: MarketEvent, kind: "signature" | "log"): string | undefined {
  if (!event.proof.chainId) {
    return "chain proof requires chainId";
  }
  if (event.proof.chainId === "solana" || kind === "signature") {
    if (event.proof.ref.startsWith("0x")) {
      return TX_HASH.test(event.proof.ref) ? undefined : "transaction hash must be 32 bytes hex";
    }
    return BASE58.test(event.proof.ref) ? undefined : "solana signature is not base58";
  }
  return TX_HASH.test(event.proof.ref) ? undefined : "transaction hash must be 32 bytes hex";
}
