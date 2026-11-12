'use strict';
const { NOW, fixtures } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');

// A small fake of the VS Code API, enough to activate the extension and drive the dashboard.
function fakeVscode(conf) {
  const commands = new Map();
  const items = [];
  const panels = [];
  const watchers = [];
  const ev = () => { const fns = []; const f = (fn) => { fns.push(fn); return { dispose() {} }; }; f.fire = (x) => fns.forEach((fn) => fn(x)); return f; };
  const vscode = {
    StatusBarAlignment: { Left: 1, Right: 2 },
    ViewColumn: { Active: -1 },
    Uri: { file: (p) => ({ fsPath: p, toString: () => 'file://' + p }), joinPath: (u, ...a) => ({ fsPath: [u.fsPath, ...a].join('/'), toString: () => 'file://' + [u.fsPath, ...a].join('/') }), parse: (s) => ({ toString: () => s }) },
    RelativePattern: class { constructor(base, pattern) { this.base = base; this.pattern = pattern; } },
    MarkdownString: class { constructor(v) { this.value = v; } },
    ThemeColor: class { constructor(id) { this.id = id; } },
    env: { sessionId: 's1', openExternal: async () => true },
    extensions: { getExtension: () => null },
    window: {
      state: { focused: true },
      createStatusBarItem: (id) => { const it = { id, text: '', shown: false, show() { this.shown = true; }, hide() { this.shown = false; }, dispose() {} }; items.push(it); return it; },
      createWebviewPanel: (type, title) => {
        const recv = ev(), view = ev(), disp = ev();
        const p = {
          type, title, visible: true, posted: [], reveal() {}, onDidChangeViewState: view, onDidDispose: disp,
          webview: { cspSource: 'vscode-resource:', html: '', asWebviewUri: (u) => u, postMessage(m) { p.posted.push(m); return Promise.resolve(true); }, onDidReceiveMessage: recv },
          send: (m) => recv.fire(m), dispose: () => disp.fire(),
        };
        panels.push(p);
        return p;
      },
      showInformationMessage: async () => undefined,
      showQuickPick: async () => undefined,
    },
    workspace: {
      isTrusted: true,
      getConfiguration: () => ({ get: (k, d) => (k in conf ? conf[k] : d) }),
      createFileSystemWatcher: (pattern) => { const w = { pattern, onDidCreate: ev(), onDidChange: ev(), onDidDelete: ev(), dispose() {} }; watchers.push(w); return w; },
      onDidChangeConfiguration: ev(),
    },
    commands: {
      registerCommand: (id, fn) => { commands.set(id, fn); return { dispose() {} }; },
      executeCommand: async (id, ...a) => { if (commands.has(id)) return commands.get(id)(...a); return { id, a }; },
    },
  };
  return { vscode, commands, items, panels, watchers };
}

function withVscode(fake, fn) {
  const orig = Module._load;
  Module._load = function (req, ...rest) { return req === 'vscode' ? fake : orig.call(this, req, ...rest); };
  try { return fn(); } finally { Module._load = orig; }
}

test('extension: activates, reads the fixture folders, fills the status bar and the dashboard', async (t) => {
  // Same fixed clock as the other tests, so "today" never depends on the hour the suite runs.
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const fx = fixtures(NOW);
  t.after(fx.cleanup);
  const f = fakeVscode({ claudeRoots: [fx.claudeRoot], codexRoots: [fx.codexRoot], geminiRoots: [fx.geminiRoot], refreshSeconds: 3600 });
  const ext = withVscode(f.vscode, () => { delete require.cache[require.resolve('../src/extension')]; return require('../src/extension'); });
  const context = { subscriptions: [], extensionPath: require('path').join(__dirname, '..'), globalState: { get() {}, async update() {} } };
  const api = ext.activate(context);
  await api.meter.scan();
  const item = f.items[0];
  assert.ok(item.shown);
  assert.match(item.text, /Claude \S+ \$\S+ 5h 34% wk 61% · Codex \S+ \$\S+ 5h \d+% wk \d+% · Gemini \S+ <?\$\S+$/);
  assert.doesNotMatch(item.text, /\$\(clock\)/, 'the saved 5-hour limit replaces the local block clock');
  assert.match(item.tooltip.value, /Codex rate limits/);
  assert.match(item.tooltip.value, /Claude Code plan limits/);
  assert.ok(!item.tooltip.value.includes(fx.mark), 'no account or session text in the tooltip');
  assert.equal(f.watchers.length, 4, 'one watcher per root plus the Claude Code config file');
  for (const id of ['aiUsageMeter.openDashboard', 'aiUsageMeter.refresh', 'aiUsageMeter.editPrices', 'aiUsageMeter.supportDeveloper', 'aiUsageMeter.moreViewers']) assert.ok(f.commands.has(id), id);
  await f.vscode.commands.executeCommand('aiUsageMeter.openDashboard');
  const p = f.panels[0];
  assert.match(p.webview.html, /Content-Security-Policy/);
  p.send({ type: 'ready' });
  const data = p.posted.find((m) => m.type === 'data');
  assert.ok(data);
  assert.equal(data.perDay.length, 30);
  assert.ok(data.today.claude.total > 0 && data.today.codex.total > 0 && data.today.gemini.total > 0);
  assert.equal(data.tools.gemini, true);
  assert.equal(data.claudeLimits.length, 1);
  assert.deepEqual(data.claudeLimits[0].windows.map((w) => [w.name, w.usedPercent]), [['5h', 34], ['wk', 61], ['wk Opus', 22]]);
  assert.ok(data.block, 'an active 5-hour block');
  assert.ok(!JSON.stringify(p.posted).includes(fx.mark), 'no session text in webview messages');
  p.send({ type: 'setRange', days: 7 });
  assert.equal(p.posted.at(-1).perDay.length, 7);
  p.send({ type: 'setRange', days: 8 });
  assert.equal(p.posted.at(-1).days, 7, 'bad range ignored');
  await f.vscode.commands.executeCommand('aiUsageMeter.openDashboard');
  assert.equal(f.panels.length, 1, 'one dashboard panel');
  p.dispose();
  ext.deactivate();
});

// ---------- support links (Sponsor, More free viewers) ----------
test('support: package.json has the sponsor field, the two commands, the setting and the real repo link', () => {
  const pkg = require('../package.json');
  const support = require('../src/support');
  assert.equal(pkg.sponsor.url, 'https://github.com/sponsors/theluckystrike/sponsorships?tier_id=679878');
  assert.equal(pkg.sponsor.url, 'https://github.com/sponsors/theluckystrike/sponsorships?tier_id=679878');
  const ids = pkg.contributes.commands.map((c) => c.command);
  assert.ok(ids.includes('aiUsageMeter.supportDeveloper') && ids.includes('aiUsageMeter.moreViewers'));
  assert.equal(pkg.contributes.configuration.properties['aiUsageMeter.showSupportLinks'].default, true);
  assert.equal(pkg.repository.url, 'https://github.com/theluckystrike/ai-usage-meter-vscode');
  assert.ok(support.otherProducts('zovo.ai-usage-meter').every((p) => p.id !== 'zovo.ai-usage-meter'));
});

test('support: the dashboard footer shows by default and aiUsageMeter.showSupportLinks=false hides it', async (t) => {
  // Same fixed clock as the other tests, so "today" never depends on the hour the suite runs.
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const fx = fixtures(NOW);
  t.after(fx.cleanup);
  for (const [extra, shown] of [[{}, true], [{ showSupportLinks: false }, false]]) {
    const f = fakeVscode({ claudeRoots: [fx.claudeRoot], codexRoots: [fx.codexRoot], geminiRoots: [fx.geminiRoot], refreshSeconds: 3600, ...extra });
    let opts = null;
    const create = f.vscode.window.createWebviewPanel;
    f.vscode.window.createWebviewPanel = (type, title, col, o) => { opts = o; return create(type, title, col, o); };
    const ext = withVscode(f.vscode, () => { delete require.cache[require.resolve('../src/extension')]; return require('../src/extension'); });
    const context = { subscriptions: [], extensionPath: require('path').join(__dirname, '..'), globalState: { get() {}, async update() {} } };
    ext.activate(context);
    await f.vscode.commands.executeCommand('aiUsageMeter.openDashboard');
    const html = f.panels[0].webview.html;
    assert.equal(/id="zovo-support"/.test(html), shown, JSON.stringify(extra));
    assert.equal(html.includes('command:aiUsageMeter.moreViewers'), shown);
    // REACH1 (0.3.1): plus the two Pro tool commands of the dashboard's Pro row (getPro is already in the list)
    assert.deepEqual(opts.enableCommandUris, ['aiUsageMeter.supportDeveloper', 'aiUsageMeter.moreViewers', 'aiUsageMeter.getPro', 'aiUsageMeter.payWithPayPal', 'workbench.action.openSettings', 'aiUsageMeter.exportCsv', 'aiUsageMeter.usageReport']);
    f.panels[0].dispose();
    ext.deactivate();
  }
});

// FIX5 (VER20 BLOCK of c1fbe9de): a Usage Report with no usage in the period says so and uses no free try,
// like Export Usage to CSV. A period with usage still opens the report and uses one try.
test('usage report: no usage in the period shows a message, opens nothing and uses no free try', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const fs = require('fs'), os = require('os'), path = require('path');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aiu-home-'));
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'aiu-empty-'));
  fs.writeFileSync(path.join(empty, 'session-x.json'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]));
  fs.writeFileSync(path.join(empty, 'broken.jsonl'), '{"type":"assistant","message":{"usage":\n');
  const oldHome = process.env.HOME; process.env.HOME = home;
  const fx = fixtures(NOW);
  t.after(() => { process.env.HOME = oldHome; fx.cleanup(); fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(empty, { recursive: true, force: true }); });
  const run = async (roots) => {
    const f = fakeVscode({ ...roots, refreshSeconds: 3600 });
    const info = [], opened = [];
    Object.assign(f.vscode.window, {
      showInformationMessage: async (m) => { info.push(m); },
      showErrorMessage: async (m) => { info.push('ERROR ' + m); },
      setStatusBarMessage: () => ({ dispose() {} }),
      showTextDocument: async (d) => { opened.push(d); },
      registerUriHandler: () => ({ dispose() {} }),
    });
    f.vscode.workspace.openTextDocument = async (o) => o;
    const store = new Map();
    const ext = withVscode(f.vscode, () => { for (const k of Object.keys(require.cache)) if (k.includes(`${path.sep}src${path.sep}`)) delete require.cache[k]; return require('../src/extension'); });
    const context = { subscriptions: [], extensionPath: path.join(__dirname, '..'), globalState: { get: (k, d) => (store.has(k) ? store.get(k) : d), update: async (k, v) => { store.set(k, v); }, keys: () => [...store.keys()] } };
    const api = ext.activate(context);
    await api.meter.scan();
    const r = await f.vscode.commands.executeCommand('aiUsageMeter.usageReport', { period: 'last30' });
    ext.deactivate();
    return { r, info, opened, tries: store.get('aiUsageMeter.proTries') || {} };
  };
  const none = await run({ claudeRoots: [empty], codexRoots: [empty], geminiRoots: [empty] });
  assert.deepEqual(none.r, { replies: 0 });
  assert.deepEqual(none.info, ['No usage in last 30 days. No free try was used.']);
  assert.equal(none.opened.length, 0);
  assert.deepEqual(none.tries, {});
  const some = await run({ claudeRoots: [fx.claudeRoot], codexRoots: [fx.codexRoot], geminiRoots: [fx.geminiRoot] });
  assert.ok(some.r.replies > 0);
  assert.equal(some.opened.length, 1);
  assert.deepEqual(some.tries, { 'Usage Report': 1 });
});
