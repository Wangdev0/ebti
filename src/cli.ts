#!/usr/bin/env node
import { run } from "./engine/run.js";

const args = process.argv.slice(2);
let result;
if (args[0] === "fetch-hyperliquid") {
  const { runHyperliquid } = await import("./engine/hyperliquid.js");
  result = await runHyperliquid(args.slice(1));
} else {
  result = run(args);
}
if (result.stdout) {
  process.stdout.write(result.stdout);
}
if (result.stderr) {
  process.stderr.write(result.stderr);
}
process.exit(result.code);
