import { antigravityAdapter } from "./antigravity.ts";
import { clineAdapter } from "./cline.ts";
import { codexAdapter } from "./codex.ts";
import { cursorAdapter } from "./cursor.ts";
import { opencodeAdapter } from "./opencode.ts";
import { ampAdapter, claudeAdapter, gooseAdapter, piAdapter } from "./others.ts";
import { t3codeAdapter } from "./t3code.ts";
import type { AgentAdapter } from "./types.ts";
import { zedAdapter } from "./zed.ts";

export type { AdapterOptions, AgentAdapter, AgentMessage } from "./types.ts";

/**
 * Order matters for cross-agent deduplication:
 * t3code goes FIRST so messages routed through T3 Code keep their T3 Code + provider attribution,
 * while standalone sessions in opencode/codex/cursor/antigravity/cline/zed are counted under their own agent.
 */
const ADAPTERS: Record<string, () => AgentAdapter> = {
  t3code: t3codeAdapter,
  opencode: opencodeAdapter,
  codex: codexAdapter,
  cursor: cursorAdapter,
  antigravity: antigravityAdapter,
  zed: zedAdapter,
  cline: clineAdapter,
  claude: claudeAdapter,
  amp: ampAdapter,
  pi: piAdapter,
  goose: gooseAdapter,
};

export const ADAPTER_NAMES = Object.keys(ADAPTERS);

export function createAdapter(name: string): AgentAdapter {
  const factory = ADAPTERS[name];
  if (!factory) {
    throw new Error(`Unknown adapter: ${name} (available: ${ADAPTER_NAMES.join(", ")})`);
  }
  return factory();
}

export function allAdapters(): AgentAdapter[] {
  return Object.values(ADAPTERS).map((f) => f());
}
