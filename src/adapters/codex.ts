import { createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import { createInterface } from "node:readline";
import { homedir } from "node:os";
import { join } from "node:path";
import { stripHarnessWrappers } from "./clean.ts";
import type { AdapterOptions, AgentAdapter, AgentMessage } from "./types.ts";

function walkJsonl(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    try {
      const s = statSync(full);
      if (s.isDirectory()) walkJsonl(full, out);
      else if (entry.endsWith(".jsonl")) out.push(full);
    } catch {
      // ignore
    }
  }
  return out;
}

function sessionFromName(filePath: string): string {
  const m = filePath.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i);
  return m?.[1] ?? filePath;
}

export function codexAdapter(): AgentAdapter {
  return {
    name: "codex",
    async *messages(options?: AdapterOptions): AsyncGenerator<AgentMessage> {
      const role = options?.role ?? "user";
      const codexHome = join(homedir(), ".codex");
      const files = [
        ...walkJsonl(join(codexHome, "sessions")),
        ...walkJsonl(join(codexHome, "archived_sessions")),
      ];

      const roleNeedle = `"role":"${role}"`;
      const altRoleNeedle = `"role": "${role}"`;
      const textTypes = role === "assistant" ? new Set(["output_text", "text"]) : new Set(["input_text"]);

      for (const filePath of files) {
        const session = sessionFromName(filePath);
        const rl = createInterface({
          input: createReadStream(filePath, { encoding: "utf-8" }),
          crlfDelay: Infinity,
        });

        for await (const line of rl) {
          // Fast substring pre-filter avoids JSON.parse on giant tool/image lines
          if (
            !line.includes('"response_item"') ||
            (!line.includes(roleNeedle) && !line.includes(altRoleNeedle))
          ) {
            continue;
          }
          try {
            const entry = JSON.parse(line);
            if (entry.type !== "response_item") continue;
            const payload = entry.payload;
            if (!payload || payload.role !== role || !Array.isArray(payload.content)) continue;

            const parts = payload.content
              .filter(
                (p: unknown): p is { type: string; text: string } =>
                  typeof p === "object" &&
                  p !== null &&
                  textTypes.has((p as { type: string }).type) &&
                  typeof (p as { text: unknown }).text === "string"
              )
              .map((p: { text: string }) => p.text);

            const raw = parts.join(" ").trim();
            if (!raw) continue;
            const text = role === "user" ? stripHarnessWrappers(raw) : raw;
            if (!text) continue;

            const timestamp = typeof entry.timestamp === "string" ? entry.timestamp : undefined;
            if (options?.since && timestamp && new Date(timestamp) < options.since) {
              continue;
            }

            yield { text, timestamp, session };
          } catch {
            // Skip malformed JSONL lines
          }
        }
      }
    },
  };
}
