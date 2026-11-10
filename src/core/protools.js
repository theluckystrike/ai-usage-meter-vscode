'use strict';
// Zovo Pro tools of the usage meter (0.3.0). Pure: entries in, text out; no VS Code, no I/O, no network.
//   periods(now)                       the ranges the user can pick (this month, last month, last 7/30/90 days)
//   usageCsv(entries, opts)            CSV, one row per day x tool x account x project x model, or one row per reply
//   usageReport(entries, opts)         Markdown report of a period, compared with the period before it
const { costOf } = require('./prices');
const { dayKey, dayStart, TOOL_NAMES } = require('./aggregate');

const DAY = 24 * 60 * 60 * 1000;

function monthStart(now, back = 0) { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth() - back, 1).getTime(); }
const monthName = (ms) => new Date(ms).toLocaleString('en-US', { month: 'long', year: 'numeric' });

/** The periods to pick from: { id, label, from, to } with to exclusive. */
function periods(now) {
  const tomorrow = dayStart(now, -1);
  return [
    { id: 'thisMonth', label: `This month (${monthName(now)}, so far)`, from: monthStart(now, 0), to: tomorrow },
    { id: 'lastMonth', label: `Last month (${monthName(monthStart(now, 1))})`, from: monthStart(now, 1), to: monthStart(now, 0) },
    { id: 'last7', label: 'Last 7 days', from: dayStart(now, 6), to: tomorrow },
    { id: 'last30', label: 'Last 30 days', from: dayStart(now, 29), to: tomorrow },
    { id: 'last90', label: 'Last 90 days', from: dayStart(now, 89), to: tomorrow },
  ];
}

/** The period before p, of the same length (months: the month before). */
function previous(p) {
  if (p.id === 'thisMonth' || p.id === 'lastMonth') {
    const from = monthStart(p.from, 1);
    const len = p.to - p.from;
    return { id: 'prev', label: monthName(from), from, to: Math.min(p.from, from + len) };
  }
  return { id: 'prev', label: 'the period before', from: p.from - (p.to - p.from), to: p.from };
}

function zero() { return { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, total: 0, cost: 0, unpriced: 0, replies: 0 }; }
function add(a, e, cost) {
  a.input += e.input; a.output += e.output; a.cacheWrite += e.cacheWrite; a.cacheRead += e.cacheRead;
  const t = e.input + e.output + e.cacheWrite + e.cacheRead;
  a.total += t; a.replies++;
  if (cost === null) a.unpriced += t; else a.cost += cost;
}

function inRange(entries, p, tools) {
  const out = [];
  for (const e of entries) if (e.ts >= p.from && e.ts < p.to && (!tools || tools[e.tool] !== false)) out.push(e);
  return out.sort((a, b) => a.ts - b.ts);
}

/** CSV cell, quoted when needed; text that a spreadsheet would run as a formula gets a leading '. */
function cell(v) {
  if (v === undefined || v === null) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const line = (cells) => cells.map(cell).join(',') + '\r\n';
const usd = (n) => (Math.round(n * 1e6) / 1e6).toFixed(6).replace(/0{1,4}$/, '');
const localTime = (ms) => { const d = new Date(ms); const p = (n) => String(n).padStart(2, '0'); return `${dayKey(ms)} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };

const CSV_DAILY = ['date', 'tool', 'account', 'project', 'model', 'replies', 'input_tokens', 'output_tokens', 'cache_write_tokens', 'cache_read_tokens', 'total_tokens', 'estimated_cost_usd', 'unpriced_tokens'];
const CSV_REPLIES = ['time_local', 'tool', 'account', 'project', 'model', 'input_tokens', 'output_tokens', 'cache_write_tokens', 'cache_read_tokens', 'total_tokens', 'estimated_cost_usd'];

/**
 * opts: { period: { from, to }, table (prices), level: 'daily' | 'replies', tools }.
 * Returns { csv, rows, totals }. Cost is tokens times the price table, an estimate, as on the dashboard.
 */
function usageCsv(entries, opts) {
  const list = inRange(entries, opts.period, opts.tools);
  const totals = zero();
  let csv = '\ufeff';
  let rows = 0;
  if (opts.level === 'replies') {
    csv += line(CSV_REPLIES);
    for (const e of list) {
      const c = costOf(opts.table, e.model, e);
      add(totals, e, c);
      csv += line([localTime(e.ts), TOOL_NAMES[e.tool] || e.tool, e.account || '', e.project || '', e.model || '', e.input, e.output, e.cacheWrite, e.cacheRead, e.input + e.output + e.cacheWrite + e.cacheRead, c === null ? '' : usd(c)]);
      rows++;
    }
  } else {
    const m = new Map();
    for (const e of list) {
      const k = [dayKey(e.ts), e.tool, e.account || '', e.project || '', e.model || ''].join('\u0000');
      if (!m.has(k)) m.set(k, { k: k.split('\u0000'), a: zero() });
      const c = costOf(opts.table, e.model, e);
      add(m.get(k).a, e, c); add(totals, e, c);
    }
    csv += line(CSV_DAILY);
    for (const { k, a } of [...m.values()].sort((x, y) => x.k.join('|').localeCompare(y.k.join('|')))) {
      csv += line([k[0], TOOL_NAMES[k[1]] || k[1], k[2], k[3], k[4], a.replies, a.input, a.output, a.cacheWrite, a.cacheRead, a.total, usd(a.cost), a.unpriced || 0]);
      rows++;
    }
  }
  return { csv, rows, totals };
}

const num = (v) => Math.round(Number(v || 0)).toLocaleString('en-US');
const money = (v) => `$${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const md = (v) => String(v === undefined || v === null ? '' : v).replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
const pct = (part, whole) => (whole ? `${((100 * part) / whole).toFixed(1)} %` : '');
function change(now, before) {
  if (!before) return now ? 'new' : '';
  const d = (100 * (now - before)) / before;
  return `${d >= 0 ? '+' : ''}${d.toFixed(0)} %`;
}

function group(list, keyOf, table) {
  const m = new Map();
  for (const e of list) {
    const k = keyOf(e);
    if (!m.has(k)) m.set(k, { name: k, ...zero() });
    add(m.get(k), e, costOf(table, e.model, e));
  }
  return [...m.values()].sort((a, b) => b.cost - a.cost || b.total - a.total || String(a.name).localeCompare(String(b.name)));
}

/**
 * opts: { period: { label, from, to }, table, tools, now, top = 25 }. A Markdown report: totals and the change against
 * the period before, then tables by tool, project, model, account and day, and the busiest days.
 */
function usageReport(entries, opts) {
  const p = opts.period; const prev = previous(p);
  const list = inRange(entries, p, opts.tools);
  const before = inRange(entries, prev, opts.tools);
  const T = zero(); for (const e of list) add(T, e, costOf(opts.table, e.model, e));
  const B = zero(); for (const e of before) add(B, e, costOf(opts.table, e.model, e));
  const top = opts.top || 25;
  const days = Math.max(1, Math.round((Math.min(p.to, dayStart(opts.now || Date.now(), -1)) - p.from) / DAY));
  const L = [`# AI usage: ${md(p.label)}`, ''];
  L.push(`${dayKey(p.from)} to ${dayKey(p.to - 1)}. Made by Claude Code, Codex & Gemini CLI Usage Meter (Zovo Pro) from the session files on this computer. Cost is tokens times the price table in the settings, in US dollars: what the same work would cost on the API, not what a subscription bills.`, '');
  L.push('| | This period | Before | Change |', '|---|---:|---:|---:|',
    `| Estimated cost | ${money(T.cost)} | ${money(B.cost)} | ${change(T.cost, B.cost)} |`,
    `| Tokens | ${num(T.total)} | ${num(B.total)} | ${change(T.total, B.total)} |`,
    `| Replies | ${num(T.replies)} | ${num(B.replies)} | ${change(T.replies, B.replies)} |`,
    `| Cost per day | ${money(T.cost / days)} | | |`);
  L.push('', `"Before" is ${md(prev.label)} (${dayKey(prev.from)} to ${dayKey(prev.to - 1)}).`);
  if (T.unpriced) L.push('', `${num(T.unpriced)} tokens are from models without a price and are not in the cost. Add them in the aiUsageMeter.prices setting.`);
  if (!list.length) { L.push('', 'No usage in this period.', ''); return { markdown: L.join('\n'), totals: T, before: B }; }
  const tableOf = (title, rows, label, withShare = true, limit = top) => {
    L.push('', `## ${title}`, '', `| ${label} | Replies | Input | Output | Cache write | Cache read | Total tokens | Est. cost |${withShare ? ' Share of cost |' : ''}`,
      `|---|---:|---:|---:|---:|---:|---:|---:|${withShare ? '---:|' : ''}`);
    for (const r of rows.slice(0, limit)) L.push(`| ${md(r.name)} | ${num(r.replies)} | ${num(r.input)} | ${num(r.output)} | ${num(r.cacheWrite)} | ${num(r.cacheRead)} | ${num(r.total)} | ${money(r.cost)} |${withShare ? ` ${pct(r.cost, T.cost)} |` : ''}`);
    if (rows.length > limit) L.push('', `And ${rows.length - limit} more.`);
  };
  tableOf('By tool', group(list, (e) => TOOL_NAMES[e.tool] || e.tool, opts.table), 'Tool');
  tableOf('By project folder', group(list, (e) => e.project || '(unknown folder)', opts.table), 'Project');
  tableOf('By model', group(list, (e) => `${e.model || '(no model id)'} (${TOOL_NAMES[e.tool] || e.tool})`, opts.table), 'Model');
  const acc = group(list.filter((e) => e.tool === 'claude'), (e) => e.account || '(default)', opts.table);
  if (acc.length > 1) tableOf('By Claude Code account', acc, 'Config folder');
  const perDay = group(list, (e) => dayKey(e.ts), opts.table);
  L.push('', '## Busiest days', '', '| Day | Replies | Total tokens | Est. cost |', '|---|---:|---:|---:|');
  for (const r of perDay.slice(0, 5)) L.push(`| ${r.name} | ${num(r.replies)} | ${num(r.total)} | ${money(r.cost)} |`);
  tableOf('By day', perDay.slice().sort((a, b) => a.name.localeCompare(b.name)), 'Day', false, 400);
  L.push('');
  return { markdown: L.join('\n'), totals: T, before: B };
}

module.exports = { periods, previous, usageCsv, usageReport, cell, CSV_DAILY, CSV_REPLIES };
