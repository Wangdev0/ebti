import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fetchHyperliquidFills, type HyperliquidClient } from "../venues/hyperliquid.js";
import { explainEvent, orderEvents } from "./explain.js";
import { ingest } from "./ingest.js";
import type { RunResult } from "./run.js";
import { dumpJsonl, mergeEvents, parseJsonl } from "./store.js";

export async function runHyperliquid(args: string[], client?: HyperliquidClient): Promise<RunResult> {
  try {
    const { values } = parseArgs({
      args,
      strict: true,
      options: {
        account: { type: "string" },
        out: { type: "string" },
        since: { type: "string" },
        until: { type: "string" },
        coin: { type: "string" },
        testnet: { type: "boolean" },
        append: { type: "boolean" },
        "save-input": { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
    if (values.help) {
      return {
        code: 0,
        stdout: "ebti fetch-hyperliquid --account <public-address> --out <events.jsonl> [--since ISO] [--until ISO] [--coin market] [--testnet] [--save-input file.json] [--append]" + "\n",
        stderr: "",
      };
    }
    if (!values.account || !values.out) {
      throw new Error("fetch-hyperliquid requires --account and --out");
    }
    const save = values["save-input"];
    if (save !== undefined && resolve(save) === resolve(values.out)) {
      throw new Error("--save-input and --out must be different files");
    }
    const existing = values.append && existsSync(values.out)
      ? parseJsonl(readFileSync(values.out, "utf8"))
      : [];
    const bundle = await fetchHyperliquidFills({
      account: values.account,
      testnet: values.testnet ?? false,
      ...(values.since !== undefined ? { since: values.since } : {}),
      ...(values.until !== undefined ? { until: values.until } : {}),
      ...(values.coin !== undefined ? { coin: values.coin } : {}),
    }, client);
    const incoming = ingest(bundle.testnet ? "hyperliquid-testnet" : "hyperliquid", bundle);
    const merged = mergeEvents(existing, incoming);
    if (save !== undefined) {
      saveFile(save, JSON.stringify(bundle, null, 2) + "\n");
    }
    saveFile(values.out, dumpJsonl(orderEvents(merged.events)));
    const lines = orderEvents(incoming).map(explainEvent);
    return {
      code: 0,
      stdout: lines.length ? lines.join("\n") + "\n" : "No records match." + "\n",
      stderr: "wrote " + merged.added + " new, skipped " + merged.skipped + " duplicate, " + merged.events.length + " total" + "\n",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { code: 1, stdout: "", stderr: message + "\n" };
  }
}

function saveFile(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = path + "." + process.pid + ".tmp";
  writeFileSync(temp, content);
  renameSync(temp, path);
}
