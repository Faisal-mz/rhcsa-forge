import { spawn } from 'node:child_process';

const bridge = spawn(process.execPath, ['server/vm-bridge.mjs'], { stdio: 'inherit' });
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const vite = spawn(npmCmd, ['run', 'dev'], { stdio: 'inherit', shell: process.platform === 'win32' });

function shutdown(code = 0) {
  try { bridge.kill('SIGTERM'); } catch { /* ignore */ }
  try { vite.kill('SIGTERM'); } catch { /* ignore */ }
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
bridge.on('exit', code => { if (code && code !== 0) shutdown(code); });
vite.on('exit', code => shutdown(code ?? 0));
