import { Database } from "bun:sqlite";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { stripHarnessWrappers } from "./clean.ts";
import type { AdapterOptions, AgentAdapter, AgentMessage } from "./types.ts";

const CANDIDATE_KEY_PREFIXES = [
  "bubbleId:",
  "composerData:",
  "composer.composerData",
  "aiService.prompts",
  "aiService.generations",
  "workbench.panel.composerChatViewPane.",
];
const STATE_TABLES = ["ItemTable", "cursorDiskKV"];

function discoverCursorStores(): Array<{ path: string; scope: string; project?: string }> {
  const userDirs = [
    join(homedir(), "Library", "Application Support", "Cursor", "User"),
    join(process.env["XDG_CONFIG_HOME"] ?? join(homedir(), ".config"), "Cursor", "User"),
  ];
  const stores: Array<{ path: string; scope: string; project?: string }> = [];
  const seen = new Set<string>();

  for (const dir of userDirs) {
    if (!existsSync(dir)) continue;
    const globalState = join(dir, "globalStorage", "state.vscdb");
    if (existsSync(globalState) && !seen.has(globalState)) {
      seen.add(globalState);
      stores.push({ path: globalState, scope: "global" });
    }
    const wsRoot = join(dir, "workspaceStorage");
    if (!existsSync(wsRoot)) continue;
    try {
      for (const wsId of readdirSync(wsRoot)) {
        const p = join(wsRoot, wsId, "state.vscdb");
        if (existsSync(p) && !seen.has(p)) {
          seen.add(p);
          stores.push({ path: p, scope: "workspace", project: wsId });
        }
      }
    } catch {
      // ignore
    }
  }
  return stores;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function decodeValue(val: unknown): string | null {
  if (typeof val === "string") return val;
  if (val instanceof Uint8Array) return Buffer.from(val).toString("utf-8");
  return null;
}

function parseJson(val: unknown): unknown {
  const raw = decodeValue(val);
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed === "string") {
      const trimmed = parsed.trim();
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        try {
          return JSON.parse(trimmed);
        } catch {
          return parsed;
        }
      }
    }
    return parsed;
  } catch {
    return undefined;
  }
}

function contentToText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    const parts = value.map(contentToText).filter((p): p is string => Boolean(p));
    return parts.length > 0 ? parts.join(" ") : null;
  }
  const rec = asRecord(value);
  if (!rec) return null;
  for (const field of ["text", "content", "message", "value"]) {
    const t = contentToText(rec[field]);
    if (t) return t;
  }
  return null;
}

function normalizeTs(value: unknown): string | undefined {
  if (typeof value === "string") {
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d.toISOString() : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value > 1_000_000_000_000 ? value : value * 1000;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d.toISOString() : undefined;
  }
  return undefined;
}

function extractTs(rec: Record<string, unknown>): string | undefined {
  for (const field of ["timestamp", "createdAt", "updatedAt", "time", "created", "date", "ts"]) {
    const ts = normalizeTs(rec[field]);
    if (ts) return ts;
  }
  return undefined;
}

function actorStr(val: unknown): string | null {
  if (typeof val === "string") return val.toLowerCase().replace(/[^a-z]/g, "");
  const rec = asRecord(val);
  if (!rec) return null;
  for (const f of ["role", "type", "name"]) {
    if (typeof rec[f] === "string") return (rec[f] as string).toLowerCase().replace(/[^a-z]/g, "");
  }
  return null;
}

function isUserRecord(rec: Record<string, unknown>): boolean {
  return ["role", "speaker", "sender", "author", "source", "from", "type", "kind"].some((f) => {
    const a = actorStr(rec[f]);
    return a === "user" || a === "human" || a === "usermessage";
  });
}

function isAssistantRecord(rec: Record<string, unknown>): boolean {
  return ["role", "speaker", "sender", "author", "source", "from", "type", "kind"].some((f) => {
    const a = actorStr(rec[f]);
    return a === "assistant" || a === "ai" || a === "assistantmessage";
  });
}

function extractSession(rec: Record<string, unknown>): string | undefined {
  for (const f of ["conversationId", "composerId", "sessionId", "chatId", "threadId", "id"]) {
    const v = rec[f];
    if (typeof v === "string" && v.trim()) return v;
  }
  return undefined;
}

function collectMessages(
  value: unknown,
  role: "user" | "assistant",
  out: Array<{ text: string; timestamp?: string; session?: string }>,
  inheritedSession?: string,
  depth = 0
): void {
  if (depth > 12) return;
  if (Array.isArray(value)) {
    for (const item of value) collectMessages(item, role, out, inheritedSession, depth + 1);
    return;
  }
  const rec = asRecord(value);
  if (!rec) return;
  const session = extractSession(rec) ?? inheritedSession;
  const match = role === "user" ? isUserRecord(rec) : isAssistantRecord(rec);
  if (match) {
    for (const f of ["text", "content", "message", "prompt", "query", "input"]) {
      const t = contentToText(rec[f]);
      if (t) {
        out.push({ text: t, timestamp: extractTs(rec), session });
        break;
      }
    }
  }
  for (const child of Object.values(rec)) {
    if (typeof child === "object" && child !== null) {
      collectMessages(child, role, out, session, depth + 1);
    }
  }
}

function collectPrompts(
  value: unknown,
  out: Array<{ text: string; timestamp?: string; session?: string }>,
  inheritedSession?: string,
  depth = 0
): void {
  if (depth > 12) return;
  if (typeof value === "string") {
    out.push({ text: value, session: inheritedSession });
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectPrompts(item, out, inheritedSession, depth + 1);
    return;
  }
  const rec = asRecord(value);
  if (!rec) return;
  const session = extractSession(rec) ?? inheritedSession;
  if (!isAssistantRecord(rec)) {
    for (const f of ["prompt", "userPrompt", "originalPrompt", "currentPrompt", "query", "input"]) {
      const t = contentToText(rec[f]);
      if (t) {
        out.push({ text: t, timestamp: extractTs(rec), session });
        break;
      }
    }
  }
  for (const child of Object.values(rec)) {
    if (typeof child === "object" && child !== null) {
      collectPrompts(child, out, session, depth + 1);
    }
  }
}

export function cursorAdapter(): AgentAdapter {
  return {
    name: "cursor",
    async *messages(options?: AdapterOptions): AsyncGenerator<AgentMessage> {
      const role = options?.role ?? "user";

      for (const store of discoverCursorStores()) {
        let db: Database;
        try {
          db = new Database(store.path, { readonly: true, create: false });
        } catch {
          continue;
        }

        try {
          const tables = (
            db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>
          ).map((t) => t.name);
          const seen = new Set<string>();

          for (const table of STATE_TABLES) {
            if (!tables.includes(table)) continue;
            let rows: Array<{ key: string; value: unknown }>;
            try {
              rows = db.query(`SELECT key, value FROM "${table}"`).all() as Array<{
                key: string;
                value: unknown;
              }>;
            } catch {
              continue;
            }

            for (const row of rows) {
              if (
                typeof row.key !== "string" ||
                !CANDIDATE_KEY_PREFIXES.some((p) => row.key === p || row.key.startsWith(p))
              ) {
                continue;
              }
              const parsed = parseJson(row.value);
              if (parsed === undefined) continue;

              const extracted: Array<{ text: string; timestamp?: string; session?: string }> = [];
              if (row.key.startsWith("bubbleId:")) {
                const rec = asRecord(parsed);
                const expectedType = role === "user" ? 1 : 2;
                if (rec && Number(rec["type"]) === expectedType) {
                  const t = contentToText(rec["text"]) ?? contentToText(rec["richText"]);
                  if (t) {
                    const [, composerId] = row.key.split(":");
                    extracted.push({
                      text: t,
                      timestamp: extractTs(rec),
                      session: composerId?.trim() || extractSession(rec),
                    });
                  }
                }
              } else {
                collectMessages(parsed, role, extracted);
                if (
                  role === "user" &&
                  (row.key.startsWith("aiService.prompts") || row.key.startsWith("aiService.generations"))
                ) {
                  collectPrompts(parsed, extracted);
                }
              }

              for (const msg of extracted) {
                const text = role === "user" ? stripHarnessWrappers(msg.text) : msg.text.trim();
                if (!text) continue;
                if (options?.since && msg.timestamp && new Date(msg.timestamp) < options.since) continue;
                const session = msg.session ?? `${store.scope}:${row.key}`;
                const key = `${session}\0${msg.timestamp ?? ""}\0${text}`;
                if (seen.has(key)) continue;
                seen.add(key);

                yield {
                  text,
                  timestamp: msg.timestamp,
                  session,
                  project: store.project,
                };
              }
            }
          }
        } catch {
          // ignore
        } finally {
          db.close();
        }
      }
    },
  };
}
