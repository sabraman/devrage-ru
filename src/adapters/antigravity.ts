import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { stripHarnessWrappers } from "./clean.ts";
import type { AdapterOptions, AgentAdapter, AgentMessage } from "./types.ts";

/**
 * Standalone Antigravity CLI / IDE / App transcripts stored under ~/.gemini/antigravity*
 * (Does not read ~/.t3/userdata/providers/antigravity since T3 Code's statev2.sqlite already stores those.)
 */
export function antigravityAdapter(): AgentAdapter {
  return {
    name: "antigravity",
    async *messages(options?: AdapterOptions): AsyncGenerator<AgentMessage> {
      const role = options?.role ?? "user";
      const roots = [
        { dir: join(homedir(), ".gemini", "antigravity-cli", "brain"), scope: "cli" },
        { dir: join(homedir(), ".gemini", "antigravity", "brain"), scope: "app" },
        { dir: join(homedir(), ".gemini", "antigravity-ide", "brain"), scope: "ide" },
      ];

      for (const { dir, scope } of roots) {
        if (!existsSync(dir)) continue;
        let convDirs: string[];
        try {
          convDirs = readdirSync(dir);
        } catch {
          continue;
        }

        for (const convId of convDirs) {
          const transcriptPath = join(dir, convId, ".system_generated", "logs", "transcript.jsonl");
          if (!existsSync(transcriptPath)) continue;

          let content: string;
          try {
            content = readFileSync(transcriptPath, "utf-8");
          } catch {
            continue;
          }

          for (const line of content.split("\n")) {
            if (!line.trim()) continue;
            if (role === "user" && !line.includes('"USER_INPUT"')) continue;
            if (role === "assistant" && !line.includes('"PLANNER_RESPONSE"')) continue;

            try {
              const obj = JSON.parse(line);
              if (role === "user") {
                if (obj.type !== "USER_INPUT" || obj.source !== "USER_EXPLICIT") continue;
                if (typeof obj.content !== "string") continue;
                const text = stripHarnessWrappers(obj.content);
                if (!text) continue;
                const timestamp = typeof obj.created_at === "string" ? obj.created_at : undefined;
                if (options?.since && timestamp && new Date(timestamp) < options.since) continue;
                yield { text, timestamp, session: convId, project: scope };
              } else {
                if (obj.type !== "PLANNER_RESPONSE") continue;
                const resp = typeof obj.response === "string" ? obj.response.trim() : "";
                if (!resp) continue;
                const timestamp = typeof obj.created_at === "string" ? obj.created_at : undefined;
                if (options?.since && timestamp && new Date(timestamp) < options.since) continue;
                yield { text: resp, timestamp, session: convId, project: scope };
              }
            } catch {
              // ignore malformed lines
            }
          }
        }
      }
    },
  };
}
