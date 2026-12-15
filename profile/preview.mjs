// Local preview: README in light and dark, side by side, at GitHub's README width. http://localhost:4321
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const port = Number(process.env.PORT) || 4321;

createServer(async (req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (url === '/') {
    const readme = await readFile(join(root, 'README.md'), 'utf8');
    const body = readme.replace(/<!--.*?-->/s, '');
    const light = body.replace(/<source[^>]*>/g, '');
    const dark = light.replace(/-light\.svg/g, '-dark.svg');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(`<!doctype html><meta charset="utf-8"><title>Profile preview</title>
<style>body{margin:0;display:flex;flex-wrap:wrap;gap:24px;justify-content:center;padding:24px;background:#888;font:14px system-ui}
section{width:830px;padding:24px 16px;border-radius:8px;box-sizing:content-box}section>h2{margin:0 0 12px;font-size:14px}
.l{background:#fff;color:#1f2328}.d{background:#0d1117;color:#e6edf3}p img{vertical-align:top;margin:2px 0}a{text-decoration:none}</style>
<section class="l"><h2>Light</h2>${light}</section><section class="d"><h2>Dark</h2>${dark}</section>`);
  }
  const file = normalize(join(root, url));
  if (!file.startsWith(join(root, 'profile', 'cards'))) { res.writeHead(404); return res.end(); }
  try { res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' }); res.end(await readFile(file)); }
  catch { res.writeHead(404); res.end(); }
}).listen(port, () => console.log(`Preview: http://localhost:${port}`));
