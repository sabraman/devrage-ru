export interface AgentMessage {
  text: string;
  timestamp?: string;
  session?: string;
  project?: string;
  /** Underlying provider/backend when routed through an orchestrator like T3 Code (e.g. "opencode", "antigravity", "codex"). */
  provider?: string;
  /** Optional unique ID within the adapter store. */
  id?: string;
}

export interface AdapterOptions {
  role?: "user" | "assistant";
  since?: Date;
}

export interface AgentAdapter {
  name: string;
  messages(options?: AdapterOptions): AsyncGenerator<AgentMessage>;
}
