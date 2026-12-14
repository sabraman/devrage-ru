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

function fmtNum(n: number): string {
  return n.toLocaleString("ru-RU");
}

function fmtPct(num: number, den: number): string {
  if (den <= 0) return "0.0%";
  return `${((num / den) * 100).toFixed(1)}%`;
}

const AGENT_COLORS: Record<string, string> = {
  t3code: "#ff5c7c",
  opencode: "#4cc9f0",
  codex: "#52d18c",
  cursor: "#7b9cff",
  antigravity: "#c084fc",
  zed: "#f5b841",
  cline: "#fb923c",
  claude: "#e879f9",
  amp: "#facc15",
  pi: "#38bdf8",
  goose: "#94a3b8",
};

const SEV_LABELS: Record<string, { label: string; color: string }> = {
  strong: { label: "Жёсткий мат", color: "#ff4d6d" },
  moderate: { label: "Средняя грубость", color: "#f59e0b" },
  mild: { label: "Мягкая", color: "#38bdf8" },
};

export function renderHtmlReport(report: ScanReport): string {
  const swearMsgRate = fmtPct(report.swearMessages, report.totalMessages);
  const swearsPer100 =
    report.totalMessages > 0 ? ((report.totalSwears / report.totalMessages) * 100).toFixed(1) : "0.0";

  const maxGroup = Math.max(1, ...report.groups.map((g) => g.count));
  const maxAgent = Math.max(1, ...report.agents.map((a) => a.swears));
  const maxProv = Math.max(1, ...report.t3Providers.map((p) => p.swears));
  const maxMonth = Math.max(1, ...report.months.map((m) => m.swears));
  const maxHour = Math.max(1, ...report.hours.map((h) => h.swears));

  const ruPct = report.totalSwears > 0 ? (report.ruSwears / report.totalSwears) * 100 : 0;
  const enPct = report.totalSwears > 0 ? (report.enSwears / report.totalSwears) * 100 : 0;

  const strongPct = report.totalSwears > 0 ? (report.severity.strong / report.totalSwears) * 100 : 0;
  const modPct = report.totalSwears > 0 ? (report.severity.moderate / report.totalSwears) * 100 : 0;
  const mildPct = report.totalSwears > 0 ? (report.severity.mild / report.totalSwears) * 100 : 0;

  const agentRows = report.agents
    .map((a) => {
      const color = AGENT_COLORS[a.name] ?? "#94a3b8";
      const barW = a.swears > 0 ? Math.max(2, (a.swears / maxAgent) * 100) : 0;
      const dedupeNote =
        a.dedupedMessages > 0
          ? `<span class="dim"> (−${fmtNum(a.dedupedMessages)} дубл. с T3)</span>`
          : "";
      return `
        <tr>
          <td><span class="dot" style="background:${color}"></span><strong>${esc(a.name)}</strong></td>
          <td class="num strong-num">${fmtNum(a.swears)}</td>
          <td class="num">${fmtNum(a.swearMessages)} / ${fmtNum(a.messages)}${dedupeNote}</td>
          <td class="num">${fmtPct(a.swearMessages, a.messages)}</td>
          <td class="num"><span class="pill-ru">RU ${fmtNum(a.ruSwears)}</span> <span class="pill-en">EN ${fmtNum(a.enSwears)}</span></td>
          <td class="bar-cell"><div class="bar-track"><div class="bar-fill" style="width:${barW.toFixed(1)}%;background:${color}"></div></div></td>
        </tr>`;
    })
    .join("");

  const providerRows = report.t3Providers
    .map((p) => {
      const color = AGENT_COLORS[p.provider] ?? "#c084fc";
      const barW = p.swears > 0 ? Math.max(2, (p.swears / maxProv) * 100) : 0;
      return `
        <tr>
          <td><span class="dot" style="background:${color}"></span><strong>${esc(p.provider)}</strong></td>
          <td class="num strong-num">${fmtNum(p.swears)}</td>
          <td class="num">${fmtNum(p.swearMessages)} / ${fmtNum(p.messages)}</td>
          <td class="num">${fmtPct(p.swearMessages, p.messages)}</td>
          <td class="bar-cell"><div class="bar-track"><div class="bar-fill" style="width:${barW.toFixed(1)}%;background:${color}"></div></div></td>
        </tr>`;
    })
    .join("");

  const topWordsRows = report.groups
    .slice(0, 25)
    .map((g) => {
      const sev = SEV_LABELS[g.severity] ?? { label: g.severity, color: "#94a3b8" };
      const barW = Math.max(2, (g.count / maxGroup) * 100);
      const variants = Object.entries(g.variants)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 6)
        .map(([w, c]) => `${esc(w)} <span class="dim">×${c}</span>`)
        .join(", ");
      return `
        <tr>
          <td><strong>${esc(g.group)}</strong> <span class="badge badge-${g.lang}">${g.lang.toUpperCase()}</span></td>
          <td><span class="sev" style="color:${sev.color}">${sev.label}</span></td>
          <td class="num strong-num">${fmtNum(g.count)}</td>
          <td class="bar-cell"><div class="bar-track"><div class="bar-fill" style="width:${barW.toFixed(1)}%;background:${sev.color}"></div></div></td>
          <td class="variants">${variants}</td>
        </tr>`;
    })
    .join("");

  const monthBars = report.months
    .map((m) => {
      const h = m.swears > 0 ? Math.max(4, (m.swears / maxMonth) * 100) : 0;
      const rate = m.messages > 0 ? ((m.swearMessages / m.messages) * 100).toFixed(1) : "0.0";
      return `
        <div class="col-item" title="${esc(m.month)}: ${m.swears} матов в ${m.swearMessages}/${m.messages} сообщ. (${rate}%)">
          <div class="col-val">${m.swears}</div>
          <div class="col-track"><div class="col-fill" style="height:${h.toFixed(1)}%"></div></div>
          <div class="col-lbl">${esc(m.month.slice(2))}</div>
          <div class="col-sub">${rate}%</div>
        </div>`;
    })
    .join("");

  const hourBars = report.hours
    .map((h) => {
      const pct = h.swears > 0 ? Math.max(3, (h.swears / maxHour) * 100) : 0;
      const isNight = h.hour >= 23 || h.hour <= 5;
      return `
        <div class="hour-item" title="${String(h.hour).padStart(2, "0")}:00 — ${h.swears} матов (${h.messages} сообщ.)">
          <div class="hour-track"><div class="hour-fill ${isNight ? "night" : ""}" style="height:${pct.toFixed(1)}%"></div></div>
          <div class="hour-lbl">${h.hour % 3 === 0 ? String(h.hour).padStart(2, "0") : ""}</div>
        </div>`;
    })
    .join("");

  const hottestDays = [...report.days]
    .filter((d) => d.swears > 0)
    .sort((a, b) => b.swears - a.swears)
    .slice(0, 7)
    .map(
      (d) => `
      <div class="hot-day">
        <span class="hot-date">${esc(d.day)}</span>
        <span class="hot-count">${fmtNum(d.swears)} матов</span>
        <span class="dim">${fmtNum(d.swearMessages)}/${fmtNum(d.messages)} сообщ. (${fmtPct(d.swearMessages, d.messages)})</span>
      </div>`
    )
    .join("");

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>devrage RU — отчёт по матам во всех агентах</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0b0e14;
      --panel: #131822;
      --panel-2: #0f131c;
      --border: #232b3a;
      --text: #eef2f8;
      --muted: #93a0b4;
      --dim: #657186;
      --red: #ff4d6d;
      --amber: #f59e0b;
      --blue: #38bdf8;
      --purple: #c084fc;
      --green: #52d18c;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px;
      background: var(--bg);
      color: var(--text);
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 13px;
      line-height: 1.45;
    }
    .wrap { max-width: 1120px; margin: 0 auto; }
    header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 12px;
      padding-bottom: 14px;
      margin-bottom: 18px;
      border-bottom: 1px solid var(--border);
    }
    h1 { margin: 0; font-size: 22px; letter-spacing: -0.02em; }
    h1 span { color: var(--red); }
    .meta { color: var(--muted); font-size: 12px; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }
    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px 16px;
    }
    .card-lbl {
      color: var(--muted);
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      font-weight: 700;
    }
    .card-val {
      font-size: 30px;
      font-weight: 800;
      letter-spacing: -0.03em;
      margin-top: 6px;
      font-variant-numeric: tabular-nums;
    }
    .card-sub { color: var(--muted); font-size: 12px; margin-top: 4px; }
    .val-red { color: var(--red); }
    .val-amber { color: var(--amber); }
    .val-purple { color: var(--purple); }
    .val-blue { color: var(--blue); }

    .split-bars {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 16px;
    }
    .seg-bar {
      display: flex;
      height: 12px;
      border-radius: 6px;
      overflow: hidden;
      background: #1d2433;
      margin: 10px 0 8px;
    }
    .seg-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 12px;
      color: var(--muted);
    }

    .panel {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      margin-bottom: 16px;
      overflow: hidden;
    }
    .panel-hd {
      padding: 11px 16px;
      border-bottom: 1px solid var(--border);
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--muted);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .panel-bd { padding: 14px 16px; }

    .two-col {
      display: grid;
      grid-template-columns: 1.25fr 1fr;
      gap: 16px;
    }

    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td {
      padding: 8px 8px;
      border-bottom: 1px solid #1d2433;
      text-align: left;
      vertical-align: middle;
    }
    th {
      color: var(--dim);
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    tr:last-child td { border-bottom: 0; }
    .num { text-align: right; white-space: nowrap; }
    .strong-num { font-weight: 700; color: var(--text); }
    .dim { color: var(--dim); font-size: 11px; }
    .dot {
      display: inline-block;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      margin-right: 7px;
    }
    .bar-cell { width: 140px; }
    .bar-track {
      width: 100%;
      height: 8px;
      background: #1d2433;
      border-radius: 4px;
      overflow: hidden;
    }
    .bar-fill { height: 100%; border-radius: 4px; }
    .badge {
      display: inline-block;
      padding: 1px 5px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 700;
      margin-left: 5px;
    }
    .badge-ru { background: rgba(255, 77, 109, 0.16); color: #ff7a93; }
    .badge-en { background: rgba(56, 189, 248, 0.16); color: #7dd3fc; }
    .pill-ru { color: #ff7a93; font-size: 11px; margin-right: 6px; }
    .pill-en { color: #7dd3fc; font-size: 11px; }
    .sev { font-size: 11px; font-weight: 600; white-space: nowrap; }
    .variants { color: var(--muted); font-size: 12px; }

    .month-chart {
      display: flex;
      align-items: flex-end;
      gap: 10px;
      height: 170px;
      padding-top: 18px;
    }
    .col-item {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      height: 100%;
    }
    .col-val { font-size: 11px; font-weight: 700; color: var(--text); margin-bottom: 4px; }
    .col-track {
      width: 100%;
      max-width: 48px;
      flex: 1;
      background: #1b2230;
      border-radius: 5px 5px 2px 2px;
      display: flex;
      align-items: flex-end;
      overflow: hidden;
    }
    .col-fill {
      width: 100%;
      background: linear-gradient(180deg, #ff4d6d 0%, #c92a49 100%);
      border-radius: 4px 4px 0 0;
    }
    .col-lbl { font-size: 11px; color: var(--muted); margin-top: 6px; }
    .col-sub { font-size: 10px; color: var(--dim); }

    .hour-chart {
      display: grid;
      grid-template-columns: repeat(24, minmax(0, 1fr));
      gap: 4px;
      height: 130px;
      align-items: end;
    }
    .hour-item {
      display: flex;
      flex-direction: column;
      align-items: center;
      height: 100%;
    }
    .hour-track {
      width: 100%;
      flex: 1;
      background: #1b2230;
      border-radius: 3px;
      display: flex;
      align-items: flex-end;
      overflow: hidden;
    }
    .hour-fill { width: 100%; background: var(--blue); border-radius: 2px 2px 0 0; }
    .hour-fill.night { background: var(--purple); }
    .hour-lbl { font-size: 10px; color: var(--dim); margin-top: 5px; height: 14px; }

    .hot-day {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 6px 0;
      border-bottom: 1px solid #1d2433;
      gap: 10px;
    }
    .hot-day:last-child { border-bottom: 0; }
    .hot-date { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--text); }
    .hot-count { font-weight: 700; color: var(--red); }

    @media (max-width: 820px) {
      .kpi-grid, .split-bars, .two-col { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1><span>devrage</span> · RU + EN</h1>
        <div class="meta">${esc(report.scope)} · дедупликация между агентами: ${report.dedupe ? "вкл" : "выкл"} (снято ${fmtNum(report.dedupedOutMessages)} дубл.)</div>
      </div>
      <div class="meta">Сформировано: ${esc(new Date(report.generatedAt).toLocaleString("ru-RU"))}</div>
    </header>

    <section class="kpi-grid">
      <div class="card">
        <div class="card-lbl">Всего матов</div>
        <div class="card-val val-red">${fmtNum(report.totalSwears)}</div>
        <div class="card-sub">${swearsPer100} на 100 сообщений</div>
      </div>
      <div class="card">
        <div class="card-lbl">Сообщений с матом</div>
        <div class="card-val val-amber">${fmtNum(report.swearMessages)}</div>
        <div class="card-sub">${swearMsgRate} от всех сообщений</div>
      </div>
      <div class="card">
        <div class="card-lbl">Уникальных сообщений</div>
        <div class="card-val val-blue">${fmtNum(report.totalMessages)}</div>
        <div class="card-sub">сырых по базам: ${fmtNum(report.rawTotalMessages)}</div>
      </div>
      <div class="card">
        <div class="card-lbl">Русский vs English</div>
        <div class="card-val val-purple">${ruPct.toFixed(0)}% / ${enPct.toFixed(0)}%</div>
        <div class="card-sub">RU: ${fmtNum(report.ruSwears)} · EN: ${fmtNum(report.enSwears)}</div>
      </div>
    </section>

    <section class="split-bars">
      <div class="card">
        <div class="card-lbl">Распределение по жёсткости</div>
        <div class="seg-bar">
          <div style="width:${strongPct.toFixed(1)}%;background:#ff4d6d"></div>
          <div style="width:${modPct.toFixed(1)}%;background:#f59e0b"></div>
          <div style="width:${mildPct.toFixed(1)}%;background:#38bdf8"></div>
        </div>
        <div class="seg-legend">
          <span><i class="dot" style="background:#ff4d6d"></i>Жёсткий мат: <strong>${fmtNum(report.severity.strong)}</strong> (${strongPct.toFixed(1)}%)</span>
          <span><i class="dot" style="background:#f59e0b"></i>Средняя: <strong>${fmtNum(report.severity.moderate)}</strong> (${modPct.toFixed(1)}%)</span>
          <span><i class="dot" style="background:#38bdf8"></i>Мягкая: <strong>${fmtNum(report.severity.mild)}</strong> (${mildPct.toFixed(1)}%)</span>
        </div>
      </div>
      <div class="card">
        <div class="card-lbl">Язык ярости (RU vs EN)</div>
        <div class="seg-bar">
          <div style="width:${ruPct.toFixed(1)}%;background:#ff4d6d"></div>
          <div style="width:${enPct.toFixed(1)}%;background:#38bdf8"></div>
        </div>
        <div class="seg-legend">
          <span><i class="dot" style="background:#ff4d6d"></i>Русский мат: <strong>${fmtNum(report.ruSwears)}</strong> (${ruPct.toFixed(1)}%)</span>
          <span><i class="dot" style="background:#38bdf8"></i>English swears: <strong>${fmtNum(report.enSwears)}</strong> (${enPct.toFixed(1)}%)</span>
        </div>
      </div>
    </section>

    <section class="panel">
      <div class="panel-hd"><span>По агентам</span><span class="dim">T3 Code приоритетен при дедупликации</span></div>
      <div class="panel-bd">
        <table>
          <thead>
            <tr>
              <th>Агент</th>
              <th class="num">Матов</th>
              <th class="num">С матом / всего</th>
              <th class="num">% рейдж-сообщ.</th>
              <th class="num">RU / EN</th>
              <th>Доля</th>
            </tr>
          </thead>
          <tbody>${agentRows}</tbody>
        </table>
      </div>
    </section>

    ${
      report.t3Providers.length > 0
        ? `<section class="panel">
      <div class="panel-hd"><span>Внутри T3 Code — по провайдерам (кого ты материл чаще всего)</span><span class="dim">из statev2.sqlite</span></div>
      <div class="panel-bd">
        <table>
          <thead>
            <tr>
              <th>Провайдер в T3 Code</th>
              <th class="num">Матов</th>
              <th class="num">С матом / всего</th>
              <th class="num">% рейдж-сообщ.</th>
              <th>Шкала</th>
            </tr>
          </thead>
          <tbody>${providerRows}</tbody>
        </table>
      </div>
    </section>`
        : ""
    }

    <section class="panel">
      <div class="panel-hd"><span>Топ слов и семейств</span><span class="dim">группировка по корню</span></div>
      <div class="panel-bd">
        <table>
          <thead>
            <tr>
              <th>Группа</th>
              <th>Уровень</th>
              <th class="num">Раз</th>
              <th>Шкала</th>
              <th>Топ форм</th>
            </tr>
          </thead>
          <tbody>${topWordsRows}</tbody>
        </table>
      </div>
    </section>

    <section class="two-col">
      <div class="panel">
        <div class="panel-hd"><span>Динамика по месяцам</span><span class="dim">число матов и % сообщений</span></div>
        <div class="panel-bd">
          <div class="month-chart">${monthBars || '<div class="dim">Нет данных с датами</div>'}</div>
        </div>
      </div>
      <div class="panel">
        <div class="panel-hd"><span>Самые жаркие дни</span><span class="dim">топ-7 пиков</span></div>
        <div class="panel-bd">
          ${hottestDays || '<div class="dim">Нет данных</div>'}
        </div>
      </div>
    </section>

    <section class="panel">
      <div class="panel-hd"><span>Ярость по часам суток</span><span class="dim">фиолетовый = ночные сессии (23:00–05:59)</span></div>
      <div class="panel-bd">
        <div class="hour-chart">${hourBars}</div>
      </div>
    </section>
  </div>
</body>
</html>`;
}
