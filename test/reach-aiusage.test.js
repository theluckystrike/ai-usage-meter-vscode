'use strict';
// REACH1 in AI Usage Meter (0.3.1): the Pro row on its own line under the dashboard's header (Export Usage to CSV,
// Usage Report, Get Zovo Pro, close). The tries store is keyed by tool name; the row reads it by tool id. A row click
// runs the tool tagged toolbar, so the card link after the free tries ends <install id>_toolbar. No Explorer entry:
// the tools read the usage logs, not a file. Only the generated fixtures (test/helpers.js) are read, never a real home.
const { NOW, fixtures } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const path = require('path');
const { createProCore, TOOLS, TOOL_IDS, triesById } = require('../src/pro');
const cfg = require('../src/reach-config');
const pkg = require('../package.json');

function fakeVscode(conf, st) {
  const commands = new Map(); const panels = [];
  const ev = () => { const fns = []; const f = (fn) => { fns.push(fn); return { dispose() {} }; }; f.fire = (x) => fns.forEach((fn) => fn(x)); return f; };
  const vscode = {
    StatusBarAlignment: { Left: 1, Right: 2 }, ViewColumn: { Active: -1 }, QuickPickItemKind: { Separator: -1 },
    Uri: { file: (p) => ({ fsPath: p, scheme: 'file', toString: () => 'file://' + p }), joinPath: (u, ...a) => ({ fsPath: [u.fsPath, ...a].join('/'), toString: () => 'file://' + [u.fsPath, ...a].join('/') }), parse: (s) => ({ toString: () => s }) },
    RelativePattern: class { constructor(base, pattern) { this.base = base; this.pattern = pattern; } },
    MarkdownString: class { constructor(v) { this.value = v; } }, ThemeColor: class { constructor(id) { this.id = id; } },
    env: { sessionId: 's1', machineId: 'm1', uriScheme: 'vscode', appName: 'Visual Studio Code', openExternal: async (u) => { st.external.push(String(u)); return true; }, clipboard: { readText: async () => '' } },
    extensions: { getExtension: () => null },
    window: {
      state: { focused: true },
      createStatusBarItem: (id) => ({ id, text: '', show() {}, hide() {}, dispose() {} }),
      createWebviewPanel: (type, title, col, opts) => {
        const recv = ev(), view = ev(), disp = ev();
        const p = { type, title, opts, visible: true, posted: [], reveal() {}, onDidChangeViewState: view, onDidDispose: disp,
          webview: { cspSource: 'vscode-resource:', html: '', asWebviewUri: (u) => u, postMessage(m) { p.posted.push(m); return Promise.resolve(true); }, onDidReceiveMessage: recv },
          send: (m) => recv.fire(m), dispose: () => disp.fire() };
        panels.push(p);
        return p;
      },
      showInformationMessage: async (m, ...items) => { if (items[0] && items[0].modal) { st.modals.push(m); return st.modal.shift(); } st.info.push(m); return undefined; },
      showQuickPick: async () => undefined,
      setStatusBarMessage: () => ({ dispose() {} }),
    },
    workspace: {
      isTrusted: true,
      getConfiguration: () => ({ get: (k, d) => (k in conf ? conf[k] : d) }),
      createFileSystemWatcher: () => ({ onDidCreate: ev(), onDidChange: ev(), onDidDelete: ev(), dispose() {} }),
      onDidChangeConfiguration: ev(),
    },
    commands: {
      registerCommand: (id, fn) => { commands.set(id, fn); return { dispose() {} }; },
      executeCommand: async (id, ...a) => (commands.has(id) ? commands.get(id)(...a) : undefined),
    },
  };
  return { vscode, commands, panels };
}
function activate(t, seed) {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const fx = fixtures(NOW);
  t.after(fx.cleanup);
  const st = { external: [], modals: [], modal: [], info: [] };
  const f = fakeVscode({ claudeRoots: [fx.claudeRoot], codexRoots: [fx.codexRoot], geminiRoots: [fx.geminiRoot], refreshSeconds: 3600 }, st);
  const orig = Module._load;
  Module._load = function (req, ...rest) { return req === 'vscode' ? f.vscode : orig.call(this, req, ...rest); };
  let ext;
  try { for (const k of Object.keys(require.cache)) if (k.startsWith(path.join(__dirname, '..', 'src'))) delete require.cache[k]; ext = require('../src/extension'); } finally { Module._load = orig; }
  const store = new Map(Object.entries(seed || {}));
  const context = { subscriptions: [], extensionPath: path.join(__dirname, '..'), globalState: { get: (k, d) => (store.has(k) ? store.get(k) : d), update: async (k, v) => { store.set(k, v); }, keys: () => [...store.keys()], setKeysForSync() {} } };
  ext.activate(context);
  t.after(() => ext.deactivate());
  return { f, st, store, ext };
}

test('triesById: the name-keyed tries store read by tool id; the ids match src/reach-config.js', () => {
  assert.deepEqual(Object.keys(TOOL_IDS), cfg.tools.map((x) => x.id));
  for (const name of Object.values(TOOL_IDS)) assert.ok(name in TOOLS, name);
  const gs = { get: (k, d) => (k === 'aiUsageMeter.proTries' ? { 'Export Usage to CSV': 2 } : d) };
  assert.deepEqual(triesById(gs).get('aiUsageMeter.proTries', {}), { csv: 2, report: 0 });
  assert.equal(triesById(gs).get('other', 7), 7);
});

test('a used try calls onUsed (the row refreshes its labels)', async () => {
  const seen = []; const store = new Map();
  const pro = createProCore({ vscode: { window: { setStatusBarMessage() {} } }, context: { subscriptions: [], globalState: { get: (k, d) => (store.has(k) ? store.get(k) : d), update: async (k, v) => { store.set(k, v); } } }, sku: 'x', product: 'P', section: 'aiUsageMeter', tools: TOOLS, license: { ready: Promise.resolve(), isPro: () => false }, onUsed: (f) => seen.push(f) });
  await (await pro.begin('Usage Report')).done();
  assert.deepEqual(seen, ['Usage Report']);
});

test('dashboard: the row is in the page head script with labels from the store; nothing opens at activation', async (t) => {
  const { f, st } = activate(t, { 'aiUsageMeter.proTries': { 'Export Usage to CSV': 1, 'Usage Report': 3 } });
  assert.equal(f.panels.length, 0, 'no dashboard at activation');
  assert.deepEqual(st.info, []);
  await f.vscode.commands.executeCommand('aiUsageMeter.openDashboard');
  const p = f.panels[0];
  const html = p.webview.html;
  const head = html.split('</head>')[0];
  assert.match(head, /<style nonce="([A-Za-z0-9]+)">\.zovo-reach1\{/);
  const nonce = html.match(/script-src 'nonce-([A-Za-z0-9]+)'/)[1];
  assert.ok(head.includes(`<script nonce="${nonce}">`), 'boot script carries the page nonce');
  assert.ok(head.includes(JSON.stringify('header.top')), 'slot: the dashboard header');
  assert.ok(head.indexOf('zovo-reach1') < html.indexOf('dashboard.js'), 'boot script before dashboard.js (acquireVsCodeApi once)');
  const row = JSON.parse(`"${head.match(/var html = "((?:[^"\\]|\\.)*)"/)[1]}"`);
  assert.match(row, /Export Usage to CSV[\s\S]*0 tries left/);
  assert.match(row, /Usage Report[\s\S]*0 tries left/);
  assert.ok(row.includes(`command:aiUsageMeter.exportCsv?${encodeURIComponent(JSON.stringify([{ surface: 'toolbar' }]))}`));
  assert.match(row, /command:aiUsageMeter\.getPro\?/);
  for (const c of ['aiUsageMeter.exportCsv', 'aiUsageMeter.usageReport', 'aiUsageMeter.getPro']) assert.ok(p.opts.enableCommandUris.includes(c), c);
  p.send({ type: 'zovoReach1Closed' });
  assert.deepEqual(p.posted.filter((m) => m.type === 'zovoReach1').at(-1), { type: 'zovoReach1', html: '' });
});

test('row click after the 3 tries: Pro panel -> Pay by card carries _toolbar; a palette run does not', async (t) => {
  const { f, st } = activate(t, { 'aiUsageMeter.proTries': { 'Export Usage to CSV': 3, 'Usage Report': 3 } });
  st.modal.push('Pay by card (USD 19)');
  await f.vscode.commands.executeCommand('aiUsageMeter.exportCsv', { surface: 'toolbar' });
  assert.match(st.modals.at(-1), /Export Usage to CSV is part of Zovo Pro/);
  const url = decodeURIComponent(st.external.at(-1) || '');
  assert.match(url, /license\.zovo\.one\/buy\/zovo-pro/);
  assert.match(url, /client_reference_id=[^&]*_toolbar_aiusage(_[a-z0-9-]+)?(&|$)/);
  st.modal.push('Pay by card (USD 19)');
  await f.vscode.commands.executeCommand('aiUsageMeter.usageReport');
  assert.ok(!/_toolbar_aiusage(_[a-z0-9-]+)?(&|$)/.test(decodeURIComponent(st.external.at(-1) || '')));
});

test('package.json: no Explorer entry and no wrapper commands (the tools take no file); menus as live', () => {
  assert.equal(pkg.contributes.menus, undefined);
  assert.ok(!pkg.contributes.commands.some((c) => /\.zovoPro\./.test(c.command)));
});
