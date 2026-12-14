import { Database } from "bun:sqlite";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { stripHarnessWrappers } from "./clean.ts";
import type { AdapterOptions, AgentAdapter, AgentMessage } from "./types.ts";

function getZedBase(): string {
  if (process.platform === "darwin") {
    return join(homedir(), "Library", "Application Support", "Zed");
  }
  return join(process.env["XDG_DATA_HOME"] ?? join(homedir(), ".local", "share"), "zed");
}

function extractZedText(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const part of content) {
      if (typeof part === "string") {
        parts.push(part);
      } else if (typeof part === "object" && part !== null) {
        const rec = part as Record<string, unknown>;
        if (typeof rec["Text"] === "string") parts.push(rec["Text"]);
        else if (typeof rec["text"] === "string") parts.push(rec["text"]);
      }
    }
    return parts.length > 0 ? parts.join("\n") : null;
  }
  return null;
}

export function zedAdapter(): AgentAdapter {
  return {
    name: "zed",
    async *messages(options?: AdapterOptions): AsyncGenerator<AgentMessage> {
      const role = options?.role ?? "user";
      const base = getZedBase();

      // 1. Modern Zed threads/threads.db (zstd-compressed JSON)
      const threadsDb = join(base, "threads", "threads.db");
      if (existsSync(threadsDb)) {
        let db: Database;
        try {
          db = new Database(threadsDb, { readonly: true, create: false });
          const rows = db
            .query("SELECT id, updated_at, data_type, data FROM threads")
            .all() as Array<{
              id: string;
              updated_at: string | null;
              data_type: string;
              data: Uint8Array | string;
            }>;

          for (const row of rows) {
            try {
              let jsonStr: string;
              if (row.data_type === "zstd" && row.data instanceof Uint8Array) {
                const decompressed = Bun.zstdDecompressSync(row.data);
                jsonStr = Buffer.from(decompressed).toString("utf-8");
              } else if (typeof row.data === "string") {
                jsonStr = row.data;
              } else {
                continue;
              }

              const parsed = JSON.parse(jsonStr);
              const messages = Array.isArray(parsed?.messages) ? parsed.messages : [];
              const timestamp = row.updated_at ?? parsed?.updated_at ?? undefined;
              if (options?.since && timestamp && new Date(timestamp) < options.since) continue;

              for (const msg of messages) {
                if (!msg || typeof msg !== "object") continue;
                if (role === "user" && msg.User) {
                  const raw = extractZedText(msg.User.content);
                  if (!raw) continue;
                  const text = stripHarnessWrappers(raw);
                  if (!text) continue;
                  yield { text, timestamp, session: row.id };
                } else if (role === "assistant" && msg.Agent) {
                  const raw = extractZedText(msg.Agent.content);
                  if (!raw?.trim()) continue;
                  yield { text: raw.trim(), timestamp, session: row.id };
                }
              }
            } catch {
              // skip corrupt thread
            }
          }
          db.close();
        } catch {
          // ignore
        }
      }

      // 2. Legacy Zed text conversations/*.json
      const convDir = join(base, "conversations");
      if (existsSync(convDir)) {
        try {
          for (const file of readdirSync(convDir).filter((f) => f.endsWith(".json"))) {
            const raw = readFileSync(join(convDir, file), "utf-8");
            const conv = JSON.parse(raw);
            if (!Array.isArray(conv?.messages)) continue;
            for (const msg of conv.messages) {
              if (msg.role !== role) continue;
              if (typeof msg.content !== "string") continue;
              const text = role === "user" ? stripHarnessWrappers(msg.content) : msg.content.trim();
              if (!text) continue;
              yield { text, session: file.replace(/\.json$/, "") };
            }
          }
        } catch {
          // ignore
        }
      }
    },
  };
}
