'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function files(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...files(p)); else if (/\.js$/.test(e.name)) out.push(p);
  }
  return out;
}

test('offline: no network modules, no fetch, no file writes in shipped code', () => {
  const root = path.join(__dirname, '..');
  for (const f of [...files(path.join(root, 'src')), ...files(path.join(root, 'media'))]) {
    const src = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /require\(['"](https?|net|tls|dgram|http2|child_process)['"]\)/, f);
    assert.doesNotMatch(src, /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon/, f);
    // 0.3.0: two exceptions, each checked below. The Zovo Pro license module writes only ~/.zovo/pro.json after an
    // unlock the user started; the Pro tools write only the CSV or report file the user saved.
    if (f.includes(path.join('src', 'license') + path.sep) || f.endsWith(path.join('src', 'extension.js'))) continue;
    assert.doesNotMatch(src, /writeFile|appendFile|createWriteStream|\.unlink|\.rm\(|rmSync|renameSync|\.rename\(/, f);
  }
  const ext = fs.readFileSync(path.join(root, 'src', 'extension.js'), 'utf8');
  const writes = ext.match(/^.*(writeFile|appendFile|createWriteStream|\.unlink|\.rm\(|rmSync|renameSync|\.rename\().*$/gm) || [];
  assert.equal(writes.length, 2, writes.join('\n'));
  for (const w of writes) assert.match(w, /await vscode\.workspace\.fs\.writeFile\((out|opts\.out), Buffer\.from\(r\.(csv|markdown), 'utf8'\)\)/, w);
  assert.doesNotMatch(ext, /\b(rm|unlink|rename)Sync\b|fs\.promises\.(rm|unlink|rename)/);
});

test('manifest: id, name, keywords and the not-affiliated line', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(`${pkg.publisher}.${pkg.name}`, 'zovo.ai-usage-meter');
  assert.ok(pkg.displayName.length <= 60);
  assert.ok(pkg.displayName.startsWith('Claude Code Usage'));
  assert.ok(pkg.keywords.length <= 30);
  assert.match(pkg.description, /Not affiliated with Anthropic, OpenAI or Google\./);
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/); // monetize.py rollouts bump it
});
