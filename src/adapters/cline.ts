import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { stripHarnessWrappers } from "./clean.ts";
import type { AdapterOptions, AgentAdapter, AgentMessage } from "./types.ts";

function extractContent(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts = content
      .filter(
        (p): p is { type: string; text: string } =>
          typeof p === "object" &&
          p !== null &&
          (p as { type?: unknown }).type === "text" &&
          typeof (p as { text?: unknown }).text === "string"
      )
      .map((p) => p.text);
    return parts.length > 0 ? parts.join(" ") : null;
  }
  return null;
}

export function clineAdapter(): AgentAdapter {
  return {
    name: "cline",
    async *messages(options?: AdapterOptions): AsyncGenerator<AgentMessage> {
      const role = options?.role ?? "user";
      const h = homedir();

      // 1. VS Code / Cursor / standalone tasks
      const taskDirs = [
        join(h, "Library/Application Support/Code/User/globalStorage/saoudrizwan.claude-dev/tasks"),
        join(h, "Library/Application Support/Code/User/globalStorage/rooveterinaryinc.roo-cline/tasks"),
        join(h, "Library/Application Support/Cursor/User/globalStorage/saoudrizwan.claude-dev/tasks"),
        join(h, "Library/Application Support/Cursor/User/globalStorage/rooveterinaryinc.roo-cline/tasks"),
        join(h, ".cline/data/tasks"),
      ].filter((d) => existsSync(d));

      for (const tasksDir of taskDirs) {
        try {
          for (const taskId of readdirSync(tasksDir)) {
            const historyPath = join(tasksDir, taskId, "api_conversation_history.json");
            if (!existsSync(historyPath)) continue;
            const msgs = JSON.parse(readFileSync(historyPath, "utf-8"));
            if (!Array.isArray(msgs)) continue;
            for (const msg of msgs) {
              if (msg.role !== role) continue;
              const raw = extractContent(msg.content);
              if (!raw) continue;
              const text = role === "user" ? stripHarnessWrappers(raw) : raw.trim();
              if (!text) continue;
              const timestamp = typeof msg.ts === "number" ? new Date(msg.ts).toISOString() : undefined;
              if (options?.since && timestamp && new Date(timestamp) < options.since) continue;
              yield { text, timestamp, session: taskId };
            }
          }
        } catch {
          // ignore
        }
      }

      // 2. Newer Cline CLI sessions: ~/.cline/data/sessions/<id>/<id>.messages.json
      const sessionsDir = join(h, ".cline/data/sessions");
      if (existsSync(sessionsDir)) {
        try {
          for (const entry of readdirSync(sessionsDir)) {
            const dirPath = join(sessionsDir, entry);
            if (!statSync(dirPath).isDirectory()) continue;
            const msgFile = join(dirPath, `${entry}.messages.json`);
            if (!existsSync(msgFile)) continue;
            const data = JSON.parse(readFileSync(msgFile, "utf-8"));
            const msgs = Array.isArray(data?.messages) ? data.messages : [];
            const fallbackTs = typeof data?.updated_at === "string" ? data.updated_at : undefined;
            for (const msg of msgs) {
              if (msg.role !== role) continue;
              const raw = extractContent(msg.content);
              if (!raw) continue;
              const text = role === "user" ? stripHarnessWrappers(raw) : raw.trim();
              if (!text) continue;
              const timestamp = msg.timestamp ?? fallbackTs;
              if (options?.since && timestamp && new Date(timestamp) < options.since) continue;
              yield { text, timestamp, session: entry };
            }
          }
        } catch {
          // ignore
        }
      }
    },
  };
}
