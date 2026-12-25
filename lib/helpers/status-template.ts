// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { colors } from '../../packages/shared/src/tokens/colors';
import { colorsDaylight } from '../../packages/shared/src/tokens/colorsDaylight';
import { brandCss, brandLinkHtml } from '../brand-html.js';
import { designCss } from '../design-css.js';
import { pageHead } from './public-page.js';

const statusVars = (c: typeof colors | typeof colorsDaylight) => `--ds-ok: ${c.status.verified}; --ds-warn: ${c.status.warning};`;

// design-css has no status variables, so the page maps ok and warning to the status tokens itself, in the same four scheme blocks.
const statusVarsCss = `:root { ${statusVars(colors)} }
@media (prefers-color-scheme: light) { :root { ${statusVars(colorsDaylight)} } }
:root[data-theme="stage"] { ${statusVars(colors)} }
:root[data-theme="daylight"] { ${statusVars(colorsDaylight)} }`;

// The column minimum is in rem, so large text gets fewer columns instead of cut rows.
const pageCss = `body { padding: 0 16px 48px; }
header, main { max-width: 44rem; margin: 0 auto; }
header { display: flex; align-items: center; height: 60px; }
header .ds-lockup { min-height: 44px; }
header .ds-lockup svg.ds-brand-name { width: 95px; margin-inline: 0; }
h1 { font-size: 2rem; line-height: 1.12; letter-spacing: 0; margin: 12px 0 0; }
.updated { margin: 0; font-size: .875rem; color: var(--ds-text-secondary); }
.groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); gap: 0 48px; }
h2 { margin: 24px 0 4px; font-size: .875rem; line-height: 1.3; color: var(--ds-text-secondary); }
dl, dd { margin: 0; }
dl div { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 16px; min-height: 44px; border-bottom: 1px solid var(--ds-border); }
dt { color: var(--ds-text-secondary); }
dd { margin-left: auto; font-weight: 600; font-variant-numeric: tabular-nums; }
.state { display: flex; align-items: center; gap: 6px; font-size: .875rem; }
.state svg { flex: none; }
.ok { color: var(--ds-ok); }
.warn { color: var(--ds-warn); }
@media (min-width: 700px) { body { padding-inline: 24px; } }
@media (min-width: 1024px) { header { height: 72px; } header .ds-lockup svg.ds-brand-name { width: 106px; } }`;

const DOT = '<svg aria-hidden="true" width=".57em" height=".57em" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="currentColor"/></svg>';
const ALERT = '<svg aria-hidden="true" width="1.15em" height="1.15em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>';

const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;
const errorCount = (count = 0) => (count > 0 ? `<span class="state warn">${ALERT}${count}</span>` : count);

type Fact = [label: string, valueHtml: string | number];
const group = (title: string, facts: Fact[]) => `
      <section>
        <h2>${title}</h2>
        <dl>${facts.map(([label, value]) => `
          <div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}
        </dl>
      </section>`;

/**
 * Renders the admin status HTML dashboard page.
 * Extracted from routes/admin-status.js to keep route handlers lean.
 */
export function renderStatusPage(data: any) {
  const {
    nonceAttr, uptimeStr, workerId, mem, connections,
    onlineUsers, totalUsers, totalFestivals, totalProfiles, metrics,
  } = data;
  const now = new Date();
  // The server's own zone, named: the page knows no viewer zone without a script.
  const time = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

  return `<!DOCTYPE html>
<html lang="en">
${pageHead({ title: 'Server status', nonceAttr, css: `\n${[designCss, brandCss, statusVarsCss, pageCss].join('\n')}` })}
<body>
  <header>${brandLinkHtml('name')}</header>
  <main>
    <h1>Server status</h1>
    <p class="updated">Updated <time datetime="${now.toISOString()}">${time}</time></p>
    <div class="groups">${group('Server', [
    ['Uptime', uptimeStr],
    ['Worker', workerId],
    ['Status', `<span class="state ok">${DOT}Healthy</span>`],
  ])}${group('Memory', [
    ['In use', megabytes(mem.rss)],
    ['Heap used', megabytes(mem.heapUsed)],
    ['Heap total', megabytes(mem.heapTotal)],
  ])}${group('Connections', [
    ['Live now', connections],
    ['People online', onlineUsers],
  ])}${group('Data', [
    ['Accounts', totalUsers],
    ['Festivals', totalFestivals],
    ['Profiles', totalProfiles],
  ])}${metrics ? group('Requests', [
    ['Total', metrics.totalRequests],
    ['Errors', errorCount(metrics.totalErrors)],
    ['Average time', `${metrics.requestCount > 0 ? Math.round(metrics.totalDuration / metrics.requestCount) : 0} ms`],
  ]) + group('Live updates (Socket.IO)', [
    ['Connections', metrics.socketConnections || 0],
    ['Most at once', metrics.peakConnections || 0],
    ['Errors', errorCount(metrics.socketErrors)],
  ]) : ''}
    </div>
  </main>
</body>
</html>`;
}
