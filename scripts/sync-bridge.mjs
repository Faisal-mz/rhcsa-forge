import fs from 'node:fs';
import path from 'node:path';

fs.mkdirSync('public', { recursive: true });
fs.copyFileSync(path.join('server', 'vm-bridge.mjs'), path.join('public', 'vm-bridge.mjs'));
