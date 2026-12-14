import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { stripHarnessWrappers } from "./clean.ts";
import type { AdapterOptions, AgentAdapter, AgentMessage } from "./types.ts";

function normalizeProvider(raw?: string | null): string {
  if (!raw) return "unknown";
  const lower = raw.toLowerCase();
  if (lower.startsWith("antigravity")) return "antigravity";
  if (lower.startsWith("codex")) return "codex";
  if (lower.startsWith("claude")) return "claude";
  if (lower.includes("opencode")) return "opencode";
  if (lower.includes("cursor")) return "cursor";
  if (lower.includes("cline")) return "cline";
  if (lower.includes("grok")) return "grok";
  if (lower.includes("glm")) return "glm";
  if (lower.includes("qoder")) return "qoder";
  return raw;
}

function resolveHomePath(value: string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/") || value.startsWith("~\\")) {
    return join(homedir(), value.slice(2));
  }
  return isAbsolute(value) ? value : resolve(value);
}

function discoverT3Databases(): Array<{ path: string; scope: string }> {
  const bases = new Set<string>([join(homedir(), ".t3")]);
  if (process.env["T3CODE_HOME"]) bases.add(resolveHomePath(process.env["T3CODE_HOME"]));

  const candidates: Array<{ path: string; scope: string }> = [];
  if (process.env["T3CODE_STATE_DIR"]) {
    const dir = resolveHomePath(process.env["T3CODE_STATE_DIR"]);
    candidates.push({ path: join(dir, "statev2.sqlite"), scope: "state-v2" });
    candidates.push({ path: join(dir, "state.sqlite"), scope: "state-v1" });
  }
  for (const base of bases) {
    // Prefer statev2 first so message_id deduplication attributes v2 provider info
    candidates.push({ path: join(base, "userdata", "statev2.sqlite"), scope: "userdata-v2" });
    candidates.push({ path: join(base, "dev", "statev2.sqlite"), scope: "dev-v2" });
    candidates.push({ path: join(base, "userdata", "state.sqlite"), scope: "userdata-v1" });
    candidates.push({ path: join(base, "dev", "state.sqlite"), scope: "dev-v1" });
  }

  const seen = new Set<string>();
  return candidates.filter((c) => {
    if (seen.has(c.path) || !existsSync(c.path)) return false;
    seen.add(c.path);
    return true;
  });
}

function tableExists(db: Database, name: string): boolean {
  const row = db
    .query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1")
    .get(name);
  return Boolean(row);
}

export function t3codeAdapter(): AgentAdapter {
  return {
    name: "t3code",
    async *messages(options?: AdapterOptions): AsyncGenerator<AgentMessage> {
      const role = options?.role ?? "user";
      const seenMessageIds = new Set<string>();

      for (const loc of discoverT3Databases()) {
        let db: Database;
        try {
          db = new Database(loc.path, { readonly: true, create: false });
        } catch {
          continue;
        }

        try {
          // 1. T3 Code Orchestration v2 table (primary, richest metadata)
          if (tableExists(db, "orchestration_v2_projection_messages")) {
            let sql = `
              SELECT
                m.message_id,
                m.thread_id,
                m.created_at,
                m.payload_json,
                t.default_provider
              FROM orchestration_v2_projection_messages m
              LEFT JOIN orchestration_v2_projection_threads t ON t.thread_id = m.thread_id
              WHERE m.role = ?
            `;
            const params: string[] = [role];
            if (options?.since) {
              sql += " AND m.created_at >= ?";
              params.push(options.since.toISOString());
            }
            sql += " ORDER BY m.created_at ASC";

            const rows = db.query(sql).all(...params) as Array<{
              message_id: string;
              thread_id: string;
              created_at: string;
              payload_json: string;
              default_provider: string | null;
            }>;

            for (const row of rows) {
              if (seenMessageIds.has(row.message_id)) continue;
              let payload: Record<string, unknown>;
              try {
                payload = JSON.parse(row.payload_json);
              } catch {
                continue;
              }
              // Only count genuine human messages when role === "user"
              if (role === "user" && payload["createdBy"] && payload["createdBy"] !== "user") {
                continue;
              }
              const rawText = typeof payload["text"] === "string" ? payload["text"] : "";
              const text = role === "user" ? stripHarnessWrappers(rawText) : rawText.trim();
              if (!text) continue;

              seenMessageIds.add(row.message_id);
              yield {
                id: row.message_id,
                text,
                timestamp: row.created_at,
                session: row.thread_id,
                project: loc.scope,
                provider: normalizeProvider(row.default_provider),
              };
            }
          }

          // 2. Legacy v1 table (only yields messages not already seen in v2)
          if (tableExists(db, "projection_thread_messages")) {
            let sql = `
              SELECT
                m.message_id,
                m.thread_id,
                m.created_at,
                m.text,
                s.provider_name
              FROM projection_thread_messages m
              LEFT JOIN projection_thread_sessions s ON s.thread_id = m.thread_id
              WHERE m.role = ?
            `;
            const params: string[] = [role];
            if (options?.since) {
              sql += " AND m.created_at >= ?";
              params.push(options.since.toISOString());
            }
            sql += " ORDER BY m.created_at ASC";

            const rows = db.query(sql).all(...params) as Array<{
              message_id: string;
              thread_id: string;
              created_at: string;
              text: string;
              provider_name: string | null;
            }>;

            for (const row of rows) {
              if (seenMessageIds.has(row.message_id)) continue;
              const rawText = typeof row.text === "string" ? row.text : "";
              const text = role === "user" ? stripHarnessWrappers(rawText) : rawText.trim();
              if (!text) continue;

              seenMessageIds.add(row.message_id);
              yield {
                id: row.message_id,
                text,
                timestamp: row.created_at,
                session: row.thread_id,
                project: loc.scope,
                provider: normalizeProvider(row.provider_name),
              };
            }
          }
        } catch {
          // Skip incompatible DBs
        } finally {
          db.close();
        }
      }
    },
  };
}
