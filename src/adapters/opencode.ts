import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { stripHarnessWrappers } from "./clean.ts";
import type { AdapterOptions, AgentAdapter, AgentMessage } from "./types.ts";

function getOpencodeDbPath(): string | null {
  const xdg = join(
    process.env["XDG_DATA_HOME"] ?? join(homedir(), ".local", "share"),
    "opencode",
    "opencode.db"
  );
  if (existsSync(xdg)) return xdg;
  const mac = join(homedir(), "Library", "Application Support", "opencode", "opencode.db");
  if (existsSync(mac)) return mac;
  return null;
}

export function opencodeAdapter(): AgentAdapter {
  return {
    name: "opencode",
    async *messages(options?: AdapterOptions): AsyncGenerator<AgentMessage> {
      const dbPath = getOpencodeDbPath();
      if (!dbPath) return;

      let db: Database;
      try {
        db = new Database(dbPath, { readonly: true, create: false });
      } catch {
        return;
      }

      try {
        const role = options?.role ?? "user";
        let sql = `
          SELECT
            m.id,
            m.session_id,
            m.time_created,
            json_extract(p.data, '$.text') AS text,
            json_extract(p.data, '$.synthetic') AS synthetic
          FROM message m
          JOIN part p ON p.message_id = m.id
          WHERE json_extract(m.data, '$.role') = ?
            AND json_extract(p.data, '$.type') = 'text'
        `;
        const params: (string | number)[] = [role];
        if (options?.since) {
          sql += " AND m.time_created >= ?";
          params.push(options.since.getTime());
        }
        sql += " ORDER BY m.time_created ASC";

        const rows = db.query(sql).all(...params) as Array<{
          id: string;
          session_id: string;
          time_created: number;
          text: string | null;
          synthetic: number | null;
        }>;

        for (const row of rows) {
          if (row.synthetic === 1) continue;
          if (!row.text) continue;
          const text = role === "user" ? stripHarnessWrappers(row.text) : row.text.trim();
          if (!text) continue;

          yield {
            id: row.id,
            text,
            timestamp: row.time_created ? new Date(row.time_created).toISOString() : undefined,
            session: row.session_id,
          };
        }
      } catch {
        // Ignore schema errors
      } finally {
        db.close();
      }
    },
  };
}
