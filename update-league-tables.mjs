// Updates the three league tables in index.html from the Yorkshire RFU (Pitchero) pages.
// Runs on GitHub once a day (see update-league-tables.yml). No packages needed (Node 18+).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SITE_FILE = process.env.SITE_FILE || 'index.html';
const SOURCES = [
  { i: 0, name: '1st XV', url: 'https://yorkshirerfu.pitchero.com/competitions-337/northern-division-counties-1-yorkshire-22272089/' },
  { i: 1, name: '2nd XV', url: 'https://yorkshirerfu.pitchero.com/competitions-337/yorkshire-league--merit-tables-west-yorkshire-merit-table-22384922/' },
  { i: 2, name: 'Colts', url: 'https://yorkshirerfu.pitchero.com/competitions-337/yorkshire-colts-league-26---27-under-17s-div-b-22388223/' },
];

const decode = (s) => s
  .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
  .replace(/&#39;|&apos;/gi, "'")
  .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/gi, '&');
const text = (html) => decode(html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (x) => { const n = parseFloat(String(x).replace('\u2212', '-').replace(/[^0-9.+-]/g, '')); return Number.isNaN(n) ? 0 : n; };

// Finds the league table in a page and returns [{pos, team, p, w, d, l, pd, pts}]
export function parseTable(html, name = 'table') {
  const tables = html.match(/<table(?:\s[^>]*)?>[\s\S]*?<\/table>/gi) || [];
  for (const t of tables) {
    const rows = (t.match(/<tr(?:\s[^>]*)?>[\s\S]*?<\/tr>/gi) || [])
      .map((r) => (r.match(/<t[hd](?:\s[^>]*)?>[\s\S]*?<\/t[hd]>/gi) || []).map(text));
    const hi = rows.findIndex((r) => {
      const c = r.map((x) => x.toLowerCase());
      return (c.includes('team') || c.includes('club')) && (c.includes('pts') || c.includes('points'));
    });
    if (hi < 0) continue;
    const h = rows[hi].map((x) => x.toLowerCase());
    const ix = (...n) => h.findIndex((x) => n.includes(x));
    const c = { pos: ix('#', 'pos', 'position'), team: ix('team', 'club'), p: ix('pl', 'p', 'played'), w: ix('w', 'won'),
      d: ix('d', 'drawn'), l: ix('l', 'lost'), pd: ix('diff', 'pd', '+/-'), f: ix('f', 'pf', 'for'), a: ix('a', 'pa', 'against'), pts: ix('pts', 'points') };
    const miss = ['team', 'p', 'w', 'd', 'l', 'pts'].filter((k) => c[k] < 0);
    if (miss.length) throw new Error(`${name}: missing column(s) ${miss.join(', ')} (headers: ${h.join(', ')})`);
    const out = [];
    for (const x of rows.slice(hi + 1)) {
      if (x.length < h.length - 2 || !x[c.team] || Number.isNaN(parseFloat(x[c.pts]))) continue;
      const pos = parseInt(x[c.pos], 10);
      const f = c.f >= 0 ? num(x[c.f]) : 0, a = c.a >= 0 ? num(x[c.a]) : 0;
      out.push({ pos: Number.isNaN(pos) ? out.length + 1 : pos, team: x[c.team], p: num(x[c.p]), w: num(x[c.w]), d: num(x[c.d]),
        l: num(x[c.l]), pd: c.pd >= 0 ? num(x[c.pd]) : f - a, pts: num(x[c.pts]) });
    }
    if (out.length < 2) throw new Error(`${name}: found the table but fewer than 2 rows`);
    return out;
  }
  throw new Error(`${name}: no league table found on the page`);
}

export function rowHtml(r) {
  const me = /old otliensians/i.test(r.team), T = esc(r.team), pd = r.pd > 0 ? '+' + r.pd : String(r.pd);
  const c = '<td class="py-3 px-4 text-center">';
  const st = `${c}${r.p}</td>${c}${r.w}</td>${c}${r.d}</td>${c}${r.l}</td>`;
  if (me) return `<tr class="bg-ensian-blue text-white font-semibold"><td class="py-3 px-4 font-bold text-ensian-gold">${r.pos}</td><td class="py-3 px-4"><span>${T}</span></td>${st}<td class="py-3 px-4 text-center font-bold ${r.pd < 0 ? 'text-rose-300' : 'text-emerald-300'}">${pd}</td><td class="py-3 px-4 text-center font-display font-bold text-base text-ensian-gold">${r.pts}</td></tr>`;
  const pc = r.pd > 0 ? 'font-semibold text-emerald-700' : r.pd < 0 ? 'text-rose-600' : '';
  return `<tr><td class="py-3 px-4 font-semibold">${r.pos}</td><td class="py-3 px-4 font-semibold">${T}</td>${st}<td class="py-3 px-4 text-center ${pc}">${pd}</td><td class="py-3 px-4 text-center font-display font-bold">${r.pts}</td></tr>`;
}

const squash = (s) => s.replace(/\s+/g, ' ').replace(/> </g, '><').trim();

// Swaps the <tbody> inside <... data-league-panel="idx"> for new rows. Returns [newHtml, changed]
export function replaceTbody(html, idx, rows) {
  const k = html.indexOf(`data-league-panel="${idx}"`);
  if (k < 0) throw new Error(`league table panel ${idx} not found in the website file`);
  const a = html.indexOf('<tbody', k);
  if (a < 0) throw new Error(`table body for panel ${idx} not found`);
  const aEnd = html.indexOf('>', a) + 1, b = html.indexOf('</tbody>', aEnd);
  if (b < 0) throw new Error(`end of table body for panel ${idx} not found`);
  const fresh = rows.map(rowHtml).join('');
  if (squash(html.slice(aEnd, b)) === squash(fresh)) return [html, false];
  return [html.slice(0, aEnd) + fresh + html.slice(b), true];
}

async function fetchHtml(src) {
  if (process.env.MOCK_DIR) return readFileSync(`${process.env.MOCK_DIR}/${src.i}.html`, 'utf8');
  const r = await fetch(src.url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OORUFC-league-table-bot)', Accept: 'text/html' },
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

async function main() {
  let site = readFileSync(SITE_FILE, 'utf8');
  let changedAny = false, ok = 0;
  for (const src of SOURCES) {
    try {
      const rows = parseTable(await fetchHtml(src), src.name);
      const [next, changed] = replaceTbody(site, src.i, rows);
      site = next;
      ok++;
      if (changed) changedAny = true;
      console.log(`${src.name}: ${rows.length} rows read, ${changed ? 'table UPDATED' : 'no change'}`);
    } catch (e) {
      console.log(`::warning::${src.name} not updated: ${e.message}`);
    }
  }
  if (changedAny) { writeFileSync(SITE_FILE, site); console.log('index.html saved.'); }
  if (ok === 0) { console.log('::error::None of the league tables could be read.'); process.exit(1); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
