'use strict';
// Claude Code, Codex & Gemini CLI usage meter. Reads local session files read-only, keeps a byte offset per file and reads
// only new lines. No network calls, no API keys, no telemetry.
const vscode = require('vscode');
const path = require('path');
const os = require('os');
const { UsageStore, DAY_MS } = require('./core/store');
const { resolveRoots, listFiles, geminiProjectNames } = require('./core/roots');
const { ClaudeLimitsReader } = require('./core/claudeLimits');
const { summarize } = require('./core/aggregate');
const { buildTable } = require('./core/prices');
const { statusView } = require('./core/statusbar');
const { fromWebview, dataMessage } = require('./core/protocol');
const { buildHtml } = require('./html');
const { createRatingPrompt } = require('./rate');
const { registerSupport, commandUris, showLinks } = require('./support');
const { createPro, triesById } = require('./pro');
const { createReach } = require('./reach');
const reachConfig = require('./reach-config');
const PT = require('./core/protools');

const SECTION = 'aiUsageMeter';
const EXT_ID = 'zovo.ai-usage-meter';

function cfg() { return vscode.workspace.getConfiguration(SECTION); }

function settings() {
  const c = cfg();
  const num = (k, d, min, max) => { const v = Number(c.get(k, d)); return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d; };
  return {
    claudeRoots: c.get('claudeRoots', []),
    codexRoots: c.get('codexRoots', []),
    geminiRoots: c.get('geminiRoots', []),
    findClaudeAccounts: c.get('findClaudeAccounts', true) !== false,
    tools: { claude: c.get('showClaudeCode', true) !== false, codex: c.get('showCodex', true) !== false, gemini: c.get('showGemini', true) !== false },
    refreshSeconds: num('refreshSeconds', 60, 10, 3600),
    historyDays: num('historyDays', 90, 7, 3650),
    prices: c.get('prices', {}),
    statusBar: c.get('statusBar', true) !== false,
    statusBarCost: c.get('statusBarCost', true) !== false,
  };
}

class Meter {
  constructor(context) {
    this.context = context;
    this.s = settings();
    this.store = new UsageStore({ historyDays: this.s.historyDays });
    this.limitsReader = new ClaudeLimitsReader();
    this.claudeLimits = [];
    this.scanning = null;
    this.again = false;
    this.firstDone = false;
    this.panel = null;
    this.panelDays = 30;
    this.allRows = false;
    this.item = vscode.window.createStatusBarItem('aiUsageMeter.status', vscode.StatusBarAlignment.Right, 100);
    this.item.name = 'Claude Code, Codex & Gemini CLI Usage';
    this.item.command = 'aiUsageMeter.openDashboard';
    this.item.text = '$(pulse) Reading AI usage…';
    this.timer = null;
    this.watchers = [];
    this.debounce = null;
    this.rating = createRatingPrompt({
      vscode, context, extensionId: EXT_ID, section: SECTION,
      name: 'Claude Code Usage Meter',
    });
    context.subscriptions.push(this.item, { dispose: () => this.dispose() });
  }

  prices() { return buildTable(this.s.prices); }

  presentTools() {
    const present = { claude: this.claudeLimits.length > 0, codex: false, gemini: false };
    for (const st of this.store.files.values()) present[st.tool] = true;
    return { claude: this.s.tools.claude && present.claude, codex: this.s.tools.codex && present.codex, gemini: this.s.tools.gemini && present.gemini };
  }

  /** Tools for the dashboard: Claude Code and Codex as set, Gemini CLI only when it has files. */
  dashTools() {
    return { ...this.s.tools, gemini: this.presentTools().gemini };
  }

  /** Reads new lines from every file. Overlapping calls are merged into one more pass. */
  async scan() {
    if (this.scanning) { this.again = true; return this.scanning; }
    this.scanning = (async () => {
      do {
        this.again = false;
        const now = Date.now();
        const roots = resolveRoots(this.s);
        const listing = await listFiles(roots, this.s.tools, now - this.s.historyDays * DAY_MS);
        this.claudeLimits = this.s.tools.claude ? await this.limitsReader.read(roots.claudeConfigs) : [];
        const geminiNames = this.s.tools.gemini ? await geminiProjectNames(roots.gemini) : {};
        await this.store.update(listing, {
          now,
          geminiNames,
          onProgress: (i, n) => { if (!this.firstDone) this.item.text = `$(sync~spin) Reading AI usage ${i}/${n}`; },
        });
        this.firstDone = true;
        this.render();
      } while (this.again);
    })().catch((e) => { this.rating.failure(); throw e; }).finally(() => { this.scanning = null; });
    return this.scanning;
  }

  render() {
    const { table } = this.prices();
    const now = Date.now();
    if (!this.firstDone) { if (this.s.statusBar) this.item.show(); this.postData(); return; }
    if (this.s.statusBar && (this.s.tools.claude || this.s.tools.codex || this.s.tools.gemini)) {
      const tools = this.presentTools();
      if (!tools.claude && !tools.codex && !tools.gemini) {
        this.item.text = '$(pulse) No AI usage yet';
        this.item.tooltip = 'No Claude Code, Codex or Gemini CLI session files found in the folders from settings. Click to open the dashboard.';
      } else {
        const sum = summarize(this.store.entries(), { now, table, days: 1, tools, limits: this.store.limits, claudeLimits: this.claudeLimits });
        const v = statusView(sum, { tools, showCost: this.s.statusBarCost });
        this.item.text = v.text;
        const md = new vscode.MarkdownString(v.tooltip);
        md.supportThemeIcons = true;
        this.item.tooltip = md;
        this.item.backgroundColor = v.warn ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
      }
      this.item.show();
    } else this.item.hide();
    this.postData();
  }

  postData() {
    if (!this.panel || !this.panel.visible) return;
    const { table, ignored } = this.prices();
    const tools = this.dashTools();
    const sum = summarize(this.store.entries(), { now: Date.now(), table, days: this.panelDays, tools, limits: this.store.limits, claudeLimits: this.claudeLimits });
    const msg = dataMessage(sum, { tools, ignoredPrices: ignored, files: this.store.fileCount, scanning: !!this.scanning && !this.firstDone, allRows: this.allRows });
    this.panel.webview.postMessage(msg);
  }

  openDashboard() {
    if (this.panel) { this.panel.reveal(); return; }
    const media = vscode.Uri.file(path.join(this.context.extensionPath, 'media'));
    const panel = vscode.window.createWebviewPanel('aiUsageMeter.dashboard', 'AI Usage', vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: false,
      localResourceRoots: [media],
      enableCommandUris: [...new Set([...commandUris(SECTION), ...(reach ? reach.commandIds() : [])])],
    });
    if (reach) reach.attach(panel.webview, panel);
    panel.iconPath = vscode.Uri.file(path.join(this.context.extensionPath, 'media', 'pulse.svg'));
    this.panel = panel;
    this.allRows = false;
    let counted = false;
    const w = panel.webview;
    w.html = buildHtml({
      cspSource: w.cspSource,
      scriptUri: w.asWebviewUri(vscode.Uri.joinPath(media, 'dashboard.js')).toString(),
      styleUri: w.asWebviewUri(vscode.Uri.joinPath(media, 'dashboard.css')).toString(),
      showSupportLinks: showLinks(vscode, SECTION),
      head: reach ? (n) => reach.headHtml(n) : undefined,
    });
    w.onDidReceiveMessage((raw) => {
      if (reach && reach.onMessage(raw)) return;
      const m = fromWebview(raw);
      if (!m) return;
      if (m.type === 'ready') this.postData();
      else if (m.type === 'refresh') this.scan();
      else if (m.type === 'setRange') { this.panelDays = m.days; this.postData(); }
      else if (m.type === 'moreRows') { this.allRows = true; this.postData(); }
      else if (m.type === 'openSettings') vscode.commands.executeCommand('workbench.action.openSettings', m.key ? `${SECTION}.${m.key}` : SECTION);
      else if (m.type === 'rendered' && !counted) { counted = true; this.rating.success(); }
    }, null, this.context.subscriptions);
    panel.onDidChangeViewState(() => { if (panel.visible) this.postData(); }, null, this.context.subscriptions);
    panel.onDidDispose(() => { if (this.panel === panel) this.panel = null; }, null, this.context.subscriptions);
  }

  schedule() {
    clearInterval(this.timer);
    // The timer also moves the 5-hour countdown and the Codex reset times forward.
    this.timer = setInterval(() => this.scan(), this.s.refreshSeconds * 1000);
  }

  rewatch() {
    this.watchers.splice(0).forEach((w) => w.dispose());
    const roots = resolveRoots(this.s);
    const dirs = [...(this.s.tools.claude ? roots.claude : []), ...(this.s.tools.codex ? roots.codex : [])].map((d) => [d, '**/*.jsonl']);
    if (this.s.tools.gemini) for (const d of roots.gemini) dirs.push([d, '*/chats/session-*.{json,jsonl}']);
    // The config file where Claude Code saves its plan limits.
    if (this.s.tools.claude) for (const c of roots.claudeConfigs) {
      dirs.push([c.dir, '.claude.json']);
      if (path.resolve(c.dir) === path.resolve(os.homedir(), '.claude')) dirs.push([path.dirname(c.dir), '.claude.json']);
    }
    const later = () => { clearTimeout(this.debounce); this.debounce = setTimeout(() => this.scan(), 1500); };
    for (const [r, glob] of dirs) {
      try {
        const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(r), glob), false, false, false);
        w.onDidCreate(later); w.onDidChange(later); w.onDidDelete(later);
        this.watchers.push(w);
      } catch { /* folder missing: the timer still picks it up later */ }
    }
  }

  reconfigure() {
    const old = this.s;
    this.s = settings();
    const key = (x) => JSON.stringify([x.claudeRoots, x.codexRoots, x.geminiRoots, x.findClaudeAccounts, x.tools, x.historyDays]);
    const rootsChanged = key(old) !== key(this.s);
    if (rootsChanged) {
      this.store = new UsageStore({ historyDays: this.s.historyDays });
      this.firstDone = false;
      this.rewatch();
    }
    this.schedule();
    this.render();
    if (rootsChanged) this.scan();
  }

  dispose() {
    clearInterval(this.timer);
    clearTimeout(this.debounce);
    this.watchers.splice(0).forEach((w) => w.dispose());
  }
}

let meter = null;

// ---------- Zovo Pro tools (0.3.0): Export Usage to CSV, Usage Report ----------
let pro = null;
let reach = null; // REACH1: the Pro row in the dashboard's header (src/reach.js)

async function pickPeriod(title, id) {
  const list = PT.periods(Date.now());
  if (id) return list.find((p) => p.id === id);
  const pick = await vscode.window.showQuickPick(list.map((p) => ({ label: p.label, p })), { title, placeHolder: `Which period? The meter keeps ${meter.s.historyDays} days of history (aiUsageMeter.historyDays).` });
  return pick && pick.p;
}

async function ready() { if (meter.scanning) await meter.scanning; else if (!meter.firstDone) await meter.scan(); }

/** opts (tests, scripts): { period: 'thisMonth'|'lastMonth'|'last7'|'last30'|'last90', level: 'daily'|'replies', out: Uri, quiet } */
async function exportCsv(opts = {}) {
  const feature = 'Export Usage to CSV';
  const ticket = await pro.begin(feature);
  if (!ticket) return undefined;
  const period = await pickPeriod(feature, opts.period);
  if (!period) return undefined;
  let level = opts.level;
  if (!level) {
    const l = await vscode.window.showQuickPick([
      { label: 'One row per day, tool, account, project and model', level: 'daily' },
      { label: 'One row per reply (every message with usage)', level: 'replies' },
    ], { title: feature });
    if (!l) return undefined;
    level = l.level;
  }
  await ready();
  const r = PT.usageCsv(meter.store.entries(), { period, table: meter.prices().table, level, tools: meter.s.tools });
  if (!r.rows) { vscode.window.showInformationMessage(`No usage in ${period.label.toLowerCase()}. Nothing was written.`); return { rows: 0 }; }
  let out = opts.out;
  if (!out) {
    const base = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0] ? vscode.workspace.workspaceFolders[0].uri : vscode.Uri.file(os.homedir());
    out = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.joinPath(base, `ai-usage-${period.id}-${new Date().toISOString().slice(0, 10)}.csv`), filters: { CSV: ['csv'] }, saveLabel: 'Export' });
    if (!out) return undefined;
  }
  await vscode.workspace.fs.writeFile(out, Buffer.from(r.csv, 'utf8'));
  await ticket.done();
  const msg = `Wrote ${r.rows.toLocaleString('en-US')} rows (${period.label}) to ${path.basename(out.fsPath || out.path)}.`;
  if (opts.quiet) vscode.window.setStatusBarMessage('AI Usage Meter: ' + msg, 8000);
  else vscode.window.showInformationMessage(msg, 'Open').then((p) => p && vscode.window.showTextDocument(out));
  return { rows: r.rows, cost: r.totals.cost, tokens: r.totals.total, out: out.toString() };
}

/** opts: { period, out: Uri } */
async function usageReport(opts = {}) {
  const feature = 'Usage Report';
  const ticket = await pro.begin(feature);
  if (!ticket) return undefined;
  const period = await pickPeriod(feature, opts.period);
  if (!period) return undefined;
  await ready();
  const r = PT.usageReport(meter.store.entries(), { period, table: meter.prices().table, tools: meter.s.tools, now: Date.now() });
  // Nothing to report is not a result: say so and keep the free try (as Export Usage to CSV does).
  if (!r.totals.replies) { vscode.window.showInformationMessage(`No usage in ${period.label.toLowerCase()}. No free try was used.`); return { replies: 0 }; }
  let doc;
  if (opts.out) { await vscode.workspace.fs.writeFile(opts.out, Buffer.from(r.markdown, 'utf8')); doc = await vscode.workspace.openTextDocument(opts.out); }
  else doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: r.markdown });
  await vscode.window.showTextDocument(doc, { preview: false });
  await ticket.done();
  return { cost: r.totals.cost, tokens: r.totals.total, replies: r.totals.replies, before: r.before.cost, lines: r.markdown.split('\n').length };
}

function proFailed(e) { vscode.window.showErrorMessage(`AI Usage Meter: ${e && e.message || e}`); return undefined; }

function activate(context) {
  registerSupport({ vscode, context, prefix: SECTION, selfId: EXT_ID });
  meter = new Meter(context);
  pro = createPro({ vscode, context, onUsed: () => { if (reach) reach.refresh(); } });
  // REACH1: the Pro row (Export Usage to CSV, Usage Report: "3 free tries" / "N tries left", Get Zovo Pro, close) sits on
  // its own line under the dashboard's header, only in the dashboard the user opened. The tools read the usage logs,
  // not a file, so there is no Explorer entry. A row click tags a card link <install id>_toolbar. The tries store is
  // keyed by tool name, so the row reads it through triesById.
  reach = createReach({ vscode, ...reachConfig, context: { subscriptions: context.subscriptions, globalState: triesById(context.globalState) }, licensed: () => pro.has() });
  if (pro.license && pro.license.onDidChange) pro.license.onDidChange(() => reach.refresh());
  context.subscriptions.push(
    vscode.commands.registerCommand('aiUsageMeter.openDashboard', () => meter.openDashboard()),
    vscode.commands.registerCommand('aiUsageMeter.refresh', () => meter.scan()),
    vscode.commands.registerCommand('aiUsageMeter.exportCsv', reach.wrap((o) => exportCsv(o && !o.scheme ? o : {}).catch(proFailed))),
    vscode.commands.registerCommand('aiUsageMeter.usageReport', reach.wrap((o) => usageReport(o && !o.scheme ? o : {}).catch(proFailed))),
    vscode.commands.registerCommand('aiUsageMeter.openSettings', () => vscode.commands.executeCommand('workbench.action.openSettings', SECTION)),
    vscode.commands.registerCommand('aiUsageMeter.editPrices', () => vscode.commands.executeCommand('workbench.action.openSettings', `${SECTION}.prices`)),
    vscode.commands.registerCommand('aiUsageMeter.openWalkthrough', () => vscode.commands.executeCommand('workbench.action.openWalkthrough', `${EXT_ID}#aiUsageMeter.start`, false)),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration(SECTION)) meter.reconfigure(); }),
  );
  meter.rewatch();
  meter.schedule();
  meter.render();
  meter.scan();
  return { meter };
}

function deactivate() { if (meter) meter.dispose(); }

module.exports = { activate, deactivate, Meter, settings };
