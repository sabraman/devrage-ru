import { Database } from "bun:sqlite";
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createInterface } from "node:readline";
import { homedir } from "node:os";
import { join } from "node:path";
import { stripHarnessWrappers } from "./clean.ts";
import type { AdapterOptions, AgentAdapter, AgentMessage } from "./types.ts";

function walkFiles(dir: string, suffix: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  try {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      try {
        const s = statSync(full);
        if (s.isDirectory()) walkFiles(full, suffix, out);
        else if (entry.endsWith(suffix)) out.push(full);
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
  return out;
}

export function claudeAdapter(): AgentAdapter {
  return {
    name: "claude",
    async *messages(options?: AdapterOptions): AsyncGenerator<AgentMessage> {
      const role = options?.role ?? "user";
      const h = homedir();
      const roots = [join(h, ".claude", "projects")];
      if (process.env["CLAUDE_CONFIG_DIR"]) {
        roots.push(join(process.env["CLAUDE_CONFIG_DIR"], "projects"));
      }

      for (const root of roots) {
        for (const file of walkFiles(root, ".jsonl")) {
          const rl = createInterface({
            input: createReadStream(file, { encoding: "utf-8" }),
            crlfDelay: Infinity,
          });
          for await (const line of rl) {
            if (!line.trim() || !line.includes(`"${role}"`)) continue;
            try {
              const entry = JSON.parse(line);
              if (entry.type !== role || entry.isMeta) continue;
              const content = entry.message?.content;
              let raw: string | null = null;
              if (typeof content === "string") {
                raw = content;
              } else if (Array.isArray(content)) {
                const parts = content
                  .filter(
                    (p: unknown): p is { type: string; text: string } =>
                      typeof p === "object" &&
                      p !== null &&
                      (p as { type?: unknown }).type === "text" &&
                      typeof (p as { text?: unknown }).text === "string"
                  )
                  .map((p: { text: string }) => p.text);
                if (parts.length > 0) raw = parts.join(" ");
              }
              if (!raw) continue;
              const text = role === "user" ? stripHarnessWrappers(raw) : raw.trim();
              if (!text) continue;
              const timestamp = typeof entry.timestamp === "string" ? entry.timestamp : undefined;
              if (options?.since && timestamp && new Date(timestamp) < options.since) continue;
              yield { text, timestamp, session: file };
            } catch {
              // ignore
            }
          }
        }
      }
    },
  };
}

export function ampAdapter(): AgentAdapter {
  return {
    name: "amp",
    async *messages(options?: AdapterOptions): AsyncGenerator<AgentMessage> {
      const role = options?.role ?? "user";
      const dir = join(
        process.env["XDG_DATA_HOME"] ?? join(homedir(), ".local", "share"),
        "amp",
        "threads"
      );
      if (!existsSync(dir)) return;
      for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
        try {
          const thread = JSON.parse(readFileSync(join(dir, file), "utf-8"));
          if (!Array.isArray(thread?.messages)) continue;
          for (const msg of thread.messages) {
            if (msg.role !== role) continue;
            const raw =
              typeof msg.content === "string"
                ? msg.content
                : Array.isArray(msg.content)
                  ? msg.content
                      .filter((p: { text?: unknown }) => typeof p?.text === "string")
                      .map((p: { text: string }) => p.text)
                      .join(" ")
                  : null;
            if (!raw) continue;
            const text = role === "user" ? stripHarnessWrappers(raw) : raw.trim();
            if (!text) continue;
            const timestamp = msg.timestamp ?? msg.createdAt ?? undefined;
            if (options?.since && timestamp && new Date(timestamp) < options.since) continue;
            yield { text, timestamp, session: file.replace(/\.json$/, "") };
          }
        } catch {
          // ignore
        }
      }
    },
  };
}

export function piAdapter(): AgentAdapter {
  return {
    name: "pi",
    async *messages(options?: AdapterOptions): AsyncGenerator<AgentMessage> {
      const role = options?.role ?? "user";
      const dir = join(homedir(), ".pi", "agent", "sessions");
      for (const file of walkFiles(dir, ".jsonl")) {
        const rl = createInterface({
          input: createReadStream(file, { encoding: "utf-8" }),
          crlfDelay: Infinity,
        });
        for await (const line of rl) {
          if (!line.trim() || !line.includes(`"${role}"`)) continue;
          try {
            const entry = JSON.parse(line);
            const msg = entry.message ?? entry;
            if (msg.role !== role) continue;
            const raw = typeof msg.content === "string" ? msg.content : null;
            if (!raw) continue;
            const text = role === "user" ? stripHarnessWrappers(raw) : raw.trim();
            if (!text) continue;
            const timestamp = entry.timestamp ?? msg.timestamp ?? undefined;
            if (options?.since && timestamp && new Date(timestamp) < options.since) continue;
            yield { text, timestamp, session: file };
          } catch {
            // ignore
          }
        }
      }
    },
  };
}

export function gooseAdapter(): AgentAdapter {
  return {
    name: "goose",
    async *messages(options?: AdapterOptions): AsyncGenerator<AgentMessage> {
      const dbPath = join(
        process.env["XDG_DATA_HOME"] ?? join(homedir(), ".local", "share"),
        "goose",
        "sessions",
        "sessions.db"
      );
      if (!existsSync(dbPath)) return;
      let db: Database;
      try {
        db = new Database(dbPath, { readonly: true, create: false });
      } catch {
        return;
      }
      try {
        const role = options?.role ?? "user";
        const rows = db
          .query("SELECT session_id, content_json, created_timestamp FROM messages WHERE role = ?")
          .all(role) as Array<{
            session_id: string;
            content_json: string;
            created_timestamp: number | null;
          }>;
        for (const row of rows) {
          try {
            const parsed = JSON.parse(row.content_json);
            const parts = Array.isArray(parsed)
              ? parsed
                  .filter((p: { text?: unknown }) => typeof p?.text === "string")
                  .map((p: { text: string }) => p.text)
              : [];
            const raw = parts.join(" ");
            if (!raw) continue;
            const text = role === "user" ? stripHarnessWrappers(raw) : raw.trim();
            if (!text) continue;
            const timestamp = row.created_timestamp
              ? new Date(row.created_timestamp * 1000).toISOString()
              : undefined;
            if (options?.since && timestamp && new Date(timestamp) < options.since) continue;
            yield { text, timestamp, session: row.session_id };
          } catch {
            // ignore
          }
        }
      } catch {
        // ignore
      } finally {
        db.close();
      }
    },
  };
}
