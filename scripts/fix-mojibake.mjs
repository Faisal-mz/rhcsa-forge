// One-shot mojibake repair: text that was UTF-8 but got mangled through a
// Windows-1252 codepage (e.g. '—' stored as 'â€"'). Repairs any run of
// suspicious chars by cp1252-encoding the run back to bytes and re-decoding
// as UTF-8. Leaves legitimate Unicode untouched (invalid decodes are kept).
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const CP1252_HI = new Map([
  [0x20AC, 0x80], [0x201A, 0x82], [0x0192, 0x83], [0x201E, 0x84], [0x2026, 0x85],
  [0x2020, 0x86], [0x2021, 0x87], [0x02C6, 0x88], [0x2030, 0x89], [0x0160, 0x8A],
  [0x2039, 0x8B], [0x0152, 0x8C], [0x017D, 0x8E], [0x2018, 0x91], [0x2019, 0x92],
  [0x201C, 0x93], [0x201D, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02DC, 0x98], [0x2122, 0x99], [0x0161, 0x9A], [0x203A, 0x9B], [0x0153, 0x9C],
  [0x017E, 0x9E], [0x0178, 0x9F],
]);

function suspicious(ch) {
  const c = ch.codePointAt(0);
  if (c >= 0x80 && c <= 0xff) return true;
  return CP1252_HI.has(c);
}

const decoder = new TextDecoder('utf-8', { fatal: true });
function fixText(s) {
  let out = '', fixes = 0, i = 0;
  while (i < s.length) {
    if (suspicious(s[i])) {
      let j = i;
      while (j < s.length && suspicious(s[j])) j++;
      const run = s.slice(i, j);
      const bytes = [];
      let ok = true;
      for (const ch of run) {
        const c = ch.codePointAt(0);
        if (CP1252_HI.has(c)) bytes.push(CP1252_HI.get(c));
        else if (c <= 0xff) bytes.push(c);
        else { ok = false; break; }
      }
      let repl = null;
      if (ok) { try { repl = decoder.decode(Uint8Array.from(bytes)); } catch { repl = null; } }
      if (repl !== null && repl.length > 0 && !repl.includes('\uFFFD')) { out += repl; fixes++; }
      else out += run;
      i = j;
    } else { out += s[i]; i++; }
  }
  return { out, fixes };
}

function walk(dir, exts, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, exts, acc);
    else if (exts.some(e => name.endsWith(e))) acc.push(p);
  }
  return acc;
}

const root = process.argv[2] ?? 'src';
const files = [...walk(root, ['.ts', '.tsx', '.css']), 'index.html'];
let total = 0;
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  const { out, fixes } = fixText(src);
  if (fixes) { writeFileSync(f, out, 'utf8'); console.log(`${f}: ${fixes} runs repaired`); total += fixes; }
}
console.log(`TOTAL repaired runs: ${total}`);
