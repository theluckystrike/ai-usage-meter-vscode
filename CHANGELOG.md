# Changelog

## 0.3.4 (2026-11-28)

- Changed: the Zovo Pro checkout tag now names the editor host (for example VS Code, Cursor, Windsurf or VSCodium) and shows the current editor name in prompts.
- Changed: sharpened the in-editor Zovo Pro tool summaries for CSV export and Markdown audit reports.
- Added: Open VSX offline AI-IDE callout, `vscode.zovo.one/open-vsx/` and `vscode.zovo.one/enterprise/` links, and related offline Zovo tools in the README.
- No price change. Free features stay free. Nothing shows when VS Code starts.

## 0.3.3 (2026-11-24)

- New: a 7-day trial of all Pro tools. The Zovo Pro window opens only when you click a Pro tool after its free try. Its first button is "Try all Pro tools for 7 days, free, no card". The setting `zovo.aiusage.trial.enabled` removes the trial button when set to off.
- Changed: Pro tool links in the dashboard Pro row now show a small PRO mark, and a lock mark after the free try is used.
- Changed: the Zovo Pro links ("Get Zovo Pro" and "Zovo Pro, USD 19") open the Zovo Pro window in VS Code, with trial first, then card, then GitHub Sponsors.
- No price change. Free features stay free. Nothing shows when VS Code starts.

## 0.3.2 (2026-11-15)

- Pro tools now have 1 free try each. Each tool runs fully once. The next use opens the Pro panel after you click the tool.
- Previous uses still count. Existing keys and Pro access keep working.
- Updated the shared rating module to v2.3 for release checks. Saved rating preferences carry over, and the window warmup still prevents a prompt on open.

## 0.3.1 (2026-11-12)

- The usage dashboard now has a small Zovo Pro row under its title: Export Usage to CSV and Usage Report, each with the free tries left on this computer (3 per tool), and Get Zovo Pro. The × button hides it until you restart VS Code. It is not shown when you have Zovo Pro.
- Nothing else changed: everything free stays free, and nothing opens or pops up when VS Code starts.

## 0.3.0 (2026-11-10)

- Zovo Pro tools, 3 free tries each: Export Usage to CSV (one row per day, tool, account, project and model, or per reply) and Usage Report (Markdown, a month or a date range against the period before, by tool, project, model, account and day).
- When there is no usage in the chosen period, Usage Report says so and opens nothing, and no free try is used (Export Usage to CSV already did this).
- Everything that was free stays free. Zovo Pro commands in the Command Palette: Pay by card (USD 19), GitHub Sponsors, PayPal and Enter a key. Nothing about Pro shows in the status bar or the dashboard.

Also in 0.3.0:

- "More free viewers" now starts with the Zovo extensions most related to this one. Picking one opens its Marketplace page, where you choose to install it.
- The README has a "Support Zovo" section with GitHub Sponsors and the developer's GitHub profile, and "More tools by Zovo" lists related extensions.
- The walkthrough ends with a step that links free Zovo extensions for the files that often come with this one. A link opens the extension page; nothing installs on its own.
- The footer link "Zovo Pro, USD 19" and the Marketplace Sponsor button open the Zovo Pro tier (USD 19 once, for every Zovo extension) instead of the general GitHub Sponsors page.
- The rating question (at most 2 times, never after an error) now comes after 2 sessions at least 4 hours apart, also in a window that stays open, and "Rate it" opens Open VSX in Cursor, Windsurf and VSCodium.

## 0.2.4 (2026-11-08)

- The rating question now comes after 3 dashboard views that loaded without an error, on 2 different days, and never after an error. "Later" asks one more time after 7 days, "No thanks" ends it, and it never asks more than 2 times. `aiUsageMeter.askForRating: false` turns it off. Nothing else changed.

## 0.2.3 (2026-11-08)

- The "More free viewers" list and the README now use the current Marketplace names and include the newest Zovo extensions: ZIP, GCode, EPUB, HAR, font and audio viewers.

## 0.2.2 (2026-11-07)

- Claude Code Team plans now show their weekly limit. Claude Code saves it in a newer `limits` list and leaves the old weekly field empty, so 0.2.0 showed only the 5-hour limit for those accounts. A weekly limit for one model, such as "weekly Fable", now shows in the tooltip and on the dashboard for every plan.

## 0.2.1 (2026-11-07)

- "More free viewers" now starts with the Zovo extensions most related to this one. Picking one opens its Marketplace page, where you choose to install it.
- The README has a "Support Zovo" section with GitHub Sponsors and the developer's GitHub profile, and "More tools by Zovo" lists related extensions.

## 0.2.0 (2026-11-07)

- Your Claude Code 5-hour and weekly limit in percent, in the status bar and on the dashboard. The meter reads the reading Claude Code saves in its own config file, so it needs no login, no token and no network call. Weekly Opus and Sonnet limits show when your plan has them, and a window that has reset since the last reading says "reset".
- Gemini CLI usage: tokens and estimated cost from `~/.gemini/tmp/<project>/chats`, in the status bar, the tiles, the chart and every table.
- Several Claude Code accounts. Other config folders such as `~/.claude-work` and `~/.config/claude` are found on their own, each with its own limits, and a new table splits usage by account. Turn this off with `aiUsageMeter.findClaudeAccounts`.
- The item turns yellow when any limit, Claude Code or Codex, reaches 90%.
- New name: Claude Code Usage, Codex Usage & Gemini CLI Usage Meter.

## 0.1.3 (2026-11-07)

- The footer under the viewer has a "Rate" link next to Sponsor and More free viewers. It opens the review page of this extension on the Marketplace. Nothing pops up and nothing asks you for a rating. "Hide" still hides the whole line.

## 0.1.2 (2026-11-07)

- The "More free viewers" list and the README list now show the 15 Zovo extensions on the Marketplace under their current names, and 12 that are coming soon.
- Extensions for related files now come first, starting with Claude Code History & Codex History Viewer and Agent Skills & Claude Skills (Skill Shelf).

## 0.1.1 (2026-11-06)

- New `.github/FUNDING.yml`, so the GitHub repository shows a Sponsor button like the Marketplace listing does.
- The "More free viewers" list now has the newest Zovo extensions and the current ids of JSONL Viewer and Graphviz Preview.
- The README has a short Support section and lists all Zovo extensions, with the ones that are not on the Marketplace yet linked to GitHub.
- The repository, homepage and issues links in the listing now point to the real repository, theluckystrike/ai-usage-meter-vscode.

## 0.1.0

- First release.
- Status bar item with today's Claude Code and Codex tokens and estimated cost, the time left in the Claude Code 5-hour block and the Codex rate limits.
- Dashboard with totals per day, project folder, model and tool, split into input, output, cache write and cache read, and a chart of the last 7, 14, 30 or 90 days.
- Price table in settings, with built-in prices taken on 2026-11-06.
- Reads only new lines of each session file, watches the session folders and makes no network calls.
