// Draws every profile card in light and dark into profile/cards/, then writes README.md.
// Reads profile/config.json and (if present) profile/data/github.json. Without data, uses sample data and labels it.
import { readFile, writeFile, mkdir, access, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as si from 'simple-icons';

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(here);
const cfg = JSON.parse(await readFile(join(here, 'config.json'), 'utf8'));
const OUT = join(here, 'cards');
const fontDir = join(root, 'node_modules', '@fontsource', 'jetbrains-mono', 'files');
const FONT = {
  400: await readFile(join(fontDir, 'jetbrains-mono-latin-400-normal.woff2')),
  700: await readFile(join(fontDir, 'jetbrains-mono-latin-700-normal.woff2')),
};

const THEMES = {
  light: { name: 'light', bg: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', sub: '#7A5E5A', sq: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'] },
  dark: { name: 'dark', bg: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', sub: '#A98F8B', sq: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'] },
};
const ACCENT = '#E1141A';
const W = 1280, HALF = 630;
const CH = 0.6; // JetBrains Mono advance width, in em

/* ---------------- helpers ---------------- */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const seedOf = (s) => createHash('sha1').update(String(s)).digest().readUInt32LE(0);
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
/** n colours spread evenly along the given stops. */
function ramp(stops, n) {
  const cs = stops.map(hex2rgb);
  return Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) * (cs.length - 1), k = Math.min(Math.floor(t), cs.length - 2), f = t - k;
    return rgb2hex(cs[k].map((v, j) => v + (cs[k + 1][j] - v) * f));
  });
}
function wrap(text, max) {
  const lines = [''];
  for (const word of String(text).split(/\s+/)) {
    const cur = lines[lines.length - 1];
    if (!cur) lines[lines.length - 1] = word;
    else if ((cur + ' ' + word).length <= max) lines[lines.length - 1] = cur + ' ' + word;
    else lines.push(word);
  }
  return lines;
}
const fmtDate = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const fmtNum = (n) => n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '') + 'k' : n.toLocaleString('en-US');

/* Text: every glyph a card draws is recorded, so the embedded font holds only those letters. */
let used = { 400: new Set(), 700: new Set() };
const record = (str, weight) => { for (const ch of String(str)) used[weight >= 700 ? 700 : 400].add(ch); };
const anim = (cls, delay) => (cls ? ` class="a ${cls}" style="animation-delay:${delay.toFixed(2)}s"` : '');
/** <text>. Pass parts (from S()) as an array for mixed colours. */
function T(x, y, content, { size = 16, weight = 400, fill, anchor = 'start', cls, delay = 0 } = {}) {
  let inner;
  if (Array.isArray(content)) inner = content.join('');
  else { record(content, weight); inner = esc(content); }
  return `<text xml:space="preserve" x="${x}" y="${y}" font-size="${size}"${weight >= 700 ? ' font-weight="700"' : ''} fill="${fill}"${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}${anim(cls, delay)}>${inner}</text>`;
}
const S = (str, fill, weight = 400) => { record(str, weight); return `<tspan fill="${fill}"${weight >= 700 ? ' font-weight="700"' : ''}>${esc(str)}</tspan>`; };
const R = (x, y, w, h, fill, { rx = 2, cls, delay = 0, extra = '' } = {}) =>
  `<rect x="${+x.toFixed(2)}" y="${+y.toFixed(2)}" width="${+w.toFixed(2)}" height="${+h.toFixed(2)}" rx="${rx}" fill="${fill}"${anim(cls, delay)}${extra}/>`;

/* Logos: simple-icons when it has one, otherwise a simple line icon. */
const ICONS = new Map(Object.values(si).filter((i) => i && i.slug).map((i) => [i.slug, i]));
const LINE_ICONS = {
  email: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5 12 13l8.5-6.5"/>',
  linkedin: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10.5V17M8 7.2v.1M11.5 17v-6.5M11.5 13.2c0-1.7 1.2-2.7 2.6-2.7s2.4 1 2.4 2.7V17"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
};
function icon(slug, x, y, size, color) {
  const s = size / 24, i = ICONS.get(slug);
  if (i) return `<g transform="translate(${x} ${y}) scale(${+s.toFixed(4)})"><path d="${i.path}" fill="${color}"/></g>`;
  const line = LINE_ICONS[slug] ?? (slug === 'website' ? LINE_ICONS.link : LINE_ICONS.code);
  return `<g transform="translate(${x} ${y}) scale(${+s.toFixed(4)})" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${line}</g>`;
}

/* 5x7 pixel font for the header name. */
const GLYPHS = {
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110', C: '01110 10001 10000 10000 10000 10001 01110',
  D: '11110 10001 10001 10001 10001 10001 11110', E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001', I: '01110 00100 00100 00100 00100 00100 01110',
  J: '00111 00010 00010 00010 00010 10010 01100', K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 10001 11001 10101 10011 10001 10001', O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000', Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100', U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100', W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
  0: '01110 10001 10011 10101 11001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110', 2: '01110 10001 00001 00010 00100 01000 11111',
  3: '11110 00001 00001 01110 00001 00001 11110', 4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000', 8: '01110 10001 10001 01110 10001 10001 01110',
  9: '01110 10001 10001 01111 00001 00010 01100', '-': '00000 00000 00000 11111 00000 00000 00000', ' ': '00000 00000 00000 00000 00000 00000 00000',
};

/* ---------------- the SVG shell ---------------- */
async function fontFace(weight) {
  const text = [...used[weight]].join('');
  if (!text) return '';
  const buf = await subsetFont(FONT[weight], text, { targetFormat: 'woff2' });
  return `@font-face{font-family:'JBM';font-weight:${weight};src:url(data:font/woff2;base64,${buf.toString('base64')}) format('woff2')}`;
}
/** Every card loops: build (staggered delays), hold, clear, build again. The resting state is the finished card. */
async function finish(file, th, w, h, body, { label, period = 12, sample = false, css = '', defs = '' }) {
  if (sample) {
    const t = 'Sample data', bw = t.length * 12 * CH + 18;
    body += R(w - bw - 16, 14, bw, 22, 'none', { rx: 11, extra: ` stroke="${th.sub}" stroke-dasharray="3 3"` }) + T(w - bw / 2 - 16, 29, t, { size: 12, fill: th.sub, anchor: 'middle' });
  }
  const faces = (await fontFace(400)) + (await fontFace(700));
  used = { 400: new Set(), 700: new Set() };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">
<title>${esc(label)}</title>
<style>${faces}
text{font-family:'JBM',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.a{animation-duration:${period}s;animation-iteration-count:infinite;animation-fill-mode:backwards;animation-timing-function:ease-out;transform-box:fill-box;transform-origin:50% 50%}
.pop{animation-name:pop}.fade{animation-name:fade}.drop{animation-name:drop}.flip{animation-name:flip}
.grow{animation-name:grow;transform-origin:50% 0}
@keyframes pop{0%{opacity:0;transform:scale(.25)}3%{opacity:1;transform:scale(1.15)}5%{transform:scale(1)}86%{opacity:1;transform:scale(1)}91%,100%{opacity:0;transform:scale(.25)}}
@keyframes fade{0%{opacity:0}4%{opacity:1}86%{opacity:1}91%,100%{opacity:0}}
@keyframes drop{0%{opacity:0;transform:translateY(-70px)}4%{opacity:1;transform:translateY(0)}86%{opacity:1;transform:translateY(0)}91%,100%{opacity:0;transform:translateY(0)}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}4%{opacity:1;transform:scaleX(1)}86%{opacity:1;transform:scaleX(1)}91%,100%{opacity:0;transform:scaleX(0)}}
@keyframes grow{0%{transform:scaleY(0)}14%{transform:scaleY(1);opacity:1}86%{transform:scaleY(1);opacity:1}91%,100%{transform:scaleY(1);opacity:0}}
${css}
@media (prefers-reduced-motion:reduce){.a{animation:none!important}}
</style>${defs ? `<defs>${defs}</defs>` : ''}
<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="14" fill="${th.bg}" stroke="${th.border}"/>
${body}
</svg>
`;
  await writeFile(join(OUT, `${file}-${th.name}.svg`), svg);
}

/* ---------------- data ---------------- */
let data = null;
try { data = JSON.parse(await readFile(join(here, 'data', 'github.json'), 'utf8')); } catch { /* no fetched data */ }
const SAMPLE = !data;
if (SAMPLE) data = sampleData();

function sampleData() {
  const r = rng(seedOf('sample:' + cfg.username));
  const end = new Date(); end.setUTCHours(0, 0, 0, 0);
  const start = new Date(end); start.setUTCDate(start.getUTCDate() - 364); start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const days = [];
  for (let d = new Date(start), i = 0; d <= end; d.setUTCDate(d.getUTCDate() + 1), i++) {
    const busy = i > 200 && i < 224; // one long streak so the card has something to light up
    const c = busy ? 1 + Math.floor(r() * 9) : r() < 0.55 ? 0 : Math.floor(r() ** 2 * 14) + 1;
    days.push({ date: d.toISOString().slice(0, 10), count: c });
  }
  return {
    commits: 412, pullRequests: 18, issues: 9, stars: 27, repos: 14, followers: 0,
    totalContributions: days.reduce((s, d) => s + d.count, 0), days,
    languages: { TypeScript: { size: 620 }, JavaScript: { size: 240 }, Astro: { size: 70 }, CSS: { size: 50 }, HTML: { size: 20 } },
  };
}

/* ---------------- photo -> 40x40 grid of 7 levels (-1 = background) ---------------- */
async function photoLevels() {
  const N = 40, path = join(root, cfg.photo ?? 'profile/photo.jpg');
  try { await access(path); } catch { return identicon(N); }
  let img = sharp(path).rotate();
  const c = cfg.photoCrop;
  if (c) img = sharp(await img.extract({ left: c.x, top: c.y, width: c.size, height: c.size }).toBuffer());
  const px = await img.resize(N, N, { fit: 'cover', position: 'attention' }).removeAlpha().normalise().linear(1.15, -12).raw().toBuffer();
  const rgb = (i) => [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]];
  // Background = flood fill from the edges through pixels close to the median edge colour.
  const edge = [];
  for (let k = 0; k < N; k++) edge.push(k, (N - 1) * N + k, k * N, k * N + N - 1);
  const med = [0, 1, 2].map((ch) => edge.map((i) => rgb(i)[ch]).sort((a, b) => a - b)[edge.length >> 1]);
  const near = (i) => Math.hypot(...rgb(i).map((v, ch) => v - med[ch])) < (cfg.photoBgThreshold ?? 42);
  const bg = new Uint8Array(N * N), queue = edge.filter(near);
  queue.forEach((i) => (bg[i] = 1));
  while (queue.length) {
    const i = queue.pop(), x = i % N, y = (i / N) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, j = ny * N + nx;
      if (nx >= 0 && ny >= 0 && nx < N && ny < N && !bg[j] && near(j)) { bg[j] = 1; queue.push(j); }
    }
  }
  const lum = Array.from({ length: N * N }, (_, i) => { const [r, g, b] = rgb(i); return 0.2126 * r + 0.7152 * g + 0.0722 * b; });
  const face = lum.filter((_, i) => !bg[i]).sort((a, b) => a - b);
  // photoColors: 'original' keeps each block's own colour (lightly posterized); otherwise the accent shades.
  const own = Array.from({ length: N * N }, (_, i) => rgb2hex(rgb(i).map((v) => Math.min(255, Math.round(v / 24) * 24))));
  if (cfg.photoColors === 'original') return { levels: lum.map(() => 0), own, sample: false };
  if (face.length < 50) return { levels: lum.map((v) => Math.round((v / 255) * 6)), sample: false };
  const lo = face[Math.floor(face.length * 0.04)], hi = face[Math.floor(face.length * 0.96)];
  return { levels: lum.map((v, i) => (bg[i] ? -1 : Math.max(0, Math.min(6, Math.round(((v - lo) / Math.max(1, hi - lo)) * 6))))), sample: false };
}
/** No photo yet: a mirrored pattern from the username, clearly marked as a placeholder. */
function identicon(N) {
  const r = rng(seedOf(cfg.username)), B = 8, cell = N / B, blocks = [];
  for (let y = 0; y < B; y++) for (let x = 0; x < B / 2; x++) blocks[y * B + x] = blocks[y * B + (B - 1 - x)] = r() < 0.45 ? -1 : 1 + Math.floor(r() * 6);
  return { levels: Array.from({ length: N * N }, (_, i) => blocks[Math.floor(((i / N) | 0) / cell) * B + Math.floor((i % N) / cell)]), sample: true };
}

/* ---------------- cards ---------------- */
async function header(th, photo) {
  let b = '';
  const shades = ramp(th.sq.slice(1), 7); // dim -> strong
  const N = 40, cell = 9, s = 8, x0 = 40, y0 = 30;
  photo.levels.forEach((lv, i) => {
    const x = i % N, y = (i / N) | 0;
    // Light mode: dark features get the strongest shade. Dark mode: bright features do. Either way it reads as a face.
    const fill = photo.own ? photo.own[i] : lv < 0 ? th.sq[0] : shades[th.name === 'light' ? 6 - lv : lv];
    b += R(x0 + x * cell, y0 + y * cell, s, s, fill, { rx: 1.6, cls: 'pop', delay: 0.05 + (x + y) * 0.022 });
  });
  if (photo.sample) b += T(x0 + (N * cell) / 2, 408, 'placeholder: add profile/photo.jpg', { size: 11, fill: th.sub, anchor: 'middle' });

  const name = String(cfg.name).toUpperCase().slice(0, 8);
  const cols = Math.max(name.length * 6 - 1, 1) + 4, rows = 11, gx = 450;
  const cell2 = Math.min(18, Math.floor(790 / cols)), sq = cell2 - 3, gy = 46;
  const on = new Set();
  [...name].forEach((ch, li) => (GLYPHS[ch] ?? GLYPHS[' ']).split(' ').forEach((row, r) => [...row].forEach((bit, c) => bit === '1' && on.add(`${2 + li * 6 + c},${2 + r}`))));
  const rand = rng(seedOf('grid:' + cfg.username));
  let lit = '', clip = '';
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const v = rand(), lv = v < 0.55 ? 0 : v < 0.85 ? 1 : 2;
    const x = gx + c * cell2, y = gy + r * cell2;
    b += R(x, y, sq, sq, th.sq[lv], { rx: 2.5, cls: 'pop', delay: 0.05 + c * 0.025 + r * 0.01 });
    if (on.has(`${c},${r}`)) {
      lit += R(x, y, sq, sq, ACCENT, { rx: 2.5, cls: 'pop', delay: 1.3 + c * 0.045 });
      clip += `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5"/>`;
    }
  }
  const gw = cols * cell2;
  b += lit + `<g clip-path="url(#nm)"><rect x="${gx - 180}" y="${gy}" width="150" height="${rows * cell2}" fill="url(#sw)" class="a sweep" style="animation-delay:3.6s"/></g>`;
  const defs = `<clipPath id="nm">${clip}</clipPath><linearGradient id="sw" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
  const css = `.sweep{animation-name:sweep;animation-timing-function:ease-in-out}@keyframes sweep{0%{transform:translateX(0)}16%,100%{transform:translateX(${gw + 360}px)}}`;

  let y = gy + rows * cell2 + 50;
  for (const line of wrap(cfg.role, Math.floor(790 / (24 * CH))).slice(0, 2)) { b += T(gx, y, line, { size: 24, weight: 700, fill: th.text, cls: 'fade', delay: 1.1 }); y += 34; }
  b += R(gx, y - 4, 10, 10, ACCENT, { rx: 2, cls: 'pop', delay: 1.3 }) + T(gx + 20, y + 6, cfg.location, { size: 19, fill: th.sub, cls: 'fade', delay: 1.3 });
  await finish('header', th, W, 420, b, { label: `${cfg.name}: ${cfg.role}, ${cfg.location}`, css, defs });
}

async function about(th) {
  const items = cfg.about.slice(0, 6), rowH = 58, top = 108, h = top + items.length * rowH + 10;
  let b = T(40, 52, [S('$ ', ACCENT, 700), S('git log --graph --oneline', th.sub)], { size: 18, cls: 'fade', delay: 0 });
  const lastY = top + (items.length - 1) * rowH;
  b += R(59, top - 6, 3, lastY - top + 6, th.sq[2], { rx: 1.5, cls: 'grow', delay: 0.3 });
  items.forEach((it, i) => {
    const y = top + i * rowH, d = 0.35 + i * 0.4;
    const hash = createHash('sha1').update(it.message + it.date).digest('hex').slice(0, 7);
    b += R(53, y - 13, 15, 15, i === 0 ? ACCENT : th.sq[3], { rx: 3, cls: 'pop', delay: d });
    const msg = it.message.length > 62 ? it.message.slice(0, 61) + '…' : it.message;
    const parts = [S(hash + ' ', th.sub)];
    if (i === 0) parts.push(S('(HEAD -> main) ', ACCENT, 700));
    parts.push(S(msg, th.text));
    b += T(90, y, parts, { size: 19, cls: 'fade', delay: d + 0.1 });
    b += T(W - 40, y, it.date, { size: 15, fill: th.sub, anchor: 'end', cls: 'fade', delay: d + 0.15 });
  });
  await finish('about', th, W, h, b, { label: 'About: ' + items.map((i) => `${i.message} (${i.date})`).join('; ') });
}

async function stack(th) {
  const items = cfg.stack.slice(0, 16), per = 8, gap = 16, tile = (W - 80 - (per - 1) * gap) / per, top = 76;
  const rows = Math.ceil(items.length / per), h = top + rows * (tile + gap) + 24;
  let b = T(40, 50, [S('$ ', ACCENT, 700), S('ls ~/stack', th.sub)], { size: 18, cls: 'fade', delay: 0 });
  items.forEach((it, i) => {
    const x = 40 + (i % per) * (tile + gap), y = top + Math.floor(i / per) * (tile + gap);
    const label = it.name.length > 13 ? it.name.slice(0, 12) + '…' : it.name;
    b += `<g${anim('flip', 0.2 + i * 0.12)}>${R(x, y, tile, tile, th.sq[0], { rx: 12, extra: ` stroke="${th.border}"` })}${icon(it.icon, x + tile / 2 - 24, y + 24, 48, th.text)}${T(x + tile / 2, y + tile - 22, label, { size: 15, fill: th.text, anchor: 'middle' })}</g>`;
  });
  await finish('stack', th, W, h, b, { label: 'Stack: ' + items.map((i) => i.name).join(', ') });
}

async function stats(th) {
  // Contributions include private work (GitHub counts it but hides the details), so it leads.
  const at = data.allTime;
  const items = at
    ? [['Contribs', at.contributions], ['Commits', at.commits], ['PRs', data.pullRequests], ['Stars', data.stars], ['Repos', data.repos]]
    : [['Commits', data.commits], ['PRs', data.pullRequests], ['Issues', data.issues], ['Stars', data.stars], ['Repos', data.repos]];
  const h = 400, base = 336, bh = 16, step = 20, colW = (HALF - 80) / items.length, tw = 56, MAX = 10;
  const max = Math.max(...items.map(([, v]) => v), 1);
  let b = T(40, 50, [S('$ ', ACCENT, 700), S('git stats', th.sub), S(at ? `  · all time, since ${at.since}` : '  · commits: past year', th.sub)], { size: 17, cls: 'fade', delay: 0 });
  items.forEach(([label, v], i) => {
    // Log scale so small numbers still get a visible tower.
    const n = v > 0 ? Math.max(1, Math.round(1 + (MAX - 1) * (Math.log(v + 1) / Math.log(max + 1)))) : 0;
    const cx = 40 + colW * i + colW / 2, x = cx - tw / 2;
    for (let j = 0; j < n; j++) b += R(x, base - (j + 1) * step + (step - bh), tw, bh, th.sq[Math.min(4, 1 + Math.floor((j / MAX) * 4))], { rx: 3, cls: 'drop', delay: 0.2 + i * 0.22 + j * 0.07 });
    b += T(cx, base - n * step - 14, fmtNum(v), { size: 22, weight: 700, fill: th.text, anchor: 'middle', cls: 'fade', delay: 0.4 + i * 0.22 + n * 0.07 });
    b += T(cx, base + 30, label, { size: 14, fill: th.sub, anchor: 'middle' });
  });
  b += `<line x1="40" x2="${HALF - 40}" y1="${base + 2}" y2="${base + 2}" stroke="${th.border}" stroke-width="2"/>`;
  await finish('stats', th, HALF, h, b, { label: `Stats: ${items.map(([l, v]) => `${v} ${l.toLowerCase()}`).join(', ')}${SAMPLE ? ' (sample data)' : ''}`, sample: SAMPLE });
}

async function languages(th) {
  const entries = Object.entries(data.languages).map(([k, v]) => [k, typeof v === 'number' ? v : v.size]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, v]) => s + v, 0) || 1;
  let list = entries.slice(0, 4);
  const rest = entries.slice(4).reduce((s, [, v]) => s + v, 0);
  if (rest > 0) list.push(['Other', rest]);
  // Whole percents that add up to exactly 100 (largest remainder).
  const raw = list.map(([, v]) => (v / total) * 100), pct = raw.map(Math.floor);
  raw.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]).slice(0, 100 - pct.reduce((s, v) => s + v, 0)).forEach(([, i]) => pct[i]++);
  const colors = th.name === 'light' ? ['#9A0B10', '#E1141A', '#F08A80', '#F7C6BF', '#7A5E5A'] : ['#FF5A5E', '#E1141A', '#9A1218', '#5A0D12', '#A98F8B'];
  const cell = 25, sq = 21, gx = 40, gy = 82, h = 400;
  let b = T(40, 50, [S('$ ', ACCENT, 700), S('languages', th.sub)], { size: 17, cls: 'fade', delay: 0 });
  let k = 0;
  pct.forEach((p, li) => { for (let n = 0; n < p; n++, k++) b += R(gx + (k % 10) * cell, gy + Math.floor(k / 10) * cell, sq, sq, colors[li], { rx: 3, cls: 'pop', delay: 0.2 + k * 0.025 }); });
  for (; k < 100; k++) b += R(gx + (k % 10) * cell, gy + Math.floor(k / 10) * cell, sq, sq, th.sq[0], { rx: 3 });
  list.forEach(([name], i) => {
    const y = gy + 18 + i * 44, d = 0.4 + i * 0.3;
    b += R(320, y - 14, 16, 16, colors[i], { rx: 3, cls: 'pop', delay: d });
    b += T(346, y, name.length > 13 ? name.slice(0, 12) + '…' : name, { size: 17, fill: th.text, cls: 'fade', delay: d });
    b += T(HALF - 40, y, `${pct[i]}%`, { size: 17, weight: 700, fill: th.text, anchor: 'end', cls: 'fade', delay: d });
  });
  b += T(320, gy + 246, 'each square = 1%', { size: 13, fill: th.sub });
  await finish('languages', th, HALF, h, b, { label: `Languages: ${list.map(([n], i) => `${n} ${pct[i]}%`).join(', ')}${SAMPLE ? ' (sample data)' : ''}`, sample: SAMPLE });
}

async function streak(th) {
  const days = data.days;
  const nz = days.map((d) => d.count).filter((c) => c > 0).sort((a, b) => a - b);
  const q = (f) => nz[Math.min(nz.length - 1, Math.floor(nz.length * f))] ?? 0;
  const level = (c) => (c <= 0 ? 0 : c <= q(0.25) ? 1 : c <= q(0.5) ? 2 : c <= q(0.75) ? 3 : 4);
  // Longest and current streaks (today may still be empty without breaking the current one).
  let best = { len: 0, start: 0, end: -1 }, run = 0, start = 0;
  days.forEach((d, i) => { if (d.count > 0) { if (!run) start = i; run++; if (run > best.len) best = { len: run, start, end: i }; } else run = 0; });
  let end = days.length - 1;
  if (days[end]?.count === 0) end--;
  let cs = end;
  while (cs >= 0 && days[cs].count > 0) cs--;
  const cur = { len: end - cs, start: cs + 1, end };

  const cell = 17, sq = 14, gx = 40, gy = 92, h = 330;
  const offset = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
  const pos = (i) => [gx + Math.floor((i + offset) / 7) * cell, gy + ((i + offset) % 7) * cell];
  let b = T(40, 50, [S('$ ', ACCENT, 700), S('git log --since="1 year ago"', th.sub)], { size: 17, cls: 'fade', delay: 0 });
  let lastMonth = -1;
  days.forEach((d, i) => {
    const [x, y] = pos(i), m = new Date(d.date + 'T00:00:00Z').getUTCMonth();
    if (m !== lastMonth && (i + offset) % 7 === 0 && i > 0) { b += T(x, gy - 10, fmtDate(d.date).slice(0, 3), { size: 12, fill: th.sub }); lastMonth = m; }
    else if (i === 0) lastMonth = m;
    b += R(x, y, sq, sq, th.sq[level(d.count)], { rx: 2.5, cls: 'pop', delay: 0.05 + Math.floor((i + offset) / 7) * 0.022 });
  });
  if (best.len > 0) {
    const stepT = Math.min(0.12, 3.6 / best.len);
    for (let i = best.start; i <= best.end; i++) {
      const [x, y] = pos(i);
      b += R(x - 0.5, y - 0.5, sq + 1, sq + 1, ACCENT, { rx: 3, cls: 'pop', delay: 1.5 + (i - best.start) * stepT, extra: ` stroke="${th.text}" stroke-width="1.2"` });
    }
  }
  const ly = gy + 7 * cell + 34;
  b += T(gx, ly, 'Less', { size: 12, fill: th.sub });
  th.sq.forEach((c, i) => (b += R(gx + 40 + i * 18, ly - 11, 13, 13, c, { rx: 2 })));
  b += T(gx + 40 + 5 * 18 + 6, ly, 'More', { size: 12, fill: th.sub });
  if (best.len) {
    b += R(gx + 180, ly - 11, 13, 13, ACCENT, { rx: 2, extra: ` stroke="${th.text}" stroke-width="1.2"` }) + T(gx + 202, ly, 'longest streak', { size: 12, fill: th.sub });
  }

  const range = (a, z) => (a > z || z < 0 ? 'no streak right now' : `${fmtDate(days[a].date)} - ${fmtDate(days[z].date)}`);
  const blocks = [
    ['Total contributions', fmtNum(data.totalContributions), `${fmtDate(days[0].date)} - ${fmtDate(days[days.length - 1].date)}`],
    ['Current streak', `${cur.len} day${cur.len === 1 ? '' : 's'}`, range(cur.start, cur.end)],
    ['Longest streak', `${best.len} day${best.len === 1 ? '' : 's'}`, best.len ? range(best.start, best.end) : 'none yet'],
  ];
  const sx = 990;
  b += `<line x1="${sx - 30}" x2="${sx - 30}" y1="70" y2="${h - 30}" stroke="${th.border}" stroke-width="2"/>`;
  blocks.forEach(([l, v, r], i) => {
    const y = 76 + i * 84, d = 0.6 + i * 0.35;
    b += T(sx, y, l, { size: 14, fill: th.sub, cls: 'fade', delay: d });
    b += T(sx, y + 32, v, { size: 28, weight: 700, fill: i === 2 ? ACCENT : th.text, cls: 'fade', delay: d + 0.1 });
    b += T(sx, y + 54, r, { size: 12, fill: th.sub, cls: 'fade', delay: d + 0.2 });
  });
  await finish('streak', th, W, h, b, {
    period: 14, sample: SAMPLE,
    label: `${data.totalContributions} contributions in the last year. Current streak ${cur.len} days, longest streak ${best.len} days${SAMPLE ? ' (sample data)' : ''}`,
  });
}

async function projectsHeading(th) {
  let b = T(40, 52, [S('$ ', ACCENT, 700), S('ls ~/projects', th.sub)], { size: 18, cls: 'fade', delay: 0 });
  b += T(40, 92, 'Projects', { size: 30, weight: 700, fill: th.text, cls: 'fade', delay: 0.2 });
  cfg.projects.slice(0, 4).forEach((_, i) => (b += R(W - 40 - (4 - i) * 30, 66, 22, 22, th.sq[1 + i], { rx: 4, cls: 'pop', delay: 0.3 + i * 0.2 })));
  await finish('projects', th, W, 120, b, { label: 'Projects' });
}

async function project(th, p, i) {
  const h = 230;
  let b = '';
  [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([x, y], k) => (b += R(40 + x * 12, 30 + y * 12, 10, 10, th.sq[1 + ((k + i) % 4)], { rx: 2, cls: 'pop', delay: 0.1 + k * 0.12 })));
  b += T(80, 52, p.name, { size: 26, weight: 700, fill: th.text, cls: 'fade', delay: 0.3 });
  wrap(p.description, Math.floor((HALF - 80) / (17 * CH))).slice(0, 3).forEach((line, k) => (b += T(40, 98 + k * 26, line, { size: 17, fill: th.sub, cls: 'fade', delay: 0.45 + k * 0.1 })));
  const y = 194;
  b += R(40, y - 12, 13, 13, ACCENT, { rx: 3, cls: 'pop', delay: 0.8 }) + T(62, y, p.language, { size: 15, fill: th.text, cls: 'fade', delay: 0.8 });
  let x = 62 + p.language.length * 15 * CH + 22;
  for (const [k, tag] of (p.tags ?? []).slice(0, 3).entries()) {
    const tw = tag.length * 13 * CH + 20;
    if (x + tw > HALF - 30) break;
    b += `<g${anim('fade', 0.95 + k * 0.12)}>${R(x, y - 17, tw, 24, th.sq[0], { rx: 12, extra: ` stroke="${th.border}"` })}${T(x + tw / 2, y, tag, { size: 13, fill: th.sub, anchor: 'middle' })}</g>`;
    x += tw + 8;
  }
  await finish(`project-${i + 1}`, th, HALF, h, b, { label: `${p.name}: ${p.description} (${p.language})` });
}

async function link(th, l, i) {
  const w = 290, h = 88;
  const b = `<g${anim('pop', 0.15 + i * 0.15)}>${icon(l.icon, 28, 30, 28, th.text)}</g>` + R(w - 34, 38, 12, 12, ACCENT, { rx: 3, cls: 'pop', delay: 0.4 + i * 0.15 })
    + T(74, 52, l.label, { size: 20, weight: 700, fill: th.text, cls: 'fade', delay: 0.25 + i * 0.15 });
  await finish(`link-${i + 1}`, th, w, h, b, { label: l.label });
}

async function footer(th) {
  const h = 210, n = 46, cell = 26, sq = 22;
  let b = T(40, 56, [S('$ ', ACCENT, 700), S('git push origin main', th.text)], { size: 20, cls: 'fade', delay: 0.1 });
  const shades = ramp(th.sq.slice(1), n);
  for (let i = 0; i < n; i++) b += R(40 + i * cell, 82, sq, sq, shades[i], { rx: 4, cls: 'pop', delay: 0.6 + i * 0.05 });
  b += T(40, 150, 'Everything up-to-date', { size: 20, weight: 700, fill: ACCENT, cls: 'fade', delay: 3.1 });
  b += T(40, 180, 'cards rebuilt daily by GitHub Actions', { size: 14, fill: th.sub, cls: 'fade', delay: 3.3 });
  await finish('footer', th, W, h, b, { label: 'git push origin main: Everything up-to-date' });
}

/* ---------------- run ---------------- */
await mkdir(OUT, { recursive: true });
const photo = await photoLevels();
for (const th of Object.values(THEMES)) {
  await header(th, photo);
  await about(th);
  await stack(th);
  await stats(th);
  await languages(th);
  await streak(th);
  await projectsHeading(th);
  for (const [i, p] of cfg.projects.slice(0, 4).entries()) await project(th, p, i);
  for (const [i, l] of cfg.links.slice(0, 4).entries()) await link(th, l, i);
  await footer(th);
}

/* ---------------- README ---------------- */
// ?v=<content hash> so GitHub's image cache shows a changed card right away.
const ver = async (f) => createHash('sha1').update(await readFile(join(OUT, f))).digest('hex').slice(0, 8);
const V = {};
for (const f of await readdir(OUT)) V[f] = await ver(f);
const pic = (name, width, alt) => `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg?v=${V[name + '-dark.svg']}"><img src="profile/cards/${name}-light.svg?v=${V[name + '-light.svg']}" width="${width}" alt="${esc(alt)}"></picture>`;
const projects = cfg.projects.slice(0, 4).map((p, i) => `<a href="${esc(p.link)}">${pic(`project-${i + 1}`, '49%', `${p.name}: ${p.description}`)}</a>`);
const links = cfg.links.slice(0, 4).map((l, i) => `<a href="${esc(l.url)}">${pic(`link-${i + 1}`, '23%', l.label)}</a>`);
const readme = `<!-- Generated by profile/render.mjs. Edit profile/config.json instead. -->
<p align="center">
${pic('header', '100%', `${cfg.name}, ${cfg.role}, ${cfg.location}`)}
${pic('about', '100%', 'About me as a git log')}
${pic('stack', '100%', 'My stack: ' + cfg.stack.map((s) => s.name).join(', '))}
${pic('stats', '49%', 'GitHub stats: commits, pull requests, issues, stars and repos')}
${pic('languages', '49%', 'Languages I use most')}
${pic('streak', '100%', 'Contribution graph for the past year with my streaks')}
${pic('projects', '100%', 'Projects')}
${projects[0] ?? ''}
${projects[1] ?? ''}
${projects[2] ?? ''}
${projects[3] ?? ''}
${links.join('\n')}
${pic('footer', '100%', 'git push origin main: Everything up-to-date')}
</p>
`;
await writeFile(join(root, 'README.md'), readme);
console.log(`Rendered ${SAMPLE ? 'with SAMPLE data' : 'with fetched data'}${photo.sample ? ', placeholder photo' : ''} -> profile/cards/, README.md`);
