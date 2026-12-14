import { allAdapters, createAdapter } from "./adapters/index.ts";
import { dedupeFingerprint } from "./adapters/clean.ts";
import { detect, type Language, type Severity } from "./detector/index.ts";

export interface ScanOptions {
  agent?: string;
  since?: Date;
  rangeLabel?: string;
  lang: "all" | Language;
  dedupe: boolean;
}

export interface AgentStats {
  name: string;
  messages: number;
  rawMessages: number;
  dedupedMessages: number;
  swears: number;
  swearMessages: number;
  ruSwears: number;
  enSwears: number;
  severity: Record<Severity, number>;
}

export interface ProviderStats {
  provider: string;
  messages: number;
  swears: number;
  swearMessages: number;
  ruSwears: number;
  enSwears: number;
}

export interface GroupStats {
  group: string;
  lang: Language;
  severity: Severity;
  count: number;
  variants: Record<string, number>;
}

export interface DayStats {
  day: string;
  messages: number;
  swears: number;
  swearMessages: number;
}

export interface MonthStats {
  month: string;
  messages: number;
  swears: number;
  swearMessages: number;
}

export interface HourStats {
  hour: number;
  messages: number;
  swears: number;
}

export interface PeakMessage {
  agent: string;
  provider?: string;
  timestamp?: string;
  swears: number;
  words: string[];
  excerpt: string;
}

export interface AuditEntry {
  word: string;
  group: string;
  lang: Language;
  severity: Severity;
  count: number;
  sampleContext: string;
}

export interface ScanReport {
  generatedAt: string;
  lang: "all" | Language;
  dedupe: boolean;
  scope: string;
  totalMessages: number;
  rawTotalMessages: number;
  dedupedOutMessages: number;
  totalSwears: number;
  swearMessages: number;
  ruSwears: number;
  enSwears: number;
  severity: Record<Severity, number>;
  agents: AgentStats[];
  t3Providers: ProviderStats[];
  groups: GroupStats[];
  days: DayStats[];
  months: MonthStats[];
  hours: HourStats[];
  peaks: PeakMessage[];
  audit: AuditEntry[];
}

function makeContextSnippet(text: string, index: number, wordLen: number): string {
  const start = Math.max(0, index - 35);
  const end = Math.min(text.length, index + wordLen + 35);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

export async function runScan(options: ScanOptions): Promise<ScanReport> {
  const adapters = options.agent ? [createAdapter(options.agent)] : allAdapters();

  const seenCrossAgent = new Map<string, string>(); // fingerprint -> first agent name
  const agentsMap = new Map<string, AgentStats>();
  const t3ProvidersMap = new Map<string, ProviderStats>();
  const groupsMap = new Map<string, GroupStats>();
  const daysMap = new Map<string, DayStats>();
  const monthsMap = new Map<string, MonthStats>();
  const hoursArr: HourStats[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    messages: 0,
    swears: 0,
  }));
  const auditMap = new Map<string, AuditEntry>();
  const peaks: PeakMessage[] = [];

  let totalMessages = 0;
  let rawTotalMessages = 0;
  let dedupedOutMessages = 0;
  let totalSwears = 0;
  let swearMessages = 0;
  let ruSwears = 0;
  let enSwears = 0;
  const severity: Record<Severity, number> = { strong: 0, moderate: 0, mild: 0 };

  for (const adapter of adapters) {
    const agentStat: AgentStats = {
      name: adapter.name,
      messages: 0,
      rawMessages: 0,
      dedupedMessages: 0,
      swears: 0,
      swearMessages: 0,
      ruSwears: 0,
      enSwears: 0,
      severity: { strong: 0, moderate: 0, mild: 0 },
    };

    // Track per-agent fingerprints so identical messages within the same agent (e.g. "да", "продолжай")
    // are NOT wrongly deduplicated against each other — only cross-agent duplicates (T3 <-> OpenCode/Codex/Cursor/Cline)
    const seenInThisAdapter = new Set<string>();

    for await (const msg of adapter.messages({ role: "user", since: options.since })) {
      agentStat.rawMessages++;
      rawTotalMessages++;

      const fp = dedupeFingerprint(msg.text);
      if (options.dedupe && fp.length >= 6) {
        const firstOwner = seenCrossAgent.get(fp);
        if (firstOwner && firstOwner !== adapter.name) {
          agentStat.dedupedMessages++;
          dedupedOutMessages++;
          continue;
        }
        if (!firstOwner) {
          seenCrossAgent.set(fp, adapter.name);
        }
      }
      seenInThisAdapter.add(fp);

      agentStat.messages++;
      totalMessages++;

      // Provider breakdown for T3 Code
      let provStat: ProviderStats | undefined;
      if (adapter.name === "t3code" && msg.provider) {
        provStat = t3ProvidersMap.get(msg.provider);
        if (!provStat) {
          provStat = {
            provider: msg.provider,
            messages: 0,
            swears: 0,
            swearMessages: 0,
            ruSwears: 0,
            enSwears: 0,
          };
          t3ProvidersMap.set(msg.provider, provStat);
        }
        provStat.messages++;
      }

      // Parse timestamp for day/month/hour stats
      let dayKey: string | undefined;
      let monthKey: string | undefined;
      let hourIdx: number | undefined;
      if (msg.timestamp) {
        const d = new Date(msg.timestamp);
        if (Number.isFinite(d.getTime())) {
          // Use local timezone (Europe/Moscow / system local) for hour and day
          const yyyy = d.getFullYear();
          const mm = String(d.getMonth() + 1).padStart(2, "0");
          const dd = String(d.getDate()).padStart(2, "0");
          dayKey = `${yyyy}-${mm}-${dd}`;
          monthKey = `${yyyy}-${mm}`;
          hourIdx = d.getHours();

          const ds = daysMap.get(dayKey) ?? { day: dayKey, messages: 0, swears: 0, swearMessages: 0 };
          ds.messages++;
          daysMap.set(dayKey, ds);

          const ms = monthsMap.get(monthKey) ?? {
            month: monthKey,
            messages: 0,
            swears: 0,
            swearMessages: 0,
          };
          ms.messages++;
          monthsMap.set(monthKey, ms);

          hoursArr[hourIdx]!.messages++;
        }
      }

      const result = detect(msg.text, { lang: options.lang, stripCodeAndUrls: true });
      if (result.count === 0) continue;

      totalSwears += result.count;
      swearMessages++;
      agentStat.swears += result.count;
      agentStat.swearMessages++;
      if (provStat) {
        provStat.swears += result.count;
        provStat.swearMessages++;
      }
      if (dayKey) {
        const ds = daysMap.get(dayKey)!;
        ds.swears += result.count;
        ds.swearMessages++;
      }
      if (monthKey) {
        const ms = monthsMap.get(monthKey)!;
        ms.swears += result.count;
        ms.swearMessages++;
      }
      if (hourIdx !== undefined) {
        hoursArr[hourIdx]!.swears += result.count;
      }

      for (const match of result.matches) {
        severity[match.severity]++;
        agentStat.severity[match.severity]++;
        if (match.lang === "ru") {
          ruSwears++;
          agentStat.ruSwears++;
          if (provStat) provStat.ruSwears++;
        } else {
          enSwears++;
          agentStat.enSwears++;
          if (provStat) provStat.enSwears++;
        }

        let gs = groupsMap.get(match.group);
        if (!gs) {
          gs = {
            group: match.group,
            lang: match.lang,
            severity: match.severity,
            count: 0,
            variants: {},
          };
          groupsMap.set(match.group, gs);
        }
        gs.count++;
        gs.variants[match.word] = (gs.variants[match.word] ?? 0) + 1;

        const auditKey = `${match.group}\0${match.word}`;
        const existingAudit = auditMap.get(auditKey);
        if (existingAudit) {
          existingAudit.count++;
        } else {
          auditMap.set(auditKey, {
            word: match.word,
            group: match.group,
            lang: match.lang,
            severity: match.severity,
            count: 1,
            sampleContext: makeContextSnippet(msg.text, match.index, match.word.length),
          });
        }
      }

      peaks.push({
        agent: adapter.name,
        provider: msg.provider,
        timestamp: msg.timestamp,
        swears: result.count,
        words: result.matches.map((m) => m.word),
        excerpt: msg.text.replace(/\s+/g, " ").trim().slice(0, 180),
      });
    }

    if (agentStat.rawMessages > 0) {
      agentsMap.set(adapter.name, agentStat);
    }
  }

  const agents = Array.from(agentsMap.values()).sort(
    (a, b) => b.swears - a.swears || b.messages - a.messages
  );
  const t3Providers = Array.from(t3ProvidersMap.values()).sort(
    (a, b) => b.swears - a.swears || b.messages - a.messages
  );
  const groups = Array.from(groupsMap.values()).sort((a, b) => b.count - a.count);
  const days = Array.from(daysMap.values()).sort((a, b) => a.day.localeCompare(b.day));
  const months = Array.from(monthsMap.values()).sort((a, b) => a.month.localeCompare(b.month));
  const topPeaks = peaks.sort((a, b) => b.swears - a.swears).slice(0, 10);
  const audit = Array.from(auditMap.values()).sort((a, b) => b.count - a.count);

  const scope =
    options.rangeLabel ??
    (options.since ? `since ${options.since.toISOString().slice(0, 10)}` : "вся локальная история");

  return {
    generatedAt: new Date().toISOString(),
    lang: options.lang,
    dedupe: options.dedupe,
    scope,
    totalMessages,
    rawTotalMessages,
    dedupedOutMessages,
    totalSwears,
    swearMessages,
    ruSwears,
    enSwears,
    severity,
    agents,
    t3Providers,
    groups,
    days,
    months,
    hours: hoursArr,
    peaks: topPeaks,
    audit,
  };
}
