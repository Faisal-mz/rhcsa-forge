#!/usr/bin/env node
// ============================================================
// RHCSA Forge — Local SSH VM Bridge (zero external dependencies)
// Connects the browser UI to real RHEL VMs via the user's `ssh` binary
// (honoring ~/.ssh/config aliases like `labA` / `labB`, keys, ProxyJump, etc.)
// ============================================================
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 8787);
const SSH_BIN = process.env.RHCSA_SSH_BIN || 'ssh';
const BRIDGE_TOKEN = process.env.RHCSA_BRIDGE_TOKEN || '';

// Persistent interactive bash-over-ssh sessions keyed by `${sessionId}:${node.id}`
const sessions = new Map();

/** Split shell-like extraArgs string respecting single and double quotes */
export function splitArgs(str = '') {
  const out = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"' && i + 1 < str.length) cur += str[++i];
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) { out.push(cur); cur = ''; }
    } else if (ch === '\\' && i + 1 < str.length) {
      cur += str[++i];
    } else {
      cur += ch;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** Validate & build safe ssh CLI arguments from a VmNodeConfig */
export function buildSshArgs(node, { batch = false, tty = false, remoteCmd = '' } = {}) {
  if (!node || typeof node.sshTarget !== 'string') {
    throw new Error('Invalid node configuration: missing sshTarget');
  }
  let target = node.sshTarget.trim();
  if (!target || target.startsWith('-') || /[\r\n\0]/.test(target)) {
    throw new Error(`Invalid sshTarget "${target}"`);
  }

  if (node.user && String(node.user).trim() && !target.includes('@')) {
    const u = String(node.user).trim();
    if (u.startsWith('-') || /[\s\r\n\0]/.test(u)) {
      throw new Error(`Invalid SSH user "${u}"`);
    }
    target = `${u}@${target}`;
  }

  let jumpHost = '';
  if (node.jumpHost && String(node.jumpHost).trim()) {
    jumpHost = String(node.jumpHost).trim();
    if (jumpHost.startsWith('-') || /[\r\n\0]/.test(jumpHost)) {
      throw new Error(`Invalid jumpHost "${jumpHost}"`);
    }
  }

  const extra = node.extraArgs && String(node.extraArgs).trim() ? splitArgs(String(node.extraArgs).trim()) : [];
  const hasPassword = (typeof node.password === 'string' && node.password.length > 0)
    || (typeof node.jumpPassword === 'string' && node.jumpPassword.length > 0);

  const args = [];
  if (tty) args.push('-tt');
  else args.push('-T');

  args.push('-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=30', '-o', 'ServerAliveCountMax=3');
  if (!extra.some(a => a.includes('StrictHostKeyChecking'))) {
    args.push('-o', 'StrictHostKeyChecking=accept-new');
  }
  if (hasPassword) {
    args.push('-o', 'NumberOfPasswordPrompts=3');
  } else if (batch) {
    args.push('-o', 'BatchMode=yes');
  }

  let portNum = '';
  if (node.port && String(node.port).trim()) {
    const p = Number(String(node.port).trim());
    if (!Number.isInteger(p) || p < 1 || p > 65535) {
      throw new Error(`Invalid SSH port "${node.port}"`);
    }
    portNum = String(p);
  }

  if (node.identityFile && String(node.identityFile).trim()) {
    let keyPath = String(node.identityFile).trim();
    if (keyPath.startsWith('~/') || keyPath.startsWith('~\\')) {
      keyPath = path.join(os.homedir(), keyPath.slice(2));
    }
    args.push('-i', keyPath);
  }

  if (extra.length) {
    args.push(...extra);
  }

  // Chained SSH mode: connect to jumpHost and let jumpHost run `ssh target` (uses jumpHost's own keys/network)
  if (jumpHost && node.jumpViaExec) {
    args.push('--', jumpHost);
    const innerParts = ['ssh', '-T', '-o', 'ConnectTimeout=10', '-o', 'StrictHostKeyChecking=accept-new'];
    if (portNum) innerParts.push('-p', portNum);
    innerParts.push('--', shellQuote(target));
    if (remoteCmd) innerParts.push(shellQuote(remoteCmd));
    args.push(innerParts.join(' '));
    return args;
  }

  if (jumpHost) {
    args.push('-J', jumpHost);
  }
  if (portNum) {
    args.push('-p', portNum);
  }

  args.push('--', target);
  if (remoteCmd) args.push(remoteCmd);
  return args;
}

function nodeFingerprint(node) {
  return JSON.stringify([
    node.id,
    node.sshTarget,
    node.user || '',
    node.jumpHost || '',
    !!node.jumpViaExec,
    node.port || '',
    node.identityFile || '',
    node.extraArgs || '',
    !!node.useSudo,
    !!node.password,
    !!node.jumpPassword,
  ]);
}

/** Create an ephemeral prompt-aware SSH_ASKPASS helper when password/jumpPassword is supplied */
function prepareSshEnv(node) {
  const hasPass = typeof node?.password === 'string' && node.password.length > 0;
  const hasJumpPass = typeof node?.jumpPassword === 'string' && node.jumpPassword.length > 0;
  if (!hasPass && !hasJumpPass) {
    return { env: process.env, cleanup: () => {} };
  }
  const id = crypto.randomBytes(6).toString('hex');
  const tmpDir = os.tmpdir();
  const createdFiles = [];
  let askpassPath;

  const jsCode = [
    'const prompt = (process.argv.slice(2).join(" ") || "").toLowerCase();',
    'const jh = (process.env.RHCSA_JUMP_HOST || "").toLowerCase();',
    'const jBare = jh.includes("@") ? jh.split("@").pop() : jh;',
    'if (prompt.includes("continue connecting") || prompt.includes("yes/no")) {',
    '  process.stdout.write("yes\\n");',
    '} else if (jBare && prompt.includes(jBare) && process.env.RHCSA_JUMP_PASS) {',
    '  process.stdout.write(process.env.RHCSA_JUMP_PASS + "\\n");',
    '} else {',
    '  process.stdout.write((process.env.RHCSA_SSH_PASS || process.env.RHCSA_JUMP_PASS || "") + "\\n");',
    '}',
  ].join('\n');

  const jsPath = path.join(tmpDir, `rhcsa-ap-${id}.cjs`);
  fs.writeFileSync(jsPath, jsCode + '\n', { mode: 0o600 });
  createdFiles.push(jsPath);

  if (process.platform === 'win32') {
    const cmdPath = path.join(tmpDir, `rhcsa-ap-${id}.cmd`);
    fs.writeFileSync(cmdPath, `@echo off\r\n"${process.execPath}" "${jsPath}" %*\r\n`, { mode: 0o700 });
    createdFiles.push(cmdPath);
    askpassPath = cmdPath;
  } else {
    const shPath = path.join(tmpDir, `rhcsa-ap-${id}.sh`);
    fs.writeFileSync(shPath, `#!/bin/sh\nexec "${process.execPath}" "${jsPath}" "$@"\n`, { mode: 0o700 });
    createdFiles.push(shPath);
    askpassPath = shPath;
  }

  const env = {
    ...process.env,
    SSH_ASKPASS: askpassPath,
    SSH_ASKPASS_REQUIRE: 'force',
    DISPLAY: process.env.DISPLAY || 'rhcsa-forge:0',
    RHCSA_JUMP_HOST: node.jumpHost ? String(node.jumpHost).trim() : '',
    RHCSA_JUMP_PASS: hasJumpPass ? node.jumpPassword : '',
    RHCSA_SSH_PASS: hasPass ? node.password : '',
  };

  return {
    env,
    cleanup: () => {
      for (const f of createdFiles) {
        try { fs.unlinkSync(f); } catch { /* ignore */ }
      }
    },
  };
}

function shellQuote(str) {
  return `'${String(str).replace(/'/g, `'\\''`)}'`;
}

/** Run a one-shot command over ssh (optionally piping stdin) */
function runSshOnce(node, remoteCmd, { stdinData = '', timeoutMs = 30000, batch = true } = {}) {
  return new Promise((resolve, reject) => {
    let args;
    try {
      args = buildSshArgs(node, { batch, remoteCmd });
    } catch (err) {
      reject(err);
      return;
    }

    const { env, cleanup } = prepareSshEnv(node);
    const child = spawn(SSH_BIN, args, { shell: false, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let finished = false;

    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      child.kill('SIGTERM');
      cleanup();
      reject(new Error(`SSH command timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
    child.on('error', err => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      cleanup();
      reject(err);
    });
    child.on('close', code => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      cleanup();
      resolve({ code: code ?? 1, stdout, stderr });
    });

    if (stdinData) child.stdin.write(stdinData);
    child.stdin.end();
  });
}

/** Destroy a cached persistent session */
function destroySession(key) {
  const s = sessions.get(key);
  if (!s) return;
  sessions.delete(key);
  try { s.child.kill('SIGTERM'); } catch { /* ignore */ }
  try { s.envCleanup?.(); } catch { /* ignore */ }
}

/** Create or retrieve a persistent bash-over-ssh session */
function getOrCreateSession(sessionId, node) {
  const key = `${sessionId || 'default'}:${node.id || 'node1'}`;
  const fp = nodeFingerprint(node);
  const existing = sessions.get(key);
  if (existing && existing.fp === fp && existing.alive) {
    return { key, session: existing };
  }
  if (existing) destroySession(key);

  const remoteShell = node.useSudo ? 'sudo -n bash -s' : 'bash -s';
  const args = buildSshArgs(node, { batch: true, remoteCmd: remoteShell });

  const { env, cleanup: envCleanup } = prepareSshEnv(node);
  const child = spawn(SSH_BIN, args, { shell: false, env, stdio: ['pipe', 'pipe', 'pipe'] });
  const session = {
    key,
    fp,
    child,
    envCleanup,
    alive: true,
    busy: false,
    outBuf: '',
    currentRun: null,
    user: 'root',
    host: node.label || node.id || 'node1',
    cwd: '~',
  };

  const cleanup = (reason) => {
    if (!session.alive) return;
    session.alive = false;
    try { envCleanup(); } catch { /* ignore */ }
    if (session.currentRun) {
      session.currentRun.onClose(reason);
      session.currentRun = null;
    }
    if (sessions.get(key) === session) sessions.delete(key);
  };

  child.stdout.on('data', chunk => {
    const text = chunk.toString('utf8');
    if (!session.currentRun) return;
    session.outBuf += text;
    const marker = session.currentRun.marker;
    const idx = session.outBuf.indexOf(marker);
    if (idx === -1) {
      // Flush complete lines before any partial marker prefix
      const nl = session.outBuf.lastIndexOf('\n');
      if (nl !== -1) {
        const ready = session.outBuf.slice(0, nl + 1);
        session.outBuf = session.outBuf.slice(nl + 1);
        session.currentRun.onOut(ready);
      }
      return;
    }

    // Found marker! Wait for the trailing newline of the marker line
    const rest = session.outBuf.slice(idx);
    const endNl = rest.indexOf('\n');
    if (endNl === -1) return;

    const beforeMarker = session.outBuf.slice(0, idx);
    const markerLine = rest.slice(marker.length, endNl);
    const trailing = rest.slice(endNl + 1);
    session.outBuf = trailing;

    if (beforeMarker) session.currentRun.onOut(beforeMarker);

    // Format: :exitCode:user:host:cwd
    const parts = markerLine.split(':');
    const exitCode = Number(parts[1] ?? 0);
    const user = parts[2] || session.user;
    const host = parts[3] || session.host;
    const cwd = parts.slice(4).join(':') || session.cwd;
    session.user = user;
    session.host = host;
    session.cwd = cwd;

    const doneRun = session.currentRun;
    session.currentRun = null;
    session.busy = false;
    doneRun.onDone({ exitCode, user, host, cwd });
  });

  child.stderr.on('data', chunk => {
    const text = chunk.toString('utf8');
    if (session.currentRun) session.currentRun.onErr(text);
  });

  child.on('error', err => cleanup(`SSH error: ${err.message}`));
  child.on('close', code => cleanup(`SSH session closed (exit ${code ?? 1})`));

  sessions.set(key, session);
  return { key, session };
}

/** Ensure local SSH keypair exists and install its public key on target VM */
async function setupSshKey(node) {
  const sshDir = path.join(os.homedir(), '.ssh');
  fs.mkdirSync(sshDir, { recursive: true, mode: 0o700 });

  let keyPath = node.identityFile ? String(node.identityFile).trim() : '';
  if (keyPath.startsWith('~/') || keyPath.startsWith('~\\')) {
    keyPath = path.join(os.homedir(), keyPath.slice(2));
  }
  const candidates = keyPath
    ? [keyPath.endsWith('.pub') ? keyPath : `${keyPath}.pub`]
    : [path.join(sshDir, 'id_ed25519.pub'), path.join(sshDir, 'id_rsa.pub')];

  let pubPath = candidates.find(p => fs.existsSync(p));
  if (!pubPath) {
    const privPath = path.join(sshDir, 'id_ed25519');
    execFileSync('ssh-keygen', ['-t', 'ed25519', '-N', '', '-f', privPath], { stdio: 'pipe' });
    pubPath = `${privPath}.pub`;
  }

  const pubKey = fs.readFileSync(pubPath, 'utf8').trim();
  if (!pubKey) throw new Error(`Public key file ${pubPath} is empty`);

  const installCmd = 'umask 077 && mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys && sort -u ~/.ssh/authorized_keys -o ~/.ssh/authorized_keys';

  // If a Jump Host is configured, install our public key on the Jump Host first so hop 1 is also passwordless
  if (node.jumpHost && String(node.jumpHost).trim()) {
    const jumpNode = {
      id: `${node.id || 'node'}-jump`,
      sshTarget: String(node.jumpHost).trim(),
      identityFile: node.identityFile,
      extraArgs: node.extraArgs,
      password: node.jumpPassword || node.password || '',
    };
    const jRes = await runSshOnce(jumpNode, installCmd, { stdinData: pubKey + '\n', timeoutMs: 20000 });
    if (jRes.code !== 0 && node.jumpViaExec) {
      throw new Error(`Jump host key install failed: ${jRes.stderr.trim() || `exit ${jRes.code}`}`);
    }
  }

  // Install on the target VM (skip if chained SSH uses jump host's own key to reach target)
  if (!node.jumpViaExec) {
    const res = await runSshOnce(node, installCmd, { stdinData: pubKey + '\n', timeoutMs: 20000 });
    if (res.code !== 0) {
      throw new Error(res.stderr.trim() || `Key install failed (exit ${res.code})`);
    }
  }

  // Verify passwordless login without password
  const verifyNode = { ...node, password: '', jumpPassword: '' };
  const check = await runSshOnce(verifyNode, 'hostname -f 2>/dev/null || hostname', { timeoutMs: 10000, batch: true });
  return {
    ok: true,
    pubPath,
    passwordless: check.code === 0,
    hostname: check.stdout.trim(),
    note: check.code === 0
      ? 'Passwordless SSH verified!'
      : 'Key appended, but passwordless check still failed (check ProxyJump key or sshd PubkeyAuthentication).',
  };
}

/** Write clean managed Host blocks into ~/.ssh/config */
export function buildManagedSshConfigBlock(nodes = []) {
  const startMarker = '# >>> RHCSA Forge managed nodes >>>';
  const endMarker = '# <<< RHCSA Forge managed nodes <<<';
  const blocks = [startMarker];
  const jumpsSeen = new Set();

  for (const n of nodes) {
    if (!n || !n.sshTarget) continue;
    const rawTarget = String(n.sshTarget).trim();
    const atIdx = rawTarget.indexOf('@');
    const hostPart = atIdx >= 0 ? rawTarget.slice(atIdx + 1) : rawTarget;
    const userPart = (n.user && String(n.user).trim()) || (atIdx >= 0 ? rawTarget.slice(0, atIdx) : '');
    const alias = (n.label && String(n.label).trim().replace(/\s+/g, '-')) || hostPart;

    blocks.push(`Host ${alias}`);
    blocks.push(`  HostName ${hostPart}`);
    if (userPart) blocks.push(`  User ${userPart}`);
    if (n.port && String(n.port).trim()) blocks.push(`  Port ${String(n.port).trim()}`);
    if (n.identityFile && String(n.identityFile).trim()) blocks.push(`  IdentityFile ${String(n.identityFile).trim()}`);
    if (n.jumpHost && String(n.jumpHost).trim()) {
      const j = String(n.jumpHost).trim();
      blocks.push(`  ProxyJump ${j}`);
      jumpsSeen.add(j);
    }
    blocks.push('');
  }
  void jumpsSeen;
  blocks.push(endMarker);
  return blocks.join('\n');
}

function writeManagedSshConfig(nodes = []) {
  const sshDir = path.join(os.homedir(), '.ssh');
  fs.mkdirSync(sshDir, { recursive: true, mode: 0o700 });
  const cfgPath = path.join(sshDir, 'config');
  let existing = fs.existsSync(cfgPath) ? fs.readFileSync(cfgPath, 'utf8') : '';
  const startMarker = '# >>> RHCSA Forge managed nodes >>>';
  const endMarker = '# <<< RHCSA Forge managed nodes <<<';
  const re = new RegExp(`${startMarker}[\\s\\S]*?${endMarker}\\r?\\n?`, 'g');
  existing = existing.replace(re, '').trimEnd();
  const block = buildManagedSshConfigBlock(nodes);
  const next = existing ? `${existing}\n\n${block}\n` : `${block}\n`;
  fs.writeFileSync(cfgPath, next, { mode: 0o600 });
  return cfgPath;
}

/** Read a remote file safely using base64 */
async function readRemoteFile(node, targetPath) {
  const q = shellQuote(targetPath);
  const sudo = node.useSudo ? 'sudo -n ' : '';
  const cmd = `if ${sudo}test -e ${q}; then if ${sudo}test -d ${q}; then echo "__DIR__"; else ${sudo}base64 -w0 ${q} 2>/dev/null || ${sudo}base64 ${q} | tr -d '\\n'; fi; else echo "__MISSING__"; fi`;
  const res = await runSshOnce(node, cmd);
  if (res.code !== 0 && !res.stdout) {
    throw new Error(res.stderr.trim() || `SSH failed (${res.code})`);
  }
  const out = res.stdout.trim();
  if (out === '__MISSING__') return { exists: false, isDir: false, content: '' };
  if (out === '__DIR__') return { exists: true, isDir: true, content: '' };
  return { exists: true, isDir: false, content: Buffer.from(out, 'base64').toString('utf8') };
}

/** Write a remote file safely using base64 via stdin */
async function writeRemoteFile(node, targetPath, content) {
  const q = shellQuote(targetPath);
  const b64 = Buffer.from(content, 'utf8').toString('base64');
  const sudo = node.useSudo ? 'sudo -n ' : '';
  const cmd = `${sudo}mkdir -p "$(dirname ${q})" && base64 -d | ${sudo}tee ${q} >/dev/null`;
  const res = await runSshOnce(node, cmd, { stdinData: b64 });
  if (res.code !== 0) {
    throw new Error(res.stderr.trim() || `Failed to write ${targetPath} (exit ${res.code})`);
  }
}

/** Build the remote read-only Python/Bash inspector script for RHEL 8/9/10 */
function buildInspectScript(extraPaths = []) {
  const extraB64 = Buffer.from(JSON.stringify(extraPaths), 'utf8').toString('base64');
  return `
set +e
EXTRA_JSON_B64=${shellQuote(extraB64)}
python3 - <<'PY'
import base64, json, os, pwd, grp, re, subprocess, stat

def run(cmd):
    try:
        p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=8)
        return p.returncode, p.stdout, p.stderr
    except Exception as e:
        return 1, '', str(e)

def read_text(path, limit=65536):
    try:
        with open(path, 'rb') as f:
            data = f.read(limit)
        return data.decode('utf-8', errors='replace')
    except Exception:
        return None

extra_paths = []
try:
    extra_paths = json.loads(base64.b64decode(os.environ.get('EXTRA_JSON_B64', '') or '${extraB64}').decode('utf-8'))
except Exception:
    extra_paths = []

data = {}
_, h_out, _ = run(['hostname', '-f'])
data['hostname'] = h_out.strip() or (read_text('/etc/hostname') or 'node1').strip()

# Users + aging
users = {}
for p in pwd.getpwall():
    if p.pw_uid == 0 or p.pw_uid >= 1000 or p.pw_name in ('apache', 'nginx', 'nobody', 'sshd', 'chrony'):
        u = {
            'name': p.pw_name,
            'uid': p.pw_uid,
            'gid': p.pw_gid,
            'home': p.pw_dir,
            'shell': p.pw_shell,
            'comment': p.pw_gecos,
        }
        rc, ch_out, _ = run(['chage', '-l', p.pw_name])
        if rc == 0:
            age = {}
            for line in ch_out.splitlines():
                if ':' not in line: continue
                k, v = [x.strip() for x in line.split(':', 1)]
                if k.startswith('Minimum number') and v.isdigit(): age['min'] = int(v)
                elif k.startswith('Maximum number') and v.isdigit(): age['max'] = int(v)
                elif k.startswith('Number of days of warning') and v.isdigit(): age['warn'] = int(v)
                elif k.startswith('Password inactive') and v.isdigit(): age['inactive'] = int(v)
            if age:
                u['age'] = age
        users[p.pw_name] = u

shadow = read_text('/etc/shadow')
if shadow:
    for line in shadow.splitlines():
        parts = line.split(':')
        if len(parts) >= 2 and parts[0] in users:
            pw = parts[1]
            if pw.startswith('!') or pw.startswith('*'):
                users[parts[0]]['password'] = '!'
data['users'] = users

# Groups
groups = {}
for g in grp.getgrall():
    if g.gr_gid == 0 or g.gr_gid == 10 or g.gr_gid >= 1000 or g.gr_name in ('wheel', 'apache', 'nginx'):
        groups[g.gr_name] = {'name': g.gr_name, 'gid': g.gr_gid, 'members': list(g.gr_mem)}
data['groups'] = groups

# Sudoers
sudoers_d = {}
if os.path.isdir('/etc/sudoers.d'):
    for fn in os.listdir('/etc/sudoers.d'):
        fp = os.path.join('/etc/sudoers.d', fn)
        if os.path.isfile(fp):
            c = read_text(fp)
            if c is not None:
                sudoers_d[fn] = c
data['sudoersD'] = sudoers_d
sudoers_txt = read_text('/etc/sudoers') or ''
data['sudoWheelEnabled'] = bool(re.search(r'^\\s*%wheel\\s+ALL=', sudoers_txt, re.M))

# Filesystem inspection (core paths + lab trees + extraPaths)
candidate_paths = set([
    '/', '/etc', '/etc/fstab', '/etc/hostname', '/etc/hosts', '/etc/motd',
    '/etc/selinux/config', '/etc/ssh/sshd_config', '/etc/chrony.conf',
    '/etc/systemd/journald.conf', '/etc/auto.master', '/etc/login.defs',
    '/etc/default/grub', '/etc/at.allow', '/etc/at.deny', '/etc/cron.allow', '/etc/cron.deny',
    '/var/log/journal', '/var/log/messages', '/var/log/secure', '/.autorelabel',
])
for base in ['/etc/sudoers.d', '/etc/yum.repos.d', '/etc/NetworkManager/system-connections',
             '/etc/systemd/system', '/etc/cron.d', '/etc/auto.master.d', '/root/.ssh', '/etc/ssh/sshd_config.d']:
    if os.path.isdir(base):
        candidate_paths.add(base)
        try:
            for fn in os.listdir(base)[:80]:
                candidate_paths.add(os.path.join(base, fn))
        except Exception:
            pass

for tree, maxdepth in [('/root', 3), ('/srv', 3), ('/mnt', 2), ('/opt', 2), ('/tmp', 2), ('/var/www', 3), ('/usr/local/bin', 2)]:
    if os.path.exists(tree):
        candidate_paths.add(tree)
        for root_dir, dirs, files_list in os.walk(tree):
            rel_depth = root_dir[len(tree):].count(os.sep)
            if rel_depth >= maxdepth:
                dirs[:] = []
            for d in dirs[:60]:
                candidate_paths.add(os.path.join(root_dir, d))
            for fn in files_list[:100]:
                candidate_paths.add(os.path.join(root_dir, fn))
            if len(candidate_paths) > 1500:
                break

if os.path.isdir('/home'):
    for udir in os.listdir('/home')[:30]:
        hp = os.path.join('/home', udir)
        candidate_paths.add(hp)
        ssh_dir = os.path.join(hp, '.ssh')
        if os.path.isdir(ssh_dir):
            candidate_paths.add(ssh_dir)
            for fn in os.listdir(ssh_dir)[:20]:
                candidate_paths.add(os.path.join(ssh_dir, fn))

for ep in extra_paths:
    if isinstance(ep, str) and ep.startswith('/'):
        candidate_paths.add(ep.rstrip('/') or '/')

# Batch ACLs via getfacl if available for relevant paths
acl_map = {}
default_acl_map = {}
non_etc_paths = [p for p in candidate_paths if os.path.exists(p) and (p.startswith('/srv') or p.startswith('/tmp') or p.startswith('/mnt') or p.startswith('/home') or p.startswith('/root') or p in extra_paths)]
if non_etc_paths:
    rc, g_out, _ = run(['getfacl', '-pc'] + non_etc_paths[:200])
    if rc == 0:
        cur_file = None
        for line in g_out.splitlines():
            if line.startswith('# file:'):
                raw_p = line.split(':', 1)[1].strip()
                cur_file = '/' + raw_p.lstrip('/')
            elif cur_file and line and not line.startswith('#'):
                if line.startswith('default:'):
                    rest = line[len('default:'):]
                    parts = rest.split(':')
                    if len(parts) >= 3 and parts[1]:
                        default_acl_map.setdefault(cur_file, {})[f'{parts[0]}:{parts[1]}'] = parts[2][:3]
                else:
                    parts = line.split(':')
                    if len(parts) >= 3 and parts[1]:
                        acl_map.setdefault(cur_file, {})[f'{parts[0]}:{parts[1]}'] = parts[2][:3]

files_out = {}
for p in sorted(candidate_paths):
    try:
        st = os.lstat(p)
    except Exception:
        continue
    ftype = 'link' if stat.S_ISLNK(st.st_mode) else 'dir' if stat.S_ISDIR(st.st_mode) else 'file'
    try:
        owner = pwd.getpwuid(st.st_uid).pw_name
    except Exception:
        owner = str(st.st_uid)
    try:
        group = grp.getgrgid(st.st_gid).gr_name
    except Exception:
        group = str(st.st_gid)
    entry = {
        'type': ftype,
        'owner': owner,
        'group': group,
        'mode': stat.S_IMODE(st.st_mode),
        'hardlinks': st.st_nlink,
    }
    if ftype == 'link':
        try: entry['target'] = os.readlink(p)
        except Exception: pass
    elif ftype == 'file' and st.st_size <= 65536:
        txt = read_text(p)
        if txt is not None:
            entry['content'] = txt
    # SELinux context via getxattr if available
    try:
        ctx = os.getxattr(p, 'security.selinux').decode('utf-8', errors='replace').rstrip('\\x00')
        parts = ctx.split(':')
        if len(parts) >= 3:
            entry['selinux'] = ':'.join(parts[2:])
    except Exception:
        pass
    if p in acl_map:
        entry['acl'] = acl_map[p]
    if p in default_acl_map:
        entry['aclDefault'] = default_acl_map[p]
    files_out[p] = entry
data['files'] = files_out

# Active mounts
mounts = {}
rc, m_out, _ = run(['findmnt', '-rn', '-o', 'TARGET,SOURCE,FSTYPE,OPTIONS'])
if rc == 0:
    for line in m_out.splitlines():
        cols = line.split(None, 3)
        if len(cols) >= 3:
            mounts[cols[0]] = {'source': cols[1], 'fstype': cols[2], 'opts': cols[3] if len(cols) > 3 else ''}
data['activeMounts'] = mounts

# Swap active
swap_devs = set()
rc, sw_out, _ = run(['swapon', '--show=NAME', '--noheadings'])
if rc == 0:
    for line in sw_out.splitlines():
        s = line.strip()
        if s: swap_devs.add(os.path.basename(s))

# Disks & partitions via lsblk -J
disks = []
rc, lb_out, _ = run(['lsblk', '-J', '-b', '-o', 'NAME,TYPE,SIZE,FSTYPE,UUID,LABEL,MOUNTPOINT'])
if rc == 0:
    try:
        j = json.loads(lb_out)
        for blk in j.get('blockdevices', []):
            if blk.get('type') != 'disk': continue
            dname = blk.get('name', '')
            dsize = int(int(blk.get('size') or 0) // (1024 * 1024))
            parts = []
            def walk_kids(node):
                for ch in node.get('children', []) or []:
                    t = ch.get('type')
                    if t == 'part':
                        pname = ch.get('name', '')
                        psize = int(int(ch.get('size') or 0) // (1024 * 1024))
                        fs = ch.get('fstype') or undefined if False else (ch.get('fstype') or None)
                        ptype = 'swap' if fs == 'swap' else ('lvm' if fs == 'LVM2_member' else 'part')
                        parts.append({
                            'disk': dname,
                            'name': pname,
                            'startMiB': 1,
                            'endMiB': max(1, psize),
                            'sizeMiB': psize,
                            'fs': fs,
                            'uuid': ch.get('uuid') or '',
                            'label': ch.get('label') or None,
                            'type': ptype,
                            'mountedAt': ch.get('mountpoint') or None,
                            'swapOn': pname in swap_devs or ('/dev/' + pname) in swap_devs,
                        })
                    walk_kids(ch)
            walk_kids(blk)
            disks.append({'name': dname, 'sizeMiB': dsize, 'table': 'gpt', 'parts': parts})
    except Exception:
        pass
data['disks'] = disks

# LVM (vgs / pvs / lvs)
vgs = {}
rc, vg_out, _ = run(['vgs', '--noheadings', '--units', 'm', '--nosuffix', '-o', 'vg_name,vg_extent_size,vg_free', '--separator', '|'])
if rc == 0:
    for line in vg_out.splitlines():
        cols = [c.strip() for c in line.split('|')]
        if len(cols) >= 3 and cols[0]:
            vgs[cols[0]] = {
                'pvs': [],
                'peSizeMiB': int(float(cols[1] or 4)),
                'freeMiB': int(float(cols[2] or 0)),
                'lvs': [],
            }
rc, pv_out, _ = run(['pvs', '--noheadings', '-o', 'pv_name,vg_name', '--separator', '|'])
if rc == 0:
    for line in pv_out.splitlines():
        cols = [c.strip() for c in line.split('|')]
        if len(cols) >= 2 and cols[1] in vgs:
            vgs[cols[1]]['pvs'].append(cols[0])
rc, lv_out, _ = run(['lvs', '--noheadings', '--units', 'm', '--nosuffix', '-o', 'vg_name,lv_name,lv_size,lv_path', '--separator', '|'])
if rc == 0:
    for line in lv_out.splitlines():
        cols = [c.strip() for c in line.split('|')]
        if len(cols) >= 4 and cols[0] in vgs:
            vg_n, lv_n, sz_s, lv_path = cols[0], cols[1], cols[2], cols[3]
            fs, uuid, label = None, '', None
            rc2, blk_out, _ = run(['blkid', '-o', 'export', lv_path])
            if rc2 == 0:
                for bl in blk_out.splitlines():
                    if bl.startswith('TYPE='): fs = bl[5:]
                    elif bl.startswith('UUID='): uuid = bl[5:]
                    elif bl.startswith('LABEL='): label = bl[6:]
            mounted_at = None
            mapper_path = f'/dev/mapper/{vg_n.replace("-", "--")}-{lv_n.replace("-", "--")}'
            for mp, mv in mounts.items():
                if mv['source'] in (lv_path, mapper_path, f'/dev/{vg_n}/{lv_n}'):
                    mounted_at = mp
                    break
            vgs[vg_n]['lvs'].append({
                'name': lv_n,
                'vg': vg_n,
                'sizeMiB': int(float(sz_s or 0)),
                'fs': fs,
                'uuid': uuid,
                'label': label,
                'mountedAt': mounted_at,
            })
data['vgs'] = vgs

# Services & timers
services = {}
timers = {}
rc, uf_out, _ = run(['systemctl', 'list-unit-files', '--type=service,timer', '--no-legend', '--no-pager'])
if rc == 0:
    for line in uf_out.splitlines():
        cols = line.split()
        if len(cols) >= 2:
            unit, state = cols[0], cols[1]
            if unit.endswith('.service'):
                name = unit[:-8]
                services[name] = {'enabled': state == 'enabled', 'active': False, 'masked': state == 'masked'}
            elif unit.endswith('.timer'):
                name = unit[:-6]
                timers[name] = {'enabled': state == 'enabled', 'active': False}
rc, act_out, _ = run(['systemctl', 'list-units', '--type=service,timer', '--all', '--no-legend', '--no-pager'])
if rc == 0:
    for line in act_out.splitlines():
        line = line.lstrip('* ')
        cols = line.split()
        if len(cols) >= 4:
            unit, active_state = cols[0], cols[2]
            if unit.endswith('.service'):
                name = unit[:-8]
                services.setdefault(name, {'enabled': False, 'active': False, 'masked': False})['active'] = (active_state == 'active')
            elif unit.endswith('.timer'):
                name = unit[:-6]
                timers.setdefault(name, {'enabled': False, 'active': False})['active'] = (active_state == 'active')
data['services'] = services
data['timers'] = timers

rc, def_t, _ = run(['systemctl', 'get-default'])
data['defaultTarget'] = def_t.strip() or 'multi-user.target'
jconf = read_text('/etc/systemd/journald.conf') or ''
data['journalPersistent'] = os.path.isdir('/var/log/journal') and bool(re.search(r'^\\s*Storage\\s*=\\s*persistent', jconf, re.M))

# NetworkManager connections
conns = {}
rc, nm_out, _ = run(['nmcli', '-t', '-f', 'NAME,DEVICE,ACTIVE', 'con', 'show'])
if rc == 0:
    for line in nm_out.splitlines():
        parts = line.split(':')
        if not parts[0]: continue
        cid = parts[0]
        dev = parts[1] if len(parts) > 1 else ''
        active = (parts[2] == 'yes') if len(parts) > 2 else False
        rc2, det, _ = run(['nmcli', '-t', '-f', 'connection.interface-name,connection.autoconnect,ipv4.method,ipv4.addresses,ipv4.gateway,ipv4.dns,ipv6.method,ipv6.addresses,ipv6.gateway,ipv6.dns', 'con', 'show', cid])
        props = {}
        if rc2 == 0:
            for dl in det.splitlines():
                if ':' in dl:
                    k, v = dl.split(':', 1)
                    props[k.strip()] = v.strip()
        iface = props.get('connection.interface-name') or dev or cid
        v4_addr, v4_pfx = None, None
        if props.get('ipv4.addresses'):
            first = props['ipv4.addresses'].split(',')[0].strip()
            if '/' in first:
                v4_addr, pfx = first.split('/', 1)
                if pfx.isdigit(): v4_pfx = int(pfx)
        v6_addr, v6_pfx = None, None
        if props.get('ipv6.addresses'):
            first6 = props['ipv6.addresses'].split(',')[0].strip()
            if '/' in first6:
                v6_addr, pfx6 = first6.split('/', 1)
                if pfx6.isdigit(): v6_pfx = int(pfx6)
        conns[iface or cid] = {
            'id': cid,
            'iface': iface,
            'type': 'ethernet',
            'ipv4': {
                'method': props.get('ipv4.method') or 'auto',
                'addr': v4_addr,
                'prefix': v4_pfx,
                'gw': props.get('ipv4.gateway') or None,
                'dns': [x.strip() for x in (props.get('ipv4.dns') or '').split(',') if x.strip()],
            },
            'ipv6': {
                'method': props.get('ipv6.method') or 'auto',
                'addr': v6_addr,
                'prefix': v6_pfx,
                'gw': props.get('ipv6.gateway') or None,
                'dns': [x.strip() for x in (props.get('ipv6.dns') or '').split(',') if x.strip()],
            },
            'autoconnect': props.get('connection.autoconnect', 'yes') == 'yes',
            'active': active,
        }
data['conns'] = conns

# SSH authorized_keys & sshdConfig
ak = {}
for uname, uobj in users.items():
    ak_path = os.path.join(uobj['home'], '.ssh', 'authorized_keys')
    txt = read_text(ak_path)
    if txt:
        ak[uname] = [l.strip() for l in txt.splitlines() if l.strip() and not l.strip().startswith('#')]
data['sshAuthorizedKeys'] = ak

# Firewall
fw = {'defaultZone': 'public', 'activeZones': ['public'], 'zones': {}, 'runtimeZones': {}}
rc, dz, _ = run(['firewall-cmd', '--get-default-zone'])
if rc == 0 and dz.strip():
    fw['defaultZone'] = dz.strip()
for perm_flag, target_key in [(False, 'runtimeZones'), (True, 'zones')]:
    cmd = ['firewall-cmd'] + (['--permanent'] if perm_flag else []) + ['--zone', fw['defaultZone'], '--list-all']
    rc, z_out, _ = run(cmd)
    z_obj = {'services': [], 'ports': [], 'richRules': []}
    if rc == 0:
        for line in z_out.splitlines():
            ls = line.strip()
            if ls.startswith('services:'): z_obj['services'] = ls[9:].split()
            elif ls.startswith('ports:'): z_obj['ports'] = ls[6:].split()
            elif ls.startswith('rich rules:'): pass
            elif ls.startswith('rule '): z_obj['richRules'].append(ls)
    fw[target_key][fw['defaultZone']] = z_obj
data['firewall'] = fw

# SELinux
selinux = {'runtime': 'Enforcing', 'config': 'enforcing', 'booleans': {}, 'fcontextRules': [], 'ports': []}
rc, enf, _ = run(['getenforce'])
if rc == 0 and enf.strip() in ('Enforcing', 'Permissive'):
    selinux['runtime'] = enf.strip()
scfg = read_text('/etc/selinux/config') or ''
m = re.search(r'^\\s*SELINUX\\s*=\\s*(enforcing|permissive|disabled)', scfg, re.M)
if m: selinux['config'] = m.group(1)
rc, sb_out, _ = run(['getsebool', '-a'])
if rc == 0:
    for line in sb_out.splitlines():
        if '-->' in line:
            k, v = [x.strip() for x in line.split('-->', 1)]
            val = (v == 'on')
            selinux['booleans'][k] = {'runtime': val, 'permanent': val}
rc, sb_p, _ = run(['semanage', 'boolean', '-l', '-C', '-n'])
if rc == 0:
    for line in sb_p.splitlines():
        cols = line.split()
        if cols and cols[0] in selinux['booleans']:
            selinux['booleans'][cols[0]]['permanent'] = ('(on' in line)
rc, fc_out, _ = run(['semanage', 'fcontext', '-l', '-C', '-n'])
if rc == 0:
    for line in fc_out.splitlines():
        cols = line.split()
        if len(cols) >= 4 and ':' in cols[-1]:
            ctx_parts = cols[-1].split(':')
            t = ctx_parts[2] if len(ctx_parts) >= 3 else cols[-1]
            selinux['fcontextRules'].append({'pattern': cols[0], 'type': t})
rc, sp_out, _ = run(['semanage', 'port', '-l', '-C', '-n'])
if rc == 0:
    for line in sp_out.splitlines():
        cols = line.split()
        if len(cols) >= 3:
            ptype, proto = cols[0], cols[1]
            for pr in cols[2:]:
                pr = pr.rstrip(',')
                if pr.isdigit():
                    selinux['ports'].append({'port': int(pr), 'proto': proto, 'type': ptype})
data['selinux'] = selinux

# Packages & repos
rc, rpm_out, _ = run(['rpm', '-qa', '--qf', '%{NAME}\\n'])
data['installed'] = rpm_out.splitlines() if rc == 0 else []
repos = {}
if os.path.isdir('/etc/yum.repos.d'):
    for fn in os.listdir('/etc/yum.repos.d'):
        if not fn.endswith('.repo'): continue
        txt = read_text(os.path.join('/etc/yum.repos.d', fn)) or ''
        cur_id = None
        for line in txt.splitlines():
            ls = line.strip()
            if ls.startswith('[') and ls.endswith(']'):
                cur_id = ls[1:-1]
                repos[cur_id] = {'baseurl': '', 'enabled': True, 'gpgcheck': True}
            elif cur_id and '=' in ls and not ls.startswith('#'):
                k, v = [x.strip() for x in ls.split('=', 1)]
                if k == 'baseurl': repos[cur_id]['baseurl'] = v
                elif k == 'enabled': repos[cur_id]['enabled'] = v in ('1', 'true', 'yes')
                elif k == 'gpgcheck': repos[cur_id]['gpgcheck'] = v in ('1', 'true', 'yes')
                elif k == 'gpgkey': repos[cur_id]['gpgkey'] = v
data['repos'] = repos

# Tuned & kernel args & scheduling
rc, tu_out, _ = run(['tuned-adm', 'active'])
if rc == 0 and ':' in tu_out:
    data['tunedProfile'] = tu_out.split(':', 1)[1].strip()
rc, gr_out, _ = run(['grubby', '--info=DEFAULT'])
if rc == 0:
    for line in gr_out.splitlines():
        if line.startswith('args='):
            args_str = line[5:].strip().strip('"')
            data['kernelArgs'] = args_str.split()
            break
crontabs = {}
for uname in list(users.keys())[:25]:
    rc, cr_out, _ = run(['crontab', '-u', uname, '-l'])
    if rc == 0 and cr_out.strip():
        crontabs[uname] = cr_out
data['crontabs'] = crontabs
rc, at_out, _ = run(['atq'])
at_q = []
if rc == 0:
    for line in at_out.splitlines():
        cols = line.split()
        if cols and cols[0].isdigit():
            rc2, job_out, _ = run(['at', '-c', cols[0]])
            at_q.append({'id': int(cols[0]), 'cmd': job_out[-400:] if rc2 == 0 else line})
data['atQueue'] = at_q
data['atAllow'] = os.path.exists('/etc/at.allow')
data['atDeny'] = os.path.exists('/etc/at.deny')
data['cronAllow'] = os.path.exists('/etc/cron.allow')
data['cronDeny'] = os.path.exists('/etc/cron.deny')
data['autorelabel'] = os.path.exists('/.autorelabel')

print(json.dumps(data))
PY
`;
}

/** Build provisioning bash script from safe setup ops */
function buildProvisionScript(ops = []) {
  const lines = ['set -e'];
  for (const op of ops) {
    if (!op || typeof op !== 'object') continue;
    if (op.kind === 'group') {
      const g = shellQuote(op.name);
      const gidFlag = op.gid ? `-g ${Number(op.gid)}` : '';
      lines.push(`getent group ${g} >/dev/null || groupadd ${gidFlag} ${g}`);
    } else if (op.kind === 'user') {
      const u = shellQuote(op.name);
      const uidFlag = op.uid ? `-u ${Number(op.uid)}` : '';
      const shellFlag = op.shell ? `-s ${shellQuote(op.shell)}` : '';
      lines.push(`id ${u} >/dev/null 2>&1 || useradd -m ${uidFlag} ${shellFlag} ${u}`);
    } else if (op.kind === 'mkdir') {
      const p = shellQuote(op.path);
      lines.push(`mkdir -p ${p}`);
      if (op.mode != null) lines.push(`chmod ${Number(op.mode).toString(8)} ${p}`);
      if (op.owner || op.group) lines.push(`chown ${shellQuote(`${op.owner || 'root'}:${op.group || 'root'}`)} ${p}`);
    } else if (op.kind === 'file') {
      const p = shellQuote(op.path);
      const b64 = Buffer.from(String(op.content ?? ''), 'utf8').toString('base64');
      lines.push(`mkdir -p "$(dirname ${p})"`);
      lines.push(`printf '%s' ${shellQuote(b64)} | base64 -d > ${p}`);
      if (op.mode != null) lines.push(`chmod ${Number(op.mode).toString(8)} ${p}`);
      if (op.owner || op.group) lines.push(`chown ${shellQuote(`${op.owner || 'root'}:${op.group || 'root'}`)} ${p}`);
    }
  }
  return lines.join('\n');
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk.toString('utf8');
      if (body.length > 2 * 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body.trim()) return resolve({});
      try { resolve(JSON.parse(body)); }
      catch { reject(new Error('Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Bridge-Token');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

export async function handleBridgeRequest(req, res) {
    setCors(res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (BRIDGE_TOKEN && req.headers['x-bridge-token'] !== BRIDGE_TOKEN) {
      return sendJson(res, 401, { ok: false, error: 'Invalid or missing X-Bridge-Token' });
    }

    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);

    try {
      if (req.method === 'GET' && url.pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          sshBin: SSH_BIN,
          pid: process.pid,
          platform: process.platform,
          activeSessions: sessions.size,
          version: '1.0.0',
        });
      }

      if (req.method !== 'POST') {
        return sendJson(res, 404, { ok: false, error: 'Not found' });
      }

      const body = await readJsonBody(req);
      const node = body.node;

      if (url.pathname === '/api/test') {
        const probeCmd = 'printf "%s\\n%s\\n%s\\n%s\\n" "$(hostname -f 2>/dev/null || hostname)" "$(whoami)" "$(cat /etc/redhat-release 2>/dev/null || uname -sr)" "$(uname -r)"';
        let resSsh = await runSshOnce(node, probeCmd, { timeoutMs: 12000 });
        let suggestedJumpViaExec = false;

        // If ProxyJump failed and a jumpHost is set, automatically try chained SSH (jump host's own keys)
        if (resSsh.code !== 0 && node?.jumpHost && String(node.jumpHost).trim() && !node.jumpViaExec) {
          const chainedRes = await runSshOnce({ ...node, jumpViaExec: true }, probeCmd, { timeoutMs: 12000 }).catch(() => null);
          if (chainedRes && chainedRes.code === 0) {
            resSsh = chainedRes;
            suggestedJumpViaExec = true;
          }
        }

        if (resSsh.code !== 0) {
          const errText = resSsh.stderr.trim() || `SSH exited with code ${resSsh.code}`;
          const needsPassword = /permission denied|authentication failed|password/i.test(errText);
          return sendJson(res, 200, { ok: false, needsPassword, error: errText });
        }
        const [hostname = '', user = '', osName = '', kernel = ''] = resSsh.stdout.trim().split('\n');
        return sendJson(res, 200, { ok: true, hostname, user, os: osName, kernel, suggestedJumpViaExec });
      }

      if (url.pathname === '/api/setup-key') {
        const result = await setupSshKey(node);
        return sendJson(res, 200, result);
      }

      if (url.pathname === '/api/write-ssh-config') {
        const cfgPath = writeManagedSshConfig(Array.isArray(body.nodes) ? body.nodes : []);
        return sendJson(res, 200, { ok: true, path: cfgPath });
      }

      if (url.pathname === '/api/exec') {
        const { sessionId = 'default', command = '' } = body;
        const { key, session } = getOrCreateSession(sessionId, node);
        if (session.busy) {
          return sendJson(res, 409, { ok: false, error: 'Shell is busy with another command (press Ctrl+C or Reset)' });
        }

        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        const emit = (obj) => { if (!res.writableEnded) res.write(JSON.stringify(obj) + '\n'); };

        const marker = `__RHCSA_DONE_${crypto.randomBytes(6).toString('hex')}__`;
        session.busy = true;

        const cmdB64 = Buffer.from(String(command), 'utf8').toString('base64');
        const wrapped = [
          `eval "$(printf '%s' ${shellQuote(cmdB64)} | base64 -d)"`,
          '__rhcsa_rc=$?',
          `printf '\\n${marker}:%s:%s:%s:%s\\n' "$__rhcsa_rc" "$(whoami)" "$(hostname -s)" "$PWD"`,
        ].join('\n');

        let settled = false;
        const finish = () => {
          if (!settled) {
            settled = true;
            if (!res.writableEnded) res.end();
          }
        };

        session.currentRun = {
          marker,
          onOut: (text) => emit({ type: 'out', text }),
          onErr: (text) => emit({ type: 'err', text }),
          onDone: (info) => { emit({ type: 'done', ...info }); finish(); },
          onClose: (reason) => { emit({ type: 'err', text: `\n${reason}` }); emit({ type: 'done', exitCode: 1, user: session.user, host: session.host, cwd: session.cwd }); finish(); },
        };

        req.on('close', () => {
          if (!settled && session.currentRun?.marker === marker) {
            destroySession(key);
          }
        });

        session.child.stdin.write(wrapped + '\n');
        return;
      }

      if (url.pathname === '/api/interrupt') {
        const { sessionId = 'default' } = body;
        const key = `${sessionId}:${node?.id || 'node1'}`;
        destroySession(key);
        return sendJson(res, 200, { ok: true });
      }

      if (url.pathname === '/api/reset') {
        const { sessionId = 'default' } = body;
        const key = `${sessionId}:${node?.id || 'node1'}`;
        destroySession(key);
        return sendJson(res, 200, { ok: true });
      }

      if (url.pathname === '/api/file/read') {
        const data = await readRemoteFile(node, body.path);
        return sendJson(res, 200, { ok: true, ...data });
      }

      if (url.pathname === '/api/file/write') {
        await writeRemoteFile(node, body.path, String(body.content ?? ''));
        return sendJson(res, 200, { ok: true });
      }

      if (url.pathname === '/api/inspect') {
        const script = buildInspectScript(Array.isArray(body.extraPaths) ? body.extraPaths : []);
        const remoteCmd = node.useSudo ? 'sudo -n bash -s' : 'bash -s';
        const resSsh = await runSshOnce(node, remoteCmd, { stdinData: script, timeoutMs: 25000 });
        if (resSsh.code !== 0 || !resSsh.stdout.trim()) {
          return sendJson(res, 500, { ok: false, error: resSsh.stderr.trim() || `Inspect failed (exit ${resSsh.code})` });
        }
        const snapshot = JSON.parse(resSsh.stdout.trim());
        return sendJson(res, 200, { ok: true, snapshot });
      }

      if (url.pathname === '/api/provision') {
        const script = buildProvisionScript(Array.isArray(body.ops) ? body.ops : []);
        const remoteCmd = node.useSudo ? 'sudo -n bash -s' : 'bash -s';
        const resSsh = await runSshOnce(node, remoteCmd, { stdinData: script, timeoutMs: 20000 });
        if (resSsh.code !== 0) {
          return sendJson(res, 500, { ok: false, error: resSsh.stderr.trim() || `Provision failed (exit ${resSsh.code})` });
        }
        return sendJson(res, 200, { ok: true });
      }

      if (url.pathname === '/api/reboot') {
        const key = `${body.sessionId || 'default'}:${node.id || 'node1'}`;
        destroySession(key);
        const cmd = node.useSudo ? 'sudo -n systemctl reboot' : 'systemctl reboot';
        await runSshOnce(node, cmd, { timeoutMs: 8000 }).catch(() => null);

        // Wait for VM to go down briefly, then poll until SSH responds
        await new Promise(r => setTimeout(r, 4000));
        const deadline = Date.now() + 90000;
        let online = false;
        while (Date.now() < deadline) {
          const probe = await runSshOnce(node, 'echo __UP__', { timeoutMs: 4000 }).catch(() => null);
          if (probe && probe.code === 0 && probe.stdout.includes('__UP__')) {
            online = true;
            break;
          }
          await new Promise(r => setTimeout(r, 2500));
        }
        if (!online) {
          return sendJson(res, 504, { ok: false, error: 'VM did not come back over SSH within 90s' });
        }
        return sendJson(res, 200, { ok: true });
      }

      return sendJson(res, 404, { ok: false, error: `Unknown endpoint ${url.pathname}` });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
}

export function createBridgeServer() {
  return http.createServer(handleBridgeRequest);
}

// Start server only when executed directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  const server = createBridgeServer();
  server.listen(PORT, HOST, () => {
    console.log(`RHCSA Forge SSH VM Bridge listening on http://${HOST}:${PORT}`);
    console.log(`Using SSH binary: ${SSH_BIN}`);
    if (BRIDGE_TOKEN) console.log('Auth token enforcement enabled (RHCSA_BRIDGE_TOKEN)');
  });
}
