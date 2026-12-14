import type { ScanReport } from "./scan.ts";

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return ch;
    }
  });
}

function fmt(n: number): string {
  return n.toLocaleString("ru-RU");
}

function pct(num: number, den: number): string {
  return den > 0 ? `${((num / den) * 100).toFixed(1)}%` : "0.0%";
}

const CHART_VARS = [
  "var(--destructive)",
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
];

/**
 * Self-contained HTML tailored for T3 Code's inline `html_render` frame:
 * - No outer background, border, or side padding on html/body
 * - Uses T3 theme CSS variables
 * - Fluid 728px desktop / 360px mobile layout with fixed-height charts
 */
export function renderInlineHtmlReport(report: ScanReport): string {
  const swearsPer100 =
    report.totalMessages > 0 ? ((report.totalSwears / report.totalMessages) * 100).toFixed(1) : "0.0";
  const ruPct = report.totalSwears > 0 ? (report.ruSwears / report.totalSwears) * 100 : 0;
  const enPct = report.totalSwears > 0 ? (report.enSwears / report.totalSwears) * 100 : 0;
  const strongPct = report.totalSwears > 0 ? (report.severity.strong / report.totalSwears) * 100 : 0;
  const modPct = report.totalSwears > 0 ? (report.severity.moderate / report.totalSwears) * 100 : 0;
  const mildPct = report.totalSwears > 0 ? (report.severity.mild / report.totalSwears) * 100 : 0;

  const maxAgent = Math.max(1, ...report.agents.map((a) => a.swears));
  const maxProv = Math.max(1, ...report.t3Providers.map((p) => p.swears));
  const maxGroup = Math.max(1, ...report.groups.map((g) => g.count));
  const maxMonth = Math.max(1, ...report.months.map((m) => m.swears));
  const maxHour = Math.max(1, ...report.hours.map((h) => h.swears));

  const agentBars = report.agents
    .map((a, idx) => {
      const col = CHART_VARS[idx % CHART_VARS.length];
      const w = a.swears > 0 ? Math.max(2, (a.swears / maxAgent) * 100) : 0;
      return `
        <div class="row-bar">
          <div class="row-top">
            <span class="row-name"><i class="dot" style="background:${col}"></i>${esc(a.name)}</span>
            <span class="row-meta"><strong>${fmt(a.swears)}</strong> · ${fmt(a.swearMessages)}/${fmt(a.messages)} (${pct(a.swearMessages, a.messages)}) · RU ${fmt(a.ruSwears)} / EN ${fmt(a.enSwears)}</span>
          </div>
          <div class="track"><div class="fill" style="width:${w.toFixed(1)}%;background:${col}"></div></div>
        </div>`;
    })
    .join("");

  const provBars = report.t3Providers
    .filter((p) => p.messages >= 5 || p.swears > 0)
    .map((p, idx) => {
      const col = CHART_VARS[(idx + 1) % CHART_VARS.length];
      const w = p.swears > 0 ? Math.max(2, (p.swears / maxProv) * 100) : 0;
      return `
        <div class="row-bar">
          <div class="row-top">
            <span class="row-name"><i class="dot" style="background:${col}"></i>${esc(p.provider)}</span>
            <span class="row-meta"><strong>${fmt(p.swears)}</strong> · ${fmt(p.swearMessages)}/${fmt(p.messages)} (${pct(p.swearMessages, p.messages)})</span>
          </div>
          <div class="track"><div class="fill" style="width:${w.toFixed(1)}%;background:${col}"></div></div>
        </div>`;
    })
    .join("");

  const topWords = report.groups
    .slice(0, 18)
    .map((g) => {
      const w = Math.max(2, (g.count / maxGroup) * 100);
      const col = g.lang === "ru" ? "var(--destructive)" : "var(--chart-2)";
      const forms = Object.entries(g.variants)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 4)
        .map(([word, cnt]) => `${esc(word)} ×${cnt}`)
        .join(", ");
      return `
        <tr>
          <td class="nowrap"><strong>${esc(g.group)}</strong> <span class="tag tag-${g.lang}">${g.lang.toUpperCase()}</span></td>
          <td class="num nowrap"><strong>${fmt(g.count)}</strong></td>
          <td class="bar-td"><div class="track"><div class="fill" style="width:${w.toFixed(1)}%;background:${col}"></div></div></td>
          <td class="muted forms">${forms}</td>
        </tr>`;
    })
    .join("");

  const visibleMonths = report.months.filter((m) => m.messages >= 10 || m.swears > 0);
  const monthCols = visibleMonths
    .map((m) => {
      const h = m.swears > 0 ? Math.max(4, (m.swears / maxMonth) * 100) : 0;
      const rate = m.messages > 0 ? ((m.swearMessages / m.messages) * 100).toFixed(0) : "0";
      return `
        <div class="m-col">
          <div class="m-val">${fmt(m.swears)}</div>
          <div class="m-track"><div class="m-fill" style="height:${h.toFixed(1)}%"></div></div>
          <div class="m-lbl">${esc(m.month.slice(2))}</div>
          <div class="m-sub">${rate}%</div>
        </div>`;
    })
    .join("");

  const hourCols = report.hours
    .map((h) => {
      const pctH = h.swears > 0 ? Math.max(3, (h.swears / maxHour) * 100) : 0;
      const night = h.hour >= 23 || h.hour <= 5;
      return `
        <div class="h-col">
          <div class="h-track"><div class="h-fill" style="height:${pctH.toFixed(1)}%;background:${night ? "var(--chart-4)" : "var(--chart-2)"}"></div></div>
          <div class="h-lbl">${h.hour % 4 === 0 ? String(h.hour).padStart(2, "0") : ""}</div>
        </div>`;
    })
    .join("");

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      font-family: var(--font-sans, ui-sans-serif, system-ui, sans-serif);
      font-size: 13px;
      line-height: 1.45;
      color: var(--foreground);
    }
    .grid-4 {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 12px;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 12px;
    }
    .box {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius, 10px);
      padding: 16px;
      margin-bottom: 12px;
    }
    .grid-4 .box, .grid-2 .box { margin-bottom: 0; }
    .k-lbl {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted-foreground);
      font-weight: 600;
    }
    .k-val {
      font-size: 24px;
      font-weight: 800;
      letter-spacing: -0.02em;
      margin-top: 4px;
      font-variant-numeric: tabular-nums;
    }
    .k-sub {
      font-size: 11px;
      color: var(--muted-foreground);
      margin-top: 2px;
    }
    .c-red { color: var(--destructive); }
    .c-warn { color: var(--warning); }
    .c-info { color: var(--info); }
    .c-accent { color: var(--chart-4); }

    .sec-title {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted-foreground);
      margin: 0 0 12px 0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .sec-sub {
      font-size: 11px;
      font-weight: 400;
      text-transform: none;
      letter-spacing: 0;
    }
    .seg-bar {
      display: flex;
      height: 10px;
      border-radius: 5px;
      overflow: hidden;
      background: var(--secondary);
      margin: 8px 0;
    }
    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      font-size: 11px;
      color: var(--muted-foreground);
    }
    .dot {
      display: inline-block;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      margin-right: 6px;
      vertical-align: middle;
    }
    .row-bar { margin-bottom: 10px; }
    .row-bar:last-child { margin-bottom: 0; }
    .row-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      margin-bottom: 4px;
      flex-wrap: wrap;
    }
    .row-name { font-weight: 600; }
    .row-meta {
      font-size: 11px;
      color: var(--muted-foreground);
      font-variant-numeric: tabular-nums;
    }
    .row-meta strong { color: var(--foreground); }
    .track {
      width: 100%;
      height: 7px;
      background: var(--secondary);
      border-radius: 4px;
      overflow: hidden;
    }
    .fill { height: 100%; border-radius: 4px; }

    .tbl-wrap { overflow-x: auto; }
    table {
      width: 100%;
      border-collapse: collapse;
      font-variant-numeric: tabular-nums;
    }
    th, td {
      padding: 6px 6px;
      border-bottom: 1px solid var(--border);
      text-align: left;
      vertical-align: middle;
    }
    th {
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted-foreground);
    }
    tr:last-child td { border-bottom: 0; }
    .num { text-align: right; }
    .nowrap { white-space: nowrap; }
    .bar-td { width: 90px; min-width: 70px; }
    .muted { color: var(--muted-foreground); }
    .forms { font-size: 11px; }
    .tag {
      display: inline-block;
      padding: 1px 4px;
      border-radius: 4px;
      font-size: 9px;
      font-weight: 700;
      margin-left: 4px;
      vertical-align: middle;
    }
    .tag-ru { background: var(--destructive-surface, rgba(239,68,68,0.16)); color: var(--destructive); }
    .tag-en { background: var(--secondary); color: var(--chart-2); }

    .m-chart {
      display: flex;
      align-items: flex-end;
      gap: 8px;
      height: 150px;
    }
    .m-col {
      flex: 1;
      min-width: 0;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .m-val { font-size: 10px; font-weight: 700; margin-bottom: 3px; font-variant-numeric: tabular-nums; }
    .m-track {
      width: 100%;
      max-width: 38px;
      flex: 1;
      background: var(--secondary);
      border-radius: 4px;
      display: flex;
      align-items: flex-end;
      overflow: hidden;
    }
    .m-fill { width: 100%; background: var(--destructive); border-radius: 3px 3px 0 0; }
    .m-lbl { font-size: 10px; color: var(--muted-foreground); margin-top: 4px; }
    .m-sub { font-size: 9px; color: var(--muted-foreground); }

    .h-chart {
      display: grid;
      grid-template-columns: repeat(24, minmax(0, 1fr));
      gap: 3px;
      height: 120px;
    }
    .h-col {
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .h-track {
      width: 100%;
      flex: 1;
      background: var(--secondary);
      border-radius: 3px;
      display: flex;
      align-items: flex-end;
      overflow: hidden;
    }
    .h-fill { width: 100%; border-radius: 2px 2px 0 0; }
    .h-lbl { font-size: 9px; color: var(--muted-foreground); margin-top: 4px; height: 12px; }

    @media (max-width: 560px) {
      .grid-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .grid-2 { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="grid-4">
    <div class="box">
      <div class="k-lbl">Всего матов</div>
      <div class="k-val c-red">${fmt(report.totalSwears)}</div>
      <div class="k-sub">${swearsPer100} на 100 сообщ.</div>
    </div>
    <div class="box">
      <div class="k-lbl">С матом</div>
      <div class="k-val c-warn">${fmt(report.swearMessages)}</div>
      <div class="k-sub">${pct(report.swearMessages, report.totalMessages)} сообщений</div>
    </div>
    <div class="box">
      <div class="k-lbl">Проверено</div>
      <div class="k-val c-info">${fmt(report.totalMessages)}</div>
      <div class="k-sub">−${fmt(report.dedupedOutMessages)} дубл.</div>
    </div>
    <div class="box">
      <div class="k-lbl">RU / EN</div>
      <div class="k-val c-accent">${ruPct.toFixed(0)}% / ${enPct.toFixed(0)}%</div>
      <div class="k-sub">${fmt(report.ruSwears)} RU · ${fmt(report.enSwears)} EN</div>
    </div>
  </div>

  <div class="grid-2">
    <div class="box">
      <div class="k-lbl">Жёсткость лексики</div>
      <div class="seg-bar">
        <div style="width:${strongPct.toFixed(1)}%;background:var(--destructive)"></div>
        <div style="width:${modPct.toFixed(1)}%;background:var(--warning)"></div>
        <div style="width:${mildPct.toFixed(1)}%;background:var(--chart-2)"></div>
      </div>
      <div class="legend">
        <span><i class="dot" style="background:var(--destructive)"></i>Жёсткий ${fmt(report.severity.strong)} (${strongPct.toFixed(1)}%)</span>
        <span><i class="dot" style="background:var(--warning)"></i>Средний ${fmt(report.severity.moderate)}</span>
        <span><i class="dot" style="background:var(--chart-2)"></i>Мягкий ${fmt(report.severity.mild)}</span>
      </div>
    </div>
    <div class="box">
      <div class="k-lbl">Язык (RU vs EN)</div>
      <div class="seg-bar">
        <div style="width:${ruPct.toFixed(1)}%;background:var(--destructive)"></div>
        <div style="width:${enPct.toFixed(1)}%;background:var(--chart-2)"></div>
      </div>
      <div class="legend">
        <span><i class="dot" style="background:var(--destructive)"></i>Русский ${fmt(report.ruSwears)} (${ruPct.toFixed(1)}%)</span>
        <span><i class="dot" style="background:var(--chart-2)"></i>English ${fmt(report.enSwears)} (${enPct.toFixed(1)}%)</span>
      </div>
    </div>
  </div>

  <div class="grid-2">
    <div class="box">
      <div class="sec-title"><span>По агентам</span><span class="sec-sub">дедуплицировано</span></div>
      ${agentBars}
    </div>
    <div class="box">
      <div class="sec-title"><span>Внутри T3 Code по провайдерам</span><span class="sec-sub">statev2.sqlite</span></div>
      ${provBars}
    </div>
  </div>

  <div class="box">
    <div class="sec-title"><span>Топ-18 групп мата и ругательств</span><span class="sec-sub">с основными формами</span></div>
    <div class="tbl-wrap">
      <table>
        <thead>
          <tr><th>Группа</th><th class="num">Раз</th><th>Шкала</th><th>Частые формы</th></tr>
        </thead>
        <tbody>${topWords}</tbody>
      </table>
    </div>
  </div>

  <div class="grid-2">
    <div class="box">
      <div class="sec-title"><span>Динамика по месяцам</span><span class="sec-sub">маты и % сообщ.</span></div>
      <div class="m-chart">${monthCols}</div>
    </div>
    <div class="box">
      <div class="sec-title"><span>По часам суток</span><span class="sec-sub">фиол. = ночь 23–05</span></div>
      <div class="h-chart">${hourCols}</div>
    </div>
  </div>
</body>
</html>`;
}
