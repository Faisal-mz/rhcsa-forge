// Scan for root-relative asset references that would break under the /rhcsa-forge/ subpath
const fs = require('fs');
function walk(d, a = []) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = d + '/' + f.name;
    if (f.isDirectory()) walk(p, a);
    else if (/\.(ts|tsx|css|html)$/.test(f.name)) a.push(p);
  }
  return a;
}
let hits = 0;
for (const p of walk('src').concat('index.html')) {
  const lines = fs.readFileSync(p, 'utf8').split('\n');
  lines.forEach((l, i) => {
    if (/href="\/|src="\/|url\(|fetch\("\/|new URL|import\.meta/.test(l)) {
      console.log(p + ':' + (i + 1) + ' ' + l.trim().slice(0, 100));
      hits++;
    }
  });
}
console.log('total suspicious: ' + hits);
