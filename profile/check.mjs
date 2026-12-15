// Checks every card: well-formed SVG that a real renderer can draw, no scripts, no outside files.
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import sharp from 'sharp';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'cards');
let bad = 0;
const files = (await readdir(dir)).filter((f) => f.endsWith('.svg')).sort();
for (const f of files) {
  const svg = await readFile(join(dir, f), 'utf8');
  const problems = [];
  if (!svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')) problems.push('not an SVG root');
  const plain = svg.replace(/data:[^)"]*/g, ''); // skip the embedded font's base64
  if (/<script|\son\w+=|javascript:/i.test(plain)) problems.push('has script');
  if (/(href|src)="(?!#|data:)|url\((?!#|data:)/i.test(svg)) problems.push('loads an outside file');
  try { await sharp(Buffer.from(svg)).png().toBuffer(); } catch (e) { problems.push('does not render: ' + e.message.split('\n')[0]); }
  if (problems.length) bad++;
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${f.padEnd(24)} ${(svg.length / 1024).toFixed(0).padStart(4)} KB ${problems.join('; ')}`);
}
console.log(`${files.length} cards, ${bad} failed`);
process.exitCode = bad || !files.length ? 1 : 0;
