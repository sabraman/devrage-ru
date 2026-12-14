import { EN_WORD_MAP, type Language, type Severity } from "./en.ts";
import { RU_LEXICON } from "./ru-lexicon.ts";
import { deobfuscateRu, isRuExcluded, normalizeRu, RU_CENSORED_RULES, RU_RULES } from "./ru.ts";

export type { Language, Severity };

export interface ProfanityMatch {
  word: string;
  index: number;
  severity: Severity;
  group: string;
  lang: Language;
}

export interface DetectResult {
  count: number;
  matches: ProfanityMatch[];
}

export interface DetectOptions {
  lang?: "all" | Language;
  /** Strip fenced code blocks and URLs/file paths to reduce noise from pasted logs/code. */
  stripCodeAndUrls?: boolean;
}

const TOKEN_RE = /[\p{L}\p{N}]+(?:[*@#_]+[\p{L}\p{N}]*)+|[\p{L}\p{N}]+/gu;

const EN_CENSORED_RULES: Array<{ group: string; severity: Severity; pattern: RegExp }> = [
  { group: "fuck", severity: "strong", pattern: /^f[*@#_]+(?:ck|k|ing|ed|[*@#_]+)[a-z*@#_]*$/i },
  { group: "shit", severity: "strong", pattern: /^s[*@#_]+(?:ht|it|t|[*@#_]{2,})[a-z*@#_]*$/i },
  { group: "bitch", severity: "strong", pattern: /^b[*@#_]+(?:tch|ch)[a-z*@#_]*$/i },
];

function collapseAllRepeats(text: string): string {
  return text.replace(/(.)\1+/gu, "$1");
}

function collapseTripleRepeats(text: string): string {
  return text.replace(/(.)\1{2,}/gu, "$1$1");
}

function sanitizeText(text: string): string {
  return text
    .replace(/```[\s\S]*?(?:```|$)/gu, (m) => " ".repeat(m.length))
    .replace(/https?:\/\/\S+/giu, (m) => " ".repeat(m.length))
    .replace(/(?:\/Users\/|\/System\/|\/Library\/|\/var\/|\/tmp\/|\/opt\/|~\/)[^\s"'`<>)}\]]+/gu, (m) =>
      " ".repeat(m.length)
    );
}

function matchRussianToken(rawLower: string): { group: string; severity: Severity } | null {
  const norm = normalizeRu(rawLower);

  // 1. Censored tokens like б***ь, х*й, х****, п*****
  if (/[*@#_]/.test(norm)) {
    for (const rule of RU_CENSORED_RULES) {
      if (rule.pattern.test(norm)) {
        return { group: rule.group, severity: rule.severity };
      }
    }
    return null;
  }

  // Build normalized candidate forms: original, deobfuscated (homoglyphs/leetspeak), repeat-collapsed
  const candidates: string[] = [norm];
  const deobf = deobfuscateRu(norm);
  if (deobf) candidates.push(deobf);

  const baseCount = candidates.length;
  for (let i = 0; i < baseCount; i++) {
    const base = candidates[i]!;
    const c2 = collapseTripleRepeats(base);
    if (c2 !== base && !candidates.includes(c2)) candidates.push(c2);
    const c1 = collapseAllRepeats(base);
    if (c1 !== base && !candidates.includes(c1)) candidates.push(c1);
  }

  for (const candidate of candidates) {
    if (isRuExcluded(candidate)) {
      return null;
    }
    // Layer A: Exact curated lexicon (1,525 wordforms from open Russian profanity dictionaries)
    const lexHit = RU_LEXICON.get(candidate);
    if (lexHit) {
      return lexHit;
    }
    // Layer B: Full morphological rules (prefixes, suffixes, alternations, compounds, typos, translit)
    for (const rule of RU_RULES) {
      if (rule.pattern.test(candidate)) {
        return { group: rule.group, severity: rule.severity };
      }
    }
  }
  return null;
}

function matchEnglishToken(rawLower: string): { group: string; severity: Severity } | null {
  if (/[*@#_]/.test(rawLower)) {
    for (const rule of EN_CENSORED_RULES) {
      if (rule.pattern.test(rawLower)) {
        return { group: rule.group, severity: rule.severity };
      }
    }
    return null;
  }
  if (!/^[a-z]+$/.test(rawLower)) {
    return null;
  }
  const direct = EN_WORD_MAP.get(rawLower);
  if (direct) {
    return { group: direct.group, severity: direct.severity };
  }
  const c2 = collapseTripleRepeats(rawLower);
  if (c2 !== rawLower) {
    const hit2 = EN_WORD_MAP.get(c2);
    if (hit2) return { group: hit2.group, severity: hit2.severity };
  }
  const c1 = collapseAllRepeats(rawLower);
  if (c1 !== rawLower && c1 !== c2) {
    const hit1 = EN_WORD_MAP.get(c1);
    if (hit1) return { group: hit1.group, severity: hit1.severity };
  }
  return null;
}

export function detect(text: string, options: DetectOptions = {}): DetectResult {
  const lang = options.lang ?? "all";
  const searchText = options.stripCodeAndUrls !== false ? sanitizeText(text) : text;
  const matches: ProfanityMatch[] = [];

  TOKEN_RE.lastIndex = 0;
  let tokenMatch: RegExpExecArray | null;
  while ((tokenMatch = TOKEN_RE.exec(searchText)) !== null) {
    const raw = tokenMatch[0];
    if (raw.length < 2) {
      continue;
    }
    const lower = raw.toLowerCase();

    if (lang === "all" || lang === "ru") {
      const ruHit = matchRussianToken(lower);
      if (ruHit) {
        matches.push({
          word: lower,
          index: tokenMatch.index,
          severity: ruHit.severity,
          group: ruHit.group,
          lang: "ru",
        });
        continue;
      }
    }

    if (lang === "all" || lang === "en") {
      const enHit = matchEnglishToken(lower);
      if (enHit) {
        matches.push({
          word: lower,
          index: tokenMatch.index,
          severity: enHit.severity,
          group: enHit.group,
          lang: "en",
        });
      }
    }
  }

  return { count: matches.length, matches };
}
