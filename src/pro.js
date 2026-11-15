'use strict';
// Zovo Pro wiring (0.3.0, module card1 in src/license). Each Pro tool can be used 3 times for free on this
// computer. A try is used only when the tool produced its result (files written, report shown): Escape, Cancel or an
// error uses nothing. After the 3 tries, starting the tool shows one panel with the ways to pay (src/license). Nothing
// about Pro shows when a file opens, at activation or after an update. Everything that was free stays free.
const { createLicense } = require('./license');
const { withSurface } = require('./reach');

const FREE_TRIES = 1;

/**
 * opts: { vscode, context, sku, product, section, tools: { 'Tool title': 'one line for the panel' }, license?, tries? }
 * Registers the Zovo Pro palette commands (<section>.getPro, .payByCard, ...) and the vscode:// license link.
 */
function createPro({ vscode, context, sku, product, section, tools, license, tries = FREE_TRIES, register = true, onUsed }) {
  const TRIES_KEY = `${section}.proTries`;
  const lic = license || createLicense({ vscode, context, sku, name: 'Zovo', product, proTools: Object.keys(tools), commandPrefix: section });
  // createLicense registers the Zovo Pro palette commands itself (commandPrefix); registering them here again would
  // make VS Code throw "command already exists" at activation.
  if (register && !license) {
    if (vscode.window.registerUriHandler) {
      try { context.subscriptions.push(vscode.window.registerUriHandler({ handleUri: (uri) => lic.handleUri(uri) })); } catch { /* one handler per extension */ }
    }
  }
  const isPro = () => { try { return !!lic.isPro(sku); } catch { return false; } };
  const used = (feature) => { const t = context.globalState.get(TRIES_KEY, {}); return Number((t && t[feature]) || 0); };
  async function spend(feature) {
    const t = Object.assign({}, context.globalState.get(TRIES_KEY, {}));
    t[feature] = Number(t[feature] || 0) + 1;
    await context.globalState.update(TRIES_KEY, t);
    if (typeof onUsed === 'function') { try { onUsed(feature); } catch { /* the Pro row only */ } }
    return t[feature];
  }
  const note = (feature, n) => {
    const left = Math.max(0, tries - n);
    vscode.window.setStatusBarMessage(`${product}: ${feature} is a Zovo Pro tool. Free try ${n} of ${tries} used${left ? ` (${left} left)` : ', the last one'}.`, 8000);
  };
  const free = { pro: true, async done() { return 0; } };
  return {
    license: lic,
    SKU: sku,
    FREE_TRIES: tries,
    TRIES_KEY,
    has: isPro,
    triesLeft(feature) { return Math.max(0, tries - used(feature)); },
    /**
     * For a Pro tool the user started. Resolves a ticket when the tool may run, or null (nothing happens).
     * The panel shows only when no free try is left. Call ticket.done() after the result exists: that is when a
     * free try is used. A ticket that is never done (Escape, Cancel, error, nothing found to do) uses nothing.
     */
    async begin(feature) {
      await lic.ready;
      if (isPro()) return free;
      if (used(feature) < tries) {
        let spent = false;
        return { pro: false, async done() { if (spent) return 0; spent = true; const n = await spend(feature); note(feature, n); return n; } };
      }
      const ok = await lic.requirePro(feature, withSurface({ detail: tools[feature] || '', triesUsed: tries, toolId: feature }));
      return ok ? free : null;
    },
  };
}

const TOOLS = {
  'Export Usage to CSV': 'Writes your Claude Code, Codex and Gemini CLI usage for a period to a CSV file: one row per day, tool, account, project and model (or one row per reply), with tokens and estimated cost. Ready for a spreadsheet, an expense report or a client invoice.',
  'Usage Report': 'Writes a Markdown report of a month or a date range: estimated cost and tokens against the period before, and tables by tool, project folder, model, Claude Code account and day, with the busiest days.',
};

/** The usage meter's Pro: the shared wiring with this extension's tools. */
function createMeterPro({ vscode, context, license, tries, onUsed }) {
  return createPro({ vscode, context, sku: 'ai-usage-pro', product: 'AI Usage Meter', section: 'aiUsageMeter', tools: TOOLS, license, tries, onUsed });
}

/** REACH1: the tool ids of the dashboard's Pro row (src/reach-config.js) and the tool names the tries store uses. */
const TOOL_IDS = { csv: 'Export Usage to CSV', report: 'Usage Report' };

/**
 * REACH1: the tries store (aiUsageMeter.proTries) is keyed by tool name ("Export Usage to CSV"); the row reads it by
 * tool id. Returns a read-only globalState view whose tries value is keyed by id. Live counting is unchanged.
 */
function triesById(globalState, ids = TOOL_IDS, key = 'aiUsageMeter.proTries') {
  return {
    get(k, dflt) {
      const v = globalState.get(k, dflt);
      if (k !== key) return v;
      const t = v || {};
      return Object.fromEntries(Object.entries(ids).map(([id, name]) => [id, Number(t[name]) || 0]));
    },
  };
}

module.exports = { createPro: createMeterPro, createProCore: createPro, FREE_TRIES, TOOLS, TOOL_IDS, triesById };
