#!/usr/bin/env bun

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ADAPTER_NAMES } from "./adapters/index.ts";
import { renderHtmlReport } from "./report-html.ts";
import { renderInlineHtmlReport } from "./report-inline.ts";
import { runScan, type ScanReport } from "./scan.ts";
import type { Language } from "./detector/index.ts";

const c = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  white: "\x1b[37m",
  gray: "\x1b[90m",
};

const DAY_MS = 24 * 60 * 60 * 1000;

interface CliOptions {
  agent?: string;
  since?: Date;
  rangeLabel?: string;
  lang: "all" | Language;
  dedupe: boolean;
  json: boolean;
  audit: boolean;
  peaks: boolean;
  htmlPath?: string;
  inlineHtmlPath?: string;
}

function printHelp(): void {
  console.log(`${c.bold}${c.red}devrage-ru${c.reset} — подсчёт матов (RU + EN) по всем AI-агентам

Использование:
  bun run src/cli.ts [scan] [опции]

Опции:
  --agent, -a <name>   Только один агент (${ADAPTER_NAMES.join(", ")})
  --lang, -l <mode>    Словарь: all (по умолчанию), ru, en
  --since, -s <date>   Только сообщения с указанной даты (ISO 8601)
  --day, --days [n]    За последние n дней (по умолчанию 1)
  --week               За последние 7 дней
  --month              За последние 30 дней
  --no-dedupe          Не убирать дубликаты между T3 Code и провайдерами
  --html <file>        Сохранить интерактивный HTML-отчёт
  --json               Вывести JSON вместо таблицы
  --audit              Показать все уникальные найденные слова с контекстом
  --peaks              Показать самые «горячие» сообщения (топ-10)
  --help, -h           Справка`);
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    lang: "all",
    dedupe: true,
    json: false,
    audit: false,
    peaks: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg || arg === "scan") continue;
    if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    } else if (arg === "--agent" || arg === "-a") {
      opts.agent = argv[++i];
    } else if (arg === "--lang" || arg === "-l") {
      const v = argv[++i];
      if (v === "ru" || v === "en" || v === "all") opts.lang = v;
      else {
        console.error(`Неизвестный --lang: ${v} (доступно: all, ru, en)`);
        process.exit(1);
      }
    } else if (arg === "--since" || arg === "-s") {
      const v = argv[++i];
      if (v) {
        const d = new Date(v);
        if (Number.isNaN(d.getTime())) {
          console.error(`Некорректная дата: ${v}`);
          process.exit(1);
        }
        opts.since = d;
        opts.rangeLabel = `с ${d.toISOString().slice(0, 10)}`;
      }
    } else if (arg === "--day" || arg === "--days") {
      const next = argv[i + 1];
      let days = 1;
      if (next && /^\d+$/.test(next)) {
        days = Number(next);
        i++;
      }
      opts.since = new Date(Date.now() - days * DAY_MS);
      opts.rangeLabel = `последние ${days} дн.`;
    } else if (arg === "--week") {
      opts.since = new Date(Date.now() - 7 * DAY_MS);
      opts.rangeLabel = "последние 7 дней";
    } else if (arg === "--month") {
      opts.since = new Date(Date.now() - 30 * DAY_MS);
      opts.rangeLabel = "последние 30 дней";
    } else if (arg === "--no-dedupe") {
      opts.dedupe = false;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--audit") {
      opts.audit = true;
    } else if (arg === "--peaks") {
      opts.peaks = true;
    } else if (arg === "--html") {
      opts.htmlPath = argv[++i] ?? "devrage-report.html";
    } else if (arg === "--inline-html") {
      opts.inlineHtmlPath = argv[++i] ?? "devrage-inline.html";
    }
  }
  return opts;
}

function agentColor(name: string): string {
  switch (name) {
    case "t3code":
      return c.red;
    case "opencode":
      return c.cyan;
    case "codex":
      return c.green;
    case "cursor":
      return c.blue;
    case "antigravity":
      return c.magenta;
    case "zed":
      return c.yellow;
    case "cline":
      return c.yellow;
    case "claude":
      return c.magenta;
    default:
      return c.white;
  }
}

function bar(value: number, max: number, width = 18, color = c.red): string {
  const filled = max > 0 && value > 0 ? Math.max(1, Math.round((value / max) * width)) : 0;
  return `${color}${"━".repeat(filled)}${c.gray}${"─".repeat(width - filled)}${c.reset}`;
}

function section(title: string): string {
  const line = "─".repeat(Math.max(4, 62 - title.length - 1));
  return `${c.bold}${title}${c.reset} ${c.dim}${line}${c.reset}`;
}

function fmt(n: number): string {
  return n.toLocaleString("ru-RU");
}

function printTerminalReport(report: ScanReport, opts: CliOptions): void {
  console.log("");
  console.log(`  ${c.bold}${c.red}devrage${c.reset} ${c.dim}RU + EN отчёт · ${report.scope}${c.reset}`);
  console.log(`  ${c.dim}${"─".repeat(62)}${c.reset}`);

  const msgRate =
    report.totalMessages > 0
      ? ((report.swearMessages / report.totalMessages) * 100).toFixed(1)
      : "0.0";
  const per100 =
    report.totalMessages > 0
      ? ((report.totalSwears / report.totalMessages) * 100).toFixed(1)
      : "0.0";

  console.log(`  ${c.dim}сообщений проверено${c.reset}  ${c.bold}${fmt(report.totalMessages)}${c.reset} ${c.dim}(сырых: ${fmt(report.rawTotalMessages)}, дубликатов снято: ${fmt(report.dedupedOutMessages)})${c.reset}`);
  console.log(`  ${c.dim}всего матов${c.reset}          ${c.bold}${c.red}${fmt(report.totalSwears)}${c.reset} ${c.dim}(${per100} на 100 сообщ.)${c.reset}`);
  console.log(`  ${c.dim}сообщений с матом${c.reset}    ${c.bold}${c.yellow}${fmt(report.swearMessages)}${c.reset} ${c.dim}(${msgRate}% от всех)${c.reset}`);
  console.log(`  ${c.dim}RU / EN${c.reset}              ${c.bold}${c.red}RU ${fmt(report.ruSwears)}${c.reset} ${c.dim}·${c.reset} ${c.bold}${c.cyan}EN ${fmt(report.enSwears)}${c.reset}`);
  console.log(
    `  ${c.dim}жёсткость${c.reset}            ${c.red}жёсткий ${fmt(report.severity.strong)}${c.reset} ${c.dim}·${c.reset} ${c.yellow}средний ${fmt(report.severity.moderate)}${c.reset} ${c.dim}·${c.reset} ${c.cyan}мягкий ${fmt(report.severity.mild)}${c.reset}`
  );

  if (report.agents.length > 0) {
    const maxA = Math.max(1, ...report.agents.map((a) => a.swears));
    console.log("");
    console.log(`  ${section("по агентам")}`);
    for (const a of report.agents) {
      const rate = a.messages > 0 ? ((a.swearMessages / a.messages) * 100).toFixed(1) : "0.0";
      const col = agentColor(a.name);
      const dedupeInfo = a.dedupedMessages > 0 ? ` ${c.gray}(-${a.dedupedMessages} дубл.)${c.reset}` : "";
      console.log(
        `    ${col}${a.name.padEnd(13)}${c.reset} ${c.bold}${String(a.swears).padStart(4)}${c.reset} ${bar(a.swears, maxA, 14, col)} ${c.dim}${a.swearMessages}/${a.messages} сообщ. (${rate}%) · RU ${a.ruSwears} / EN ${a.enSwears}${c.reset}${dedupeInfo}`
      );
    }
  }

  if (report.t3Providers.length > 0) {
    const maxP = Math.max(1, ...report.t3Providers.map((p) => p.swears));
    console.log("");
    console.log(`  ${section("внутри t3code по провайдерам")}`);
    for (const p of report.t3Providers) {
      const rate = p.messages > 0 ? ((p.swearMessages / p.messages) * 100).toFixed(1) : "0.0";
      const col = agentColor(p.provider);
      console.log(
        `    ${col}${p.provider.padEnd(13)}${c.reset} ${c.bold}${String(p.swears).padStart(4)}${c.reset} ${bar(p.swears, maxP, 14, col)} ${c.dim}${p.swearMessages}/${p.messages} сообщ. (${rate}%) · RU ${p.ruSwears} / EN ${p.enSwears}${c.reset}`
      );
    }
  }

  if (report.groups.length > 0) {
    const maxG = Math.max(1, ...report.groups.map((g) => g.count));
    console.log("");
    console.log(`  ${section("топ слов")}`);
    for (const g of report.groups.slice(0, 25)) {
      const variants = Object.entries(g.variants)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 6)
        .map(([w, cnt]) => `${c.dim}${w}${c.reset} ${cnt}`)
        .join(`${c.dim},${c.reset} `);
      const langTag = g.lang === "ru" ? `${c.red}RU${c.reset}` : `${c.cyan}EN${c.reset}`;
      console.log(
        `    ${c.yellow}${g.group.padEnd(11)}${c.reset} ${langTag} ${c.bold}${String(g.count).padStart(4)}${c.reset} ${bar(g.count, maxG, 10, g.lang === "ru" ? c.red : c.cyan)} ${c.dim}(${c.reset}${variants}${c.dim})${c.reset}`
      );
    }
  }

  if (report.months.length > 0) {
    const maxM = Math.max(1, ...report.months.map((m) => m.swears));
    console.log("");
    console.log(`  ${section("по месяцам")}`);
    for (const m of report.months) {
      const rate = m.messages > 0 ? ((m.swearMessages / m.messages) * 100).toFixed(1) : "0.0";
      console.log(
        `    ${c.dim}${m.month}${c.reset}  ${c.bold}${String(m.swears).padStart(4)}${c.reset} ${bar(m.swears, maxM, 18, c.red)} ${c.dim}${m.swearMessages}/${m.messages} сообщ. (${rate}%)${c.reset}`
      );
    }
  }

  if (opts.peaks && report.peaks.length > 0) {
    console.log("");
    console.log(`  ${section("самые эмоциональные сообщения (топ-10)")}`);
    for (const p of report.peaks) {
      const where = p.provider ? `${p.agent}/${p.provider}` : p.agent;
      const date = p.timestamp ? p.timestamp.slice(0, 10) : "unknown";
      console.log(
        `    ${c.red}${String(p.swears).padStart(2)}×${c.reset} ${c.dim}[${date} · ${where}]${c.reset} ${p.excerpt}`
      );
    }
  }

  if (opts.audit && report.audit.length > 0) {
    console.log("");
    console.log(`  ${section(`аудит всех уникальных совпадений (${report.audit.length})`)}`);
    for (const a of report.audit) {
      console.log(
        `    ${String(a.count).padStart(4)}× ${c.yellow}${a.word.padEnd(18)}${c.reset} -> ${a.group.padEnd(10)} [${a.lang}/${a.severity}]  ${c.dim}«${a.sampleContext}»${c.reset}`
      );
    }
  }

  console.log("");
  if (report.totalSwears === 0) {
    console.log(`  ${c.green}Идеально чисто! Ни одного мата не найдено.${c.reset}\n`);
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const report = await runScan({
    agent: opts.agent,
    since: opts.since,
    rangeLabel: opts.rangeLabel,
    lang: opts.lang,
    dedupe: opts.dedupe,
  });

  if (opts.htmlPath) {
    const outPath = resolve(opts.htmlPath);
    writeFileSync(outPath, renderHtmlReport(report), "utf-8");
    if (!opts.json) {
      console.error(`HTML отчёт сохранён: ${outPath}`);
    }
  }
  if (opts.inlineHtmlPath) {
    const outPath = resolve(opts.inlineHtmlPath);
    writeFileSync(outPath, renderInlineHtmlReport(report), "utf-8");
  }

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printTerminalReport(report, opts);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
