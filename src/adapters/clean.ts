/**
 * Clean injected harness wrappers (T3 Code instructions, Antigravity metadata,
 * Codex environment blocks, etc.) so we only scan genuine user-authored text.
 */

const BOILERPLATE_PREFIXES = [
  "<environment_context>",
  "<permissions instructions>",
  "<collaboration_mode>",
  "<turn_aborted>",
  "<INSTRUCTIONS>",
  "# AGENTS.md instructions for ",
  "Delegated task node:",
  "[Historical user;",
  "[T3 Code:",
  "Note: the T3 server restarted,",
  "Reply with exactly: pong",
  "<local-command-caveat>",
  "<command-name>",
  "Use your built-in image generation tool directly.",
];

export function stripHarnessWrappers(raw: string): string | null {
  let text = raw.trim();
  if (!text) return null;

  // Extract inner <user_request>...</user_request> if wrapped by T3 Code / Antigravity
  const lowerUserReq = text.match(/<user_request>([\s\S]*?)<\/user_request>/i);
  if (lowerUserReq && lowerUserReq[1] !== undefined) {
    text = lowerUserReq[1].trim();
  } else {
    // Strip known XML-ish injected blocks
    text = text
      .replace(/<t3_code_instructions>[\s\S]*?<\/t3_code_instructions>/gi, "")
      .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, "")
      .replace(/<runtime_info>[\s\S]*?<\/runtime_info>/gi, "")
      .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, "")
      .replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/gi, "")
      .replace(/<user_input[^>]*>/gi, "")
      .replace(/<\/user_input>/gi, "")
      .replace(/<USER_REQUEST>/gi, "")
      .replace(/<\/USER_REQUEST>/gi, "")
      .trim();
  }

  if (!text) return null;

  for (const prefix of BOILERPLATE_PREFIXES) {
    if (text.startsWith(prefix)) {
      return null;
    }
  }

  return text;
}

/**
 * Normalize text for cross-store deduplication (e.g. T3 Code + OpenCode/Codex).
 */
export function dedupeFingerprint(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
}
