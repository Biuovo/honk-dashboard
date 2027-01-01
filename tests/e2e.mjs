// Browser end-to-end test over the Chrome DevTools Protocol. No npm dependencies.
// Usage: node e2e.mjs <panel-url> <screenshot-dir> [chrome-path]
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const [panelUrl, shotDir, chromeArg] = process.argv.slice(2);
if (!panelUrl || !shotDir) { console.error('usage: node e2e.mjs <panel-url> <screenshot-dir> [chrome-path]'); process.exit(2); }
const chromePath = chromeArg || process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const assertions = [];
function assert(condition, message) { if (!condition) throw new Error(`ASSERTION FAILED: ${message}`); assertions.push(message); }
async function freePort() { return await new Promise((resolve, reject) => { const server = net.createServer(); server.once('error', reject); server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); }); }); }
const debugPort = await freePort();
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'honk-panel-e2e-'));
const chrome = spawn(chromePath, ['--headless=new','--disable-gpu','--hide-scrollbars','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--disable-sync','--metrics-recording-only',`--remote-debugging-port=${debugPort}`,'--remote-allow-origins=*',`--user-data-dir=${profile}`,'about:blank'], { stdio: 'ignore' });
let socket;
try {
  let target = null;
  for (let i = 0; i < 120 && !target; i += 1) {
    try { const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json(); target = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl); } catch (_) { /* starting */ }
    if (!target) await sleep(100);
  }
  if (!target) throw new Error('Chrome did not expose a DevTools page target.');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  let nextId = 0;
  const pending = new Map();
  const pageErrors = [];
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id) {
      const waiter = pending.get(message.id); if (!waiter) return;
      pending.delete(message.id); clearTimeout(waiter.timer);
      if (message.error) waiter.reject(new Error(`${waiter.method}: ${JSON.stringify(message.error)}`)); else waiter.resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') pageErrors.push(message.params.exceptionDetails?.text || 'uncaught exception');
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') pageErrors.push(message.params.args.map((a) => a.value || a.description || '').join(' '));
  });
  function send(method, params = {}) { return new Promise((resolve, reject) => { const id = ++nextId; const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15000); pending.set(id, { resolve, reject, timer, method }); socket.send(JSON.stringify({ id, method, params })); }); }
  async function evaluate(expression) { const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (result.exceptionDetails) throw new Error(`page evaluation failed: ${result.exceptionDetails.exception?.description || result.exceptionDetails.text}`); if (result.result?.subtype === 'error') throw new Error(`page error: ${result.result.description}`); return result.result?.value; }
  async function until(description, fn, timeout = 12000) { const start = Date.now(); let last; while (Date.now() - start < timeout) { try { last = await fn(); if (last) return last; } catch (error) { last = error.message; } await sleep(100); } throw new Error(`Timed out waiting for ${description}; last=${JSON.stringify(last)}`); }
  const text = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent?.trim() ?? null`);
  const visible = (selector) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return !!el && !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'; })()`);
  const clearToasts = () => evaluate(`(() => { document.querySelectorAll('#toast-root .toast-item button').forEach((b) => b.click()); })()`);
  let screenshotsTaken = 0;
  async function screenshot(name) { await fs.mkdir(shotDir, { recursive: true }); let shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false }); screenshotsTaken += 1; if (screenshotsTaken === 1) shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false }); await fs.writeFile(path.join(shotDir, name), Buffer.from(shot.data, 'base64')); if (pageErrors.length) console.error('PAGE_ERRORS_AFTER_SCREENSHOT', name, pageErrors.join('; ')); }
  async function setViewport(width, height) { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 }); }

  await send('Runtime.enable'); await send('Page.enable'); await setViewport(1440, 1000); await send('Page.navigate', { url: panelUrl });
  await until('login visible', () => visible('.login-box'));
  assert((await text('.login-copy h1')).includes('连接与去向'), 'login presents the Honk visual identity');
  await screenshot('01-login-light.png');
  await evaluate(`(() => { const u = document.querySelector('#login-username'); const p = document.querySelector('#login-password'); u.value = 'admin'; p.value = 'wrong'; u.dispatchEvent(new Event('input', { bubbles: true })); p.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.login-form').requestSubmit(); })()`);
  await until('wrong credentials error', async () => (await text('#login-error'))?.includes('不正确'));
  await evaluate(`(() => { const p = document.querySelector('#login-password'); p.value = 'correct horse battery'; p.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.login-form').requestSubmit(); })()`);
  await until('live overview rendered', () => visible('.live-traffic-panel'));
  await until('live connection rows populated', async () => (await evaluate(`document.querySelectorAll('.traffic-row').length`)) >= 3);
  await clearToasts(); await sleep(500);
  assert((await evaluate(`document.querySelectorAll('.final-kpi-grid .kpi-card').length`)) === 4, 'summary area shows four KPI cards');
  assert((await text('.final-kpi-grid')).includes('实时下载') && (await text('.final-kpi-grid')).includes('实时上传') && (await text('.final-kpi-grid')).includes('内存占用') && (await text('.final-kpi-grid')).includes('活跃连接'), 'KPI cards show realtime download, upload, memory and active connections');
  assert((await evaluate(`document.querySelectorAll('.final-kpi-grid .sparkline').length`)) === 3, 'download, upload and memory KPI cards render sparklines');
  assert((await evaluate(`getComputedStyle(document.querySelector('.rail-nav')).flexDirection`)) === 'column', 'desktop keeps the preferred left navigation');
  assert((await text('.live-traffic-panel')).includes('www.google.com') && (await text('.live-traffic-panel')).includes('dport(443)') && (await text('.live-traffic-panel')).includes('HK 01'), 'live traffic identifies target, matched rule and final exit');
  assert(!(await text('.live-traffic-panel')).includes('未记录命中规则'), 'connections without a rule expression show default-routing semantics instead of an unknown-rule placeholder');
  assert((await evaluate(`getComputedStyle(document.querySelector('.traffic-list')).overflowY`)) === 'auto', 'live traffic details scroll inside their fixed-height card');
  assert(await evaluate(`!document.querySelector('.traffic-chart')`), 'duplicate realtime traffic curve panel is removed');
  assert(await evaluate(`Array.from(document.querySelectorAll('.donut-arc')).some(c => parseFloat(c.getAttribute('stroke-dasharray')) < 14)`), 'donut slices keep true visual proportions');
  assert(await evaluate(`document.querySelectorAll('.zoom-seg').length >= 3`), 'magnified strip renders clickable segments for all exits');
  assert(await evaluate(`(() => { const segs = Array.from(document.querySelectorAll('.zoom-seg')).map(e => e.getBoundingClientRect().width); return segs.length >= 3 && segs.every(w => w >= 108) && segs[0] <= 196; })()`), 'color blocks use balanced dynamic widths instead of stretching Proxy across the row');
  assert(await visible('.composition-strip .donut') && (await text('.composition-strip')).includes('累计构成') && (await text('.composition-strip')).includes('Proxy'), 'cumulative composition donut and per-exit shares are immediately visible');
  await evaluate(`Array.from(document.querySelectorAll('.breakdown-tabs, .breakdown-head')).length`).catch(() => 0);
  await evaluate(`Array.from(document.querySelectorAll('.breakdown-head .segmented button')).find(b => b.textContent.includes('按规则')).click()`);
  assert((await text('.traffic-list')).includes('2 条活跃连接') || (await text('.traffic-list')).includes('条活跃连接'), 'traffic can be aggregated by matched rule');
  await evaluate(`Array.from(document.querySelectorAll('.breakdown-head .segmented button')).find(b => b.textContent.includes('按连接')).click()`);
  await evaluate(`document.querySelectorAll('.composition-chip')[0].click()`);
  assert(await evaluate(`document.querySelectorAll('.breakdown-head .segmented button')[0].classList.contains('active')`), 'clicking a composition exit chip opens concrete live connections');
  await until('composition chip filters live connections to Proxy', async () => (await text('.exit-context-bar'))?.includes('Proxy') && (await text('.traffic-list')).includes('www.google.com') && (await evaluate(`document.querySelectorAll('.traffic-list .traffic-row').length`)) === 1, 8000);
  await evaluate(`window.scrollTo(0, 0)`); await sleep(150); await screenshot('02d-overview-exit-linked.png');
  // Clicking "view in Connections page" navigates with a pre-filled search query.
  await evaluate(`document.querySelector('.exit-context-actions a').click()`);
  await until('jump to connections page pre-fills exit search', async () => (await evaluate(`location.hash`)).includes('#/connections?q=') && (await evaluate(`document.querySelector('#conn-search')?.value`)) === 'Proxy', 8000);
  await until('connections page filtered to Proxy rows', async () => (await evaluate(`document.querySelectorAll('.conn-table tbody tr').length`)) >= 1 && (await text('.conn-panel')).includes('www.google.com'), 8000);
  await evaluate(`document.querySelector('.rail-item[data-nav="overview"]').click()`); await until('overview restored after connection jump', () => visible('.live-traffic-panel'));
  await until('composition chips visible after nav back', async () => (await evaluate(`document.querySelectorAll('.composition-chip').length`)) >= 2, 8000);
  await evaluate(`document.querySelectorAll('.composition-chip')[1].click()`);
  await until('direct exit chip shows direct connections', async () => (await text('.exit-context-bar'))?.includes('直连') && (await text('.traffic-list')).includes('dns.google'), 8000);
  assert(await evaluate(`!document.querySelector('.donut-center.clearable')`), 'donut center is display-only without click-to-clear affordance');
  // Clicking the color strip segment selects its exit; clicking it a second time toggles the filter off.
  const segPoint = await evaluate(`(() => { const r = document.querySelectorAll('.zoom-seg')[2].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: segPoint.x, y: segPoint.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: segPoint.x, y: segPoint.y, button: 'left', clickCount: 1 });
  await until('real mouse click on color strip segment selects its exit', async () => !!(await evaluate(`document.querySelector('.exit-context-bar')`)), 8000);
  const segPoint2 = await evaluate(`(() => { const r = document.querySelectorAll('.zoom-seg')[2].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: segPoint2.x, y: segPoint2.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: segPoint2.x, y: segPoint2.y, button: 'left', clickCount: 1 });
  await until('second click on same color block cancels filter', async () => !(await evaluate(`!!document.querySelector('.exit-context-bar')`)) && (await evaluate(`document.querySelectorAll('.traffic-list .traffic-row').length`)) >= 3, 8000);
  // Ring stays passive even if clicked by a user.
  const ringPoint = await evaluate(`(() => { const svg = document.querySelector('.composition-strip .donut svg'); const ctm = svg.getScreenCTM(); const p = new DOMPoint(90, 90 - 68).matrixTransform(ctm); return { x: p.x, y: p.y }; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: ringPoint.x, y: ringPoint.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: ringPoint.x, y: ringPoint.y, button: 'left', clickCount: 1 });
  await sleep(120);
  assert(!(await evaluate(`!!document.querySelector('.exit-context-bar')`)), 'clicking the display-only ring does not change filters');
  // Drill down from an exit ledger row into its concrete connections.
  await evaluate(`Array.from(document.querySelectorAll('.breakdown-head .segmented button')).find(b => b.textContent.includes('按出口累计')).click()`);
  await until('exit ledger rendered', async () => (await text('.exit-ledger')).includes('Proxy') && (await text('.exit-ledger')).includes('直连'));
  await evaluate(`document.querySelector('.exit-row.clickable').click()`);
  await until('clicking exit row drills into its live connections', async () => !!(await evaluate(`document.querySelector('.exit-context-bar')`)) && (await evaluate(`document.querySelectorAll('.breakdown-head .segmented button')[0].classList.contains('active')`)), 8000);
  await evaluate(`document.querySelector('.exit-clear-btn').click()`);
  await until('filter cleared before ledger view screenshot', async () => !(await evaluate(`!!document.querySelector('.exit-context-bar')`)), 8000);
  assert(!(await evaluate(`!!document.querySelector('.destination-full')`)), 'standalone duplicate destination card is removed after merging into tabs');
  await evaluate(`Array.from(document.querySelectorAll('.breakdown-head .segmented button')).find(b => b.textContent.includes('按出口累计')).click()`);
  await until('exit ledger visible before assertions', async () => (await text('.exit-ledger'))?.includes('Proxy'));
  assert(!(await text('.exit-ledger')).includes('HK 01'), 'destination ledger excludes duplicate per-node accounting rows');
  await evaluate(`(() => { const input = document.querySelector('.exit-ledger-tools input, .exit-ledger input'); input.value = 'Proxy'; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  assert((await evaluate(`Array.from(document.querySelectorAll('.exit-row')).filter(el => !el.hidden).length`)) === 1, 'destination search filters exits');
  await evaluate(`(() => { const input = document.querySelector('.exit-ledger input'); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evaluate(`document.querySelector('.exit-ledger .destination-tools .btn').click()`);
  assert(await evaluate(`document.querySelector('.exit-ledger').classList.contains('show-all')`), 'destination list can expand beyond its internal scroll height');
  await evaluate(`document.querySelector('.exit-ledger .destination-tools .btn').click()`);
  assert(await evaluate(`!document.querySelector('.live-traffic-panel .traffic-chart')`), 'realtime traffic curve panel is removed to avoid duplicating KPI sparklines');
  await screenshot('02c-overview-exits-tab.png');
  await evaluate(`Array.from(document.querySelectorAll('.breakdown-head .segmented button')).find(b => b.textContent.includes('按连接')).click()`);
  await screenshot('01-overview-light.png');
  await evaluate(`window.scrollTo(0, document.documentElement.scrollHeight)`); await sleep(250); await screenshot('02-overview-bottom-light.png'); await evaluate(`window.scrollTo(0, 0)`);
  await evaluate(`document.querySelector('.status-link').click()`);
  await until('active connection summary links to connections page', async () => (await evaluate(`location.hash`)) === '#/connections' && (await evaluate(`document.querySelectorAll('.conn-table tbody tr').length`)) >= 3);
  assert(await evaluate(`parseFloat(getComputedStyle(document.querySelector('.conn-table .cell-strong')).fontSize) >= 13`), 'connections page main text is enlarged for readability');
  await evaluate(`document.querySelector('.rail-item[data-nav="overview"]').click()`); await until('overview restored', () => visible('.live-traffic-panel'));

  await evaluate(`document.querySelector('.rail-item[data-nav="proxies"]').click()`);
  await until('proxy groups rendered', async () => (await evaluate(`document.querySelectorAll('.proxy-rule-list .group-v2').length`)) === 2);
  await until('proxy latencies rendered', async () => (await text('.proxy-rule-list')).includes('129 ms'));
  assert((await evaluate(`document.querySelectorAll('.proxy-group-card.expanded').length`)) === 1, 'first proxy group opens to selectable node cards by default');
  assert((await evaluate(`document.querySelectorAll('.proxy-group-card')[0].querySelectorAll('.proxy-node').length`)) === 3, 'expanded group renders all three real node choices');
  assert((await text('.group-v2:nth-child(1) .group-current-line')).includes('HK 01') && (await text('.group-v2:nth-child(2) .group-current-line')).includes('SG 01'), 'group headers show their current exits');
  assert((await evaluate(`document.querySelectorAll('.proxy-node.selected').length`)) >= 1, 'selected node is visibly highlighted');
  const compactProxy = await evaluate(`(() => { const head = document.querySelector('.proxy-group-head').getBoundingClientRect().height; const node = document.querySelector('.proxy-node').getBoundingClientRect().height; return { head: Math.round(head), node: Math.round(node) } })()`);
  assert(compactProxy.head <= 76 && compactProxy.node <= 82, `proxy groups and nodes stay compact (${JSON.stringify(compactProxy)})`);
  await until('group icons and flags loaded', async () => (await evaluate(`document.querySelectorAll('.group-glyph img').length`)) === 1 && (await evaluate(`document.querySelectorAll('.proxy-node .node-flag img').length`)) === 3);
  await screenshot('03-proxies-light.png');
  await evaluate(`document.querySelectorAll('.group-expand')[0].click()`);
  assert((await evaluate(`document.querySelectorAll('.proxy-group-card.expanded').length`)) === 0, 'expanded group collapses on demand');
  await evaluate(`document.querySelectorAll('.group-expand')[0].click()`); await sleep(150); await screenshot('03c-proxy-expanded-light.png');
  await evaluate(`document.querySelector('.proxy-toolbar .segmented button:nth-child(2)').click()`);
  await until('all node cards rendered', async () => (await evaluate(`document.querySelectorAll('.node-v2-card').length`)) === 3);
  assert((await text('.nodes-v2-grid')).includes('VLESS') && (await text('.nodes-v2-grid')).includes('香港'), 'all-nodes view retains protocol and region identity');
  await screenshot('03b-proxy-nodes-light.png');

  await evaluate(`document.querySelector('.rail-item[data-nav="connections"]').click()`);
  await until('connections table loaded', async () => (await evaluate(`document.querySelectorAll('.conn-table tbody tr').length`)) >= 3);
  assert((await text('.conn-table')).includes('www.google.com'), 'connections page remains functional');
  await evaluate(`document.querySelector('.conn-table .expand-btn').click()`); await sleep(150); assert(await visible('.conn-detail'), 'connection detail expands'); await screenshot('04-connections-light.png');
  await evaluate(`document.querySelector('.rail-item[data-nav="rules"]').click()`); await until('rules loaded', async () => (await evaluate(`document.querySelectorAll('.rule-row-v2').length`)) >= 5); await screenshot('05-rules-light.png');
  await evaluate(`document.querySelector('.rail-item[data-nav="dns"]').click()`); await until('DNS loaded', () => visible('.dns-view')); await screenshot('06-dns-query-light.png');
  await evaluate(`document.querySelector('.rail-item[data-nav="logs"]').click()`); await until('native logs loaded', async () => (await evaluate(`document.querySelectorAll('.log-line').length`)) >= 6); await screenshot('08-logs-light.png');

  await evaluate(`document.querySelector('.rail-item[data-nav="settings"]').click()`); await until('settings loaded', () => visible('.appearance-panel'));
  assert((await evaluate(`document.querySelectorAll('.palette-choice').length`)) === 12, 'settings offers twelve coordinated palettes');
  const paletteExpect = [['cloud','#007aff'],['graphite','#52525b'],['mint','#28a745'],['sunset','#e88600'],['lavender','#5e5ce6'],['rose-pine','#286983'],['catppuccin','#1e66f5'],['nord','#5e81ac'],['arco','#165dff'],['semi','#0064fa'],['antd','#1677ff'],['kary','#3778b7']];
  for (let i = 0; i < paletteExpect.length; i += 1) {
    await evaluate(`document.querySelectorAll('.palette-choice')[${i}].click()`); await sleep(90);
    const applied = await evaluate(`({ id: document.documentElement.dataset.palette, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toLowerCase() })`);
    assert(applied.id === paletteExpect[i][0] && applied.accent === paletteExpect[i][1], `palette ${paletteExpect[i][0]} applies its own accent`);
  }
  await evaluate(`document.querySelectorAll('.palette-choice')[0].click()`); await sleep(120); await screenshot('09-settings-general-light.png');
  await evaluate(`Array.from(document.querySelectorAll('.settings-tabs button')).find(b => b.textContent.includes('订阅管理')).click()`); await until('providers loaded', async () => (await text('.providers-panel')).includes('airport')); await screenshot('09b-settings-providers-light.png');
  await evaluate(`Array.from(document.querySelectorAll('.settings-tabs button')).find(b => b.textContent.includes('配置编辑')).click()`); await until('config editor loaded', async () => (await evaluate(`document.querySelector('.config-code')?.value.length`)) > 20); await screenshot('09c-settings-config-light.png');

  await evaluate(`document.querySelector('#theme-toggle').click()`); await sleep(80); await evaluate(`document.querySelector('#theme-toggle').click()`); await until('dark theme applied', async () => (await evaluate(`document.documentElement.dataset.theme`)) === 'dark');
  await evaluate(`document.querySelector('.rail-item[data-nav="overview"]').click()`); await until('dark overview rendered', () => visible('.live-traffic-panel')); await screenshot('10-overview-dark.png');
  await evaluate(`document.querySelector('.rail-item[data-nav="proxies"]').click()`); await until('dark proxies rendered', async () => (await evaluate(`document.querySelectorAll('.group-v2').length`)) === 2); await screenshot('11-proxies-dark.png');
  await evaluate(`document.querySelector('.rail-item[data-nav="settings"]').click()`); await until('settings reopened', () => visible('.appearance-panel'));
  await evaluate(`document.querySelector('.palette-choice[data-palette="nord"]').click()`); await sleep(100);
  assert((await evaluate(`getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()`)) === '#2e3440', 'alternative Nord palette remains available');
  await evaluate(`document.querySelectorAll('.palette-choice')[0].click()`); await evaluate(`Array.from(document.querySelectorAll('.theme-card')).find(b => b.textContent.includes('浅色')).click()`);
  await setViewport(390, 844); await evaluate(`location.hash = '#/overview'`); await until('mobile overview rendered', () => visible('.live-traffic-panel')); await sleep(250);
  assert(await evaluate(`document.documentElement.scrollWidth <= innerWidth + 1`), 'mobile overview has no horizontal page overflow');
  assert(await visible('.mobile-dock'), 'mobile keeps bottom navigation'); await screenshot('13-mobile-overview.png');
  await evaluate(`window.scrollTo(0, document.documentElement.scrollHeight)`); await sleep(200); await screenshot('13b-mobile-overview-flow.png'); await evaluate(`window.scrollTo(0, 0)`);
  await evaluate(`document.querySelector('.dock-item[data-nav="proxies"]').click()`); await until('mobile proxies rendered', async () => (await evaluate(`document.querySelectorAll('.group-v2').length`)) === 2);
  assert(await evaluate(`document.documentElement.scrollWidth <= innerWidth + 1`), 'mobile proxies fit without overflow');
  const mobileProxySize = await evaluate(`(() => { const node = document.querySelector('.proxy-node'); const label = node.querySelector('.member-label'); const sub = node.querySelector('.compact-node-sub'); const btn = document.querySelector('.proxy-group-head .group-actions .btn'); return { name: parseFloat(getComputedStyle(label).fontSize), sub: parseFloat(getComputedStyle(sub).fontSize), btnH: btn.getBoundingClientRect().height, nodeH: node.getBoundingClientRect().height, overflow: Array.from(document.querySelectorAll('.proxy-node')).some(n => n.scrollWidth > n.clientWidth + 1) }; })()`);
  assert(mobileProxySize.name >= 13 && mobileProxySize.sub >= 10.5 && mobileProxySize.btnH >= 38 && mobileProxySize.nodeH >= 58 && !mobileProxySize.overflow, `mobile proxy cards and touch targets are comfortably sized: ${JSON.stringify(mobileProxySize)}`);
  const stressResult = await evaluate(`(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const long = 'HYSTERIA2-HONGKONG-PREMIUM-IEPL-DEDICATED-SUPER-LONG-NODE-NAME-999999';
    const saved = [];
    const record = (el, text) => { saved.push([el, el.textContent]); el.textContent = text; };
    document.querySelectorAll('.proxy-group-head h2').forEach(el => record(el, long));
    document.querySelectorAll('.proxy-group-head .current-exit-chip b').forEach(el => record(el, long));
    document.querySelectorAll('.compact-node-top .member-label').forEach(el => record(el, long));
    document.querySelectorAll('.compact-node-sub > span').forEach(el => record(el, long));
    document.querySelectorAll('.node-dots').forEach(box => { for (let i = 0; i < 40; i++) { const dot = document.createElement('i'); dot.className = 'stress-dot'; box.insertBefore(dot, box.querySelector('span')); } });
    await sleep(120);
    const pageOverflow = document.documentElement.scrollWidth - innerWidth;
    const cardOverflow = Array.from(document.querySelectorAll('.proxy-group-card')).some(c => c.scrollWidth > c.clientWidth + 1);
    document.querySelectorAll('.stress-dot').forEach(d => d.remove());
    saved.forEach(([el, txt]) => { el.textContent = txt; });
    await sleep(80);
    const restoredOverflow = document.documentElement.scrollWidth - innerWidth;
    return { pageOverflow, cardOverflow, restoredOverflow };
  })()`);
  assert(stressResult.pageOverflow <= 1 && !stressResult.cardOverflow && stressResult.restoredOverflow <= 1, `mobile proxies resist extreme long-name overflow (no Safari viewport shrink): ${JSON.stringify(stressResult)}`);
  await evaluate(`Array.from(document.querySelectorAll('.proxy-toolbar .segmented button')).find(b => b.textContent.trim() === '全部节点').click()`);
  await until('mobile all-nodes tab rendered', async () => (await evaluate(`document.querySelectorAll('.node-v2-card').length`)) > 0);
  assert(await evaluate(`document.documentElement.scrollWidth <= innerWidth + 1`), 'mobile all-nodes tab has no horizontal overflow');
  await evaluate(`Array.from(document.querySelectorAll('.proxy-toolbar .segmented button')).find(b => b.textContent.trim() === '策略组').click()`);
  await until('mobile groups tab restored', async () => (await evaluate(`document.querySelectorAll('.group-v2').length`)) === 2);
  await screenshot('14-mobile-proxies.png');
  await evaluate(`document.querySelector('.dock-item[data-nav="settings"]').click()`); await until('mobile settings rendered', () => visible('.appearance-panel')); await screenshot('15-mobile-settings.png');
  assert(pageErrors.length === 0, `no uncaught page errors (${pageErrors.join('; ')})`);
  console.log(JSON.stringify({ ok: true, assertions: assertions.length, screenshots: (await fs.readdir(shotDir)).filter((f) => f.endsWith('.png')), pageErrors }));
} finally {
  try { if (socket && socket.readyState === WebSocket.OPEN) socket.close(); } catch (_) { /* ignore */ }
  try { chrome.kill(); } catch (_) { /* ignore */ }
  await sleep(250); try { await fs.rm(profile, { recursive: true, force: true }); } catch (_) { /* ignore */ }
}
