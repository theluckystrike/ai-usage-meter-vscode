'use strict';
// Zovo Pro tools (0.3.0): Export Usage to CSV and Usage Report. Pure functions on hand-made entries, then on the
// generated Claude Code / Codex session files (scripts/make-fixtures.js) read by the real UsageStore.
const { NOW, fixtures } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const PT = require('../src/core/protools');
const P = require('../src/core/prices');
const { UsageStore } = require('../src/core/store');
const { listFiles } = require('../src/core/roots');

const H = 3600000, D = 24 * H;
const { table } = P.buildTable({});
const e = (tool, ts, model, project, n = [1000, 500, 100, 10000], account = '') => ({ tool, ts, model, project, account, input: n[0], output: n[1], cacheWrite: n[2], cacheRead: n[3] });
const period = (id) => PT.periods(NOW).find((p) => p.id === id);

test('periods: this month, last month and the last 7/30/90 days in local days (TZ=UTC in tests)', () => {
  const ps = PT.periods(NOW);
  assert.deepEqual(ps.map((p) => p.id), ['thisMonth', 'lastMonth', 'last7', 'last30', 'last90']);
  assert.equal(new Date(period('thisMonth').from).toISOString(), '2026-11-01T00:00:00.000Z');
  assert.equal(new Date(period('lastMonth').from).toISOString(), '2026-10-01T00:00:00.000Z');
  assert.equal(period('lastMonth').to, period('thisMonth').from);
  assert.equal(new Date(period('last7').from).toISOString(), '2026-10-31T00:00:00.000Z');
  assert.equal(period('last7').to - period('last7').from, 7 * D);
  assert.match(period('lastMonth').label, /October 2026/);
  const prev = PT.previous(period('thisMonth'));
  assert.equal(new Date(prev.from).toISOString(), '2026-10-01T00:00:00.000Z');
  assert.equal(prev.to - prev.from, period('thisMonth').to - period('thisMonth').from, 'month so far against the same days of last month');
});

const LIST = [
  e('claude', NOW - 2 * H, 'claude-opus-5-5', '/w/app'),
  e('claude', NOW - 3 * H, 'claude-opus-5-5', '/w/app'),
  e('claude', NOW - 26 * H, 'claude-sonnet-5-5', '/w/site', undefined, '~/.claude-work'),
  e('codex', NOW - 5 * H, 'gpt-6.1-sol', '/w/app'),
  e('claude', NOW - 40 * D, 'claude-opus-5-5', '/w/old'),
  e('claude', NOW - 1 * H, 'some-new-model', '/w/app'),
];

test('CSV daily: one row per day x tool x account x project x model; totals and cost match the price table', () => {
  const r = PT.usageCsv(LIST, { period: period('last7'), table, level: 'daily' });
  const rows = r.csv.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(rows[0], PT.CSV_DAILY.join(','));
  assert.equal(r.rows, 4, 'two opus replies on one day share a row; the 40-day-old one is out of range');
  const opus = rows.find((l) => l.includes('claude-opus-5-5'));
  const cells = opus.split(',');
  assert.equal(cells[5], '2', 'replies');
  assert.equal(Number(cells[10]), 2 * 11600);
  const want = 2 * P.costOf(table, 'claude-opus-5-5', LIST[0]);
  assert.ok(Math.abs(Number(cells[11]) - want) < 1e-6, `${cells[11]} vs ${want}`);
  const unknown = rows.find((l) => l.includes('some-new-model')).split(',');
  assert.equal(Number(unknown[11]), 0, 'no price: cost 0 ...');
  assert.equal(unknown[12], '11600', '... and its tokens in unpriced_tokens');
  assert.ok(rows.some((l) => l.includes('~/.claude-work')), 'account column');
  assert.equal(r.totals.replies, 5);
});

test('CSV per reply, tool filter, formula-like text made safe', () => {
  const r = PT.usageCsv(LIST, { period: period('last7'), table, level: 'replies', tools: { claude: true, codex: false, gemini: true } });
  assert.equal(r.rows, 4);
  assert.ok(!r.csv.includes('Codex'));
  const evil = PT.usageCsv([e('claude', NOW - H, 'claude-opus-5-5', '=HYPERLINK("x")')], { period: period('last7'), table, level: 'replies' });
  assert.ok(evil.csv.includes('"\'=HYPERLINK(""x"")"'));
  assert.equal(PT.usageCsv([], { period: period('last7'), table }).rows, 0);
});

test('report: totals against the period before, by tool, project, model and account, busiest days', () => {
  const list = [...LIST, e('claude', NOW - 9 * D, 'claude-opus-5-5', '/w/app')];
  const r = PT.usageReport(list, { period: period('last7'), table, now: NOW });
  const md = r.markdown;
  assert.match(md, /^# AI usage: Last 7 days/);
  for (const h of ['## By tool', '## By project folder', '## By model', '## By Claude Code account', '## Busiest days', '## By day']) assert.ok(md.includes(h), h);
  assert.equal(r.totals.replies, 5);
  assert.equal(r.before.replies, 1, 'the reply 9 days ago is in the 7 days before');
  assert.match(md, /\| Replies \| 5 \| 1 \| \+400 % \|/);
  assert.match(md, /\| \/w\/app \| 4 \|/);
  assert.match(md, /tokens are from models without a price/);
  const none = PT.usageReport([], { period: period('lastMonth'), table, now: NOW });
  assert.match(none.markdown, /No usage in this period\./);
});

test('real session files: the report and the CSV agree with the dashboard numbers', async () => {
  const fx = fixtures();
  try {
    const store = new UsageStore({ historyDays: 90 });
    const list = await listFiles({ claude: [fx.claudeRoot, fx.workRoot], codex: [fx.codexRoot], gemini: [fx.geminiRoot] }, { claude: true, codex: true, gemini: true }, 0);
    await store.update(list, { now: NOW });
    const entries = [...store.entries()];
    assert.ok(entries.length > 10);
    const { summarize } = require('../src/core/aggregate');
    const sum = summarize(entries, { now: NOW, table, days: 30 });
    const r = PT.usageReport(entries, { period: period('last30'), table, now: NOW });
    assert.equal(r.totals.total, sum.range.total, 'same tokens as the dashboard for 30 days');
    assert.ok(Math.abs(r.totals.cost - sum.range.cost) < 1e-9);
    const c = PT.usageCsv(entries, { period: period('last30'), table, level: 'replies' });
    assert.equal(c.rows, sum.range.count);
    assert.ok(!c.csv.includes(fx.mark), 'no message text in the export, only numbers and names');
    assert.ok(!r.markdown.includes(fx.mark));
  } finally { fx.cleanup(); }
});

test('Pro: 3 free tries per tool, used only after the file or report exists; then the card1 panel', async () => {
  const { createPro, TOOLS } = require('../src/pro');
  assert.deepEqual(Object.keys(TOOLS), ['Export Usage to CSV', 'Usage Report']);
  const store = new Map(); const panels = [];
  const vscode = { window: { setStatusBarMessage() {} }, commands: { executeCommand: async () => {} } };
  const context = { subscriptions: [], globalState: { get: (k, d) => (store.has(k) ? store.get(k) : d), update: async (k, v) => { store.set(k, v); } } };
  const license = { ready: Promise.resolve(), isPro: () => false, requirePro: async (f, o) => { panels.push([f, o.triesUsed]); return false; } };
  const pro = createPro({ vscode, context, license });
  for (let i = 0; i < 4; i++) assert.ok(await pro.begin('Usage Report'));
  for (let i = 0; i < 3; i++) await (await pro.begin('Usage Report')).done();
  assert.equal(await pro.begin('Usage Report'), null);
  assert.deepEqual(panels, [['Usage Report', 3]]);
  assert.ok(await pro.begin('Export Usage to CSV'));
});

test('package.json: both tools in the palette, the Zovo Pro group with Pay by card; pro.js registers nothing twice', () => {
  const pk = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const cmds = pk.contributes.commands.map((c) => c.command);
  for (const c of ['aiUsageMeter.exportCsv', 'aiUsageMeter.usageReport', 'aiUsageMeter.getPro', 'aiUsageMeter.payByCard', 'aiUsageMeter.enterLicenseKey']) assert.ok(cmds.includes(c), c);
  assert.ok(!/registerCommands\(/.test(fs.readFileSync(path.join(__dirname, '..', 'src', 'pro.js'), 'utf8')));
});

test('regression (real VS Code host check, 0.3.0 build 1): the Pro tools get the price table, not the buildTable result', () => {
  const ext = fs.readFileSync(path.join(__dirname, '..', 'src', 'extension.js'), 'utf8');
  const calls = ext.match(/PT\.usage(Csv|Report)\([^;]*/g) || [];
  assert.equal(calls.length, 2);
  for (const c of calls) assert.match(c, /table: meter\.prices\(\)\.table/, c);
  const { table: t } = P.buildTable({});
  const r = PT.usageCsv([e('claude', NOW - H, 'claude-opus-5-5', '/w')], { period: period('last7'), table: t });
  assert.ok(r.totals.cost > 0);
  assert.equal(PT.usageCsv([e('claude', NOW - H, 'claude-opus-5-5', '/w')], { period: period('last7'), table: P.buildTable({}) }).totals.cost, 0, 'the wrong argument gives 0, which is what the host check showed');
});
