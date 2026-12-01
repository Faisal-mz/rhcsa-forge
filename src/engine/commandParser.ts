// ============================================================
// RHCSA Forge — Flexible Command Parser & RHEL 10 Executor
// Normalizes flags (short/long/combined), strips sudo, supports
// pipes, redirects, && and ; chains. Mutates the RhelVM state.
// ============================================================
import type { RhelVM, VFile, Partition, LogicalVolume, VolumeGroup } from './virtualSystem';
import { resolvePath, writeFile, parentOf, basename, getFile, modeString, parseFstab, ensureParents, findBlockDev, findBlockByMount, totalVgSize, allBlockList } from './virtualSystem';
import { MAN_PAGES } from '../data/manPages';

export interface ExecCtx { cwd: string; user: string; env: Record<string, string>; }
export interface ExecResult {
  stdout: string[]; stderr: string[]; code: number;
  editor?: string | null; cleared?: boolean; rebooted?: boolean;
}
export interface IO {
  stdout: string[]; stderr: string[]; exit: number; stdin: string[]; noFinalNewline?: boolean;
  out(...l: (string | undefined)[]): void;
  err(...l: (string | undefined)[]): void;
  code(c: number): void;
}
export const DUMMY_RESULT: ExecResult = { stdout: [], stderr: [], code: 0 };

export function makeIO(stdin: string[]): IO {
  const io: IO = {
    stdout: [], stderr: [], exit: 0, stdin, noFinalNewline: false,
    out(...l) { io.stdout.push(...(l.filter(x => x !== undefined) as string[])); },
    err(...l) { io.stderr.push(...(l.filter(x => x !== undefined) as string[])); },
    code(c) { io.exit = c; },
  };
  return io;
}

export function emptyCtx(user = 'root'): ExecCtx {
  const home = user === 'root' ? '/root' : `/home/${user}`;
  return { cwd: home, user, env: { USER: user, HOME: home, SHELL: '/bin/bash', HOSTNAME: '', PWD: home } };
}

// ---------------- tokenization ----------------
function tokenize(line: string): string[] {
  const toks: string[] = [];
  let cur = '', q: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === q) q = null; else cur += c; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === ' ' || c === '\t') { if (cur) { toks.push(cur); cur = ''; } continue; }
    cur += c;
  }
  if (cur) toks.push(cur);
  return toks;
}

// split top-level on && / ; (NOT on | — pipes are handled per-segment by parseSegment)
type ChainOp = '&&' | '||' | ';';
function splitChain(line: string): { op: ChainOp | null; seg: string }[] {
  const segs: { op: ChainOp | null; seg: string }[] = [];
  let cur = '', q: string | null = null, lastOp: ChainOp | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '|' && line[i + 1] === '|') { segs.push({ op: lastOp, seg: cur }); lastOp = '||'; cur = ''; i++; continue; }
    if (c === '&' && line[i + 1] === '&') { segs.push({ op: lastOp, seg: cur }); lastOp = '&&'; cur = ''; i++; continue; }
    if (c === ';') { segs.push({ op: lastOp, seg: cur }); lastOp = ';'; cur = ''; continue; }
    cur += c;
  }
  segs.push({ op: lastOp, seg: cur });
  return segs.filter(s => s.seg.trim().length > 0);
}

// per-segment: split pipes and redirections
interface Redirect { mode: '>' | '>>'; target: string; stream: 'out' | 'err' | 'both'; }
function parseSegment(seg: string): { parts: string[][]; redirects: Redirect[][] } {
  const pipeParts = splitPipe(seg);
  const redirects: Redirect[][] = pipeParts.map(() => []);
  const parts: string[][] = [];
  pipeParts.forEach((p, i) => {
    const toks: string[] = [];
    for (let j = 0; j < p.length; j++) {
      const t = p[j];
      if (t === '>' || t === '1>') { redirects[i].push({ mode: '>', target: p[++j] ?? '', stream: 'out' }); continue; }
      if (t === '>>' || t === '1>>') { redirects[i].push({ mode: '>>', target: p[++j] ?? '', stream: 'out' }); continue; }
      if (t === '2>') { redirects[i].push({ mode: '>', target: p[++j] ?? '', stream: 'err' }); continue; }
      if (t === '2>>') { redirects[i].push({ mode: '>>', target: p[++j] ?? '', stream: 'err' }); continue; }
      if (t === '&>' || t === '>&') { redirects[i].push({ mode: '>', target: p[++j] ?? '', stream: 'both' }); continue; }
      if (t === '2>&1') { redirects[i].push({ mode: '>', target: '__merge__', stream: 'both' }); continue; }
      toks.push(t);
    }
    parts.push(toks);
  });
  return { parts, redirects };
}
function splitPipe(seg: string): string[][] {
  const out: string[][] = []; let cur: string[] = [];
  for (const t of tokenize(seg)) { if (t === '|') { out.push(cur); cur = []; } else cur.push(t); }
  out.push(cur); return out;
}

// ---------------- flag parsing ----------------
interface FlagSpec { arg?: boolean; long?: string; }
function parseFlags(args: string[], spec: Record<string, FlagSpec>, extraLong: Record<string, string> = {}): { f: Record<string, string | true>; pos: string[] } {
  const longMap: Record<string, string> = {};
  for (const [k, v] of Object.entries(spec)) if (v.long) longMap[v.long] = k;
  Object.assign(longMap, extraLong);
  const f: Record<string, string | true> = {}; const pos: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const key = a.split('=')[0];
      const short = longMap[key];
      if (!short) { f[key] = args[i].includes('=') ? a.split('=').slice(1).join('=') : true; continue; }
      if (args[i].includes('=')) { f[short] = a.split('=').slice(1).join('='); continue; }
      if (spec[short]?.arg) f[short] = args[++i] ?? ''; else f[short] = true;
      continue;
    }
    if (a.startsWith('-') && a.length > 2 && a !== '--') {
      // combined short flags: only expand if none of the chars take args
      const chars = a.slice(1).split('');
      const argChars = chars.filter(c => spec[c]?.arg);
      if (argChars.length === 0) { chars.forEach(c => { if (spec[c]) f[c] = true; else f[c] = true; }); continue; }
      // handle char-by-char (e.g. -fv archive.tar)
      let rest = a.slice(1);
      while (rest.length) {
        const c = rest[0];
        if (spec[c]?.arg) { const val = rest.length > 1 ? rest.slice(1) : args[++i] ?? ''; f[c] = val; rest = ''; }
        else { f[c] = true; rest = rest.slice(1); }
      }
      continue;
    }
    if (a.startsWith('-') && a.length === 2 && spec[a[1]]) {
      if (spec[a[1]].arg) f[a[1]] = args[++i] ?? ''; else f[a[1]] = true;
      continue;
    }
    pos.push(a);
  }
  return { f, pos };
}

const F = (s: Record<string, FlagSpec>) => s;
const SPECS = {
  useradd: F({ m: { long: '--create-home' }, u: { arg: true, long: '--uid' }, g: { arg: true, long: '--gid' }, G: { arg: true, long: '--groups' }, s: { arg: true, long: '--shell' }, c: { arg: true, long: '--comment' }, r: { long: '--system' }, d: { arg: true, long: '--home' } }),
  usermod: F({ u: { arg: true, long: '--uid' }, g: { arg: true, long: '--gid' }, G: { arg: true, long: '--groups' }, s: { arg: true, long: '--shell' }, c: { arg: true, long: '--comment' }, a: { long: '--append' }, L: { long: '--lock' }, U: { long: '--unlock' }, d: { arg: true, long: '--home' }, m: { long: '--move-home' }, l: { arg: true, long: '--login' } }),
  userdel: F({ r: { long: '--remove' } }),
  groupadd: F({ g: { arg: true, long: '--gid' } }),
  groupmod: F({ g: { arg: true, long: '--gid' }, n: { arg: true, long: '--new-name' } }),
  chage: F({ l: { long: '--list' }, m: { arg: true, long: '--mindays' }, M: { arg: true, long: '--maxdays' }, W: { arg: true, long: '--warndays' }, d: { arg: true, long: '--lastday' }, E: { arg: true, long: '--expiredate' }, I: { arg: true, long: '--inactive' } }),
  chmod: F({ R: { long: '--recursive' } }),
  chown: F({ R: { long: '--recursive' } }),
  chgrp: F({ R: { long: '--recursive' } }),
  cp: F({ a: { long: '--archive' }, r: { long: '--recursive' }, R: {}, p: { long: '--preserve' }, i: {}, f: {} }),
  rm: F({ r: { long: '--recursive' }, R: {}, f: { long: '--force' } }),
  ln: F({ s: { long: '--symbolic' }, f: {} }),
  ls: F({ l: { long: '--all' }, a: { long: '--all' }, A: {}, Z: { long: '--context' }, d: { long: '--directory' }, R: { long: '--recursive' }, h: {}, i: {} }),
  grep: F({ i: { long: '--ignore-case' }, v: { long: '--invert-match' }, r: { long: '--recursive' }, R: {}, E: { long: '--extended-regexp' }, n: { long: '--line-number' }, c: { long: '--count' }, q: { long: '--quiet' }, w: { long: '--word-regexp' }, F: { long: '--fixed-strings' }, A: { arg: true }, B: { arg: true } }),
  tar: F({ c: {}, x: {}, t: {}, z: {}, j: {}, J: {}, v: {}, f: { arg: true }, C: { arg: true }, p: {} }),
  head: F({ n: { arg: true, long: '--lines' } }),
  tail: F({ n: { arg: true, long: '--lines' }, f: {} }),
  wc: F({ l: { long: '--lines' }, w: { long: '--words' }, c: { long: '--bytes' } }),
  ps: F({ e: {}, f: {}, a: {}, u: {}, x: {}, Z: {} }),
  kill: F({ '9': {}, s: { arg: true } }),
  nice: F({ n: { arg: true, long: '--adjustment' } }),
  crontab: F({ e: { long: '--edit' }, l: { long: '--list' }, r: { long: '--remove' }, u: { arg: true, long: '--user' } }),
  passwd: F({ S: { long: '--status' }, l: { long: '--lock' }, u: { long: '--unlock' }, d: {} }),
  setfacl: F({ m: { arg: true, long: '--modify' }, x: { arg: true, long: '--remove' }, b: { long: '--remove-all' }, d: { long: '--default' }, R: { long: '--recursive' }, k: {} }),
  mkdir: F({ p: { long: '--parents' } }),
  rmdir: F({ p: {} }),
  cat: F({ n: {} }),
  mkfs: F({ t: { arg: true, long: '--type' }, L: { arg: true } }),
  mount: F({ a: { long: '--all' }, t: { arg: true, long: '--types' }, o: { arg: true, long: '--options' }, r: {}, remount: {} }),
  lvcreate: F({ L: { arg: true, long: '--size' }, l: { arg: true, long: '--extents' }, n: { arg: true, long: '--name' }, y: {} }),
  lvextend: F({ r: { long: '--resizefs' }, L: { arg: true, long: '--size' }, l: { arg: true, long: '--extents' } }),
  vgcreate: F({ s: { arg: true, long: '--physicalextentsize' }, y: {} }),
  mkswap: F({ L: { arg: true, long: '--label' } }),
  grubby: F({}),
};

// generic first-word synonyms
const CMD_ALIAS: Record<string, string> = { yum: 'dnf', vi: 'vim', gunzip: 'gzip', bunzip2: 'bzip2', unxz: 'xz', ll: 'ls', dir: 'ls', man: 'man', grub2: 'grubby' };

// ---------------- exec entry ----------------
export function execLine(vm: RhelVM, line: string, ctx: ExecCtx): ExecResult {
  const result: ExecResult = { stdout: [], stderr: [], code: 0 };
  // bash expands $(…) / `…` BEFORE tokenizing — do the same on the raw line
  // single-quoted segments are masked first: bash does NOT substitute inside '…'
  const sqMask: string[] = [];
  line = line.replace(/'[^']*'/g, m => { sqMask.push(m); return `\u0000SQ${sqMask.length - 1}\u0000`; });
  line = line.replace(/\$\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g, (_m, inner) => runSubstitution(String(inner), ctx, vm, result));
  line = line.replace(/`([^`]+)`/g, (_m, inner) => runSubstitution(String(inner), ctx, vm, result));
  line = line.replace(/\u0000SQ(\d+)\u0000/g, (_m, i) => sqMask[Number(i)]);
  const chain = splitChain(line.trim());
  let ok = true;
  let lastExit = 0;
  for (const c of chain) {
    if (c.op === '&&' && !ok) continue;
    if (c.op === '||' && ok) continue;
    const { parts, redirects } = parseSegment(c.seg);
    if (!parts.length || !parts[0].length) continue;
    let stdin: string[] = [];
    ok = true;
    let shownOut: string[] = [];
    let shownErr: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      const io = makeIO(stdin);
      runSingle(vm, parts[i], io, ctx, result, lastExit);
      // apply redirects for this pipeline segment
      for (const red of redirects[i]) {
        if (red.target === '__merge__') continue;
        const target = resolvePath(vm, expandTilde(vm, red.target, ctx), ctx.cwd);
        const parent = target === '/' ? '/' : parentOf(target);
        if (!getFile(vm, parent)) {
          io.err(`bash: ${red.target}: No such file or directory`);
          io.code(1);
          ok = false;
          continue;
        }
        const data = red.stream === 'err' ? io.stderr : red.stream === 'both' ? [...io.stdout, ...io.stderr] : io.stdout;
        const prev = red.mode === '>>' ? (getFile(vm, target)?.content ?? '') : '';
        writeFile(vm, target, prev + data.join('\n') + (io.noFinalNewline ? '' : '\n'));
      }
      const redirectedOut = redirects[i].some(r => r.stream !== 'err' && r.target !== '__merge__');
      const redirectedErr = redirects[i].some(r => r.stream === 'err' || r.stream === 'both');
      shownOut = redirectedOut ? [] : io.stdout;
      shownErr = redirectedErr ? [] : io.stderr;
      stdin = io.stdout;
      if (io.exit !== 0) ok = false;
      if (result.editor || result.rebooted) break;
    }
    result.stdout.push(...shownOut);
    result.stderr.push(...shownErr);
    lastExit = ok ? 0 : 1;
    result.code = lastExit;
    if (result.editor || result.rebooted) break;
  }
  ctx.env.USER = ctx.user;
  return result;
}

function runSingle(vm: RhelVM, toks: string[], io: IO, ctx: ExecCtx, result: ExecResult, lastExit = 0): void {
  if (!toks.length) return;
  const first = toks[0];
  // bash-style comments: `# …` lines are no-ops
  if (first.startsWith('#')) return;
  // sudo / su prefix
  let user = ctx.user;
  if (toks[0] === 'sudo') {
    if (user === 'root' || hasSudo(vm, ctx)) { toks = toks.slice(1); user = 'root'; }
    else { io.err(`[sudo] password for ${ctx.user}: `); io.err(`${ctx.user} is not in the sudoers file. This incident has been reported.`); io.code(1); return; }
    if (!toks.length) { user = 'root'; ctx.user = 'root'; return; }
  }
  if (toks[0] === 'su') { doSu(vm, toks.slice(1), io, ctx); return; }
  let cmd = toks[0];
  if (CMD_ALIAS[cmd]) cmd = CMD_ALIAS[cmd];
  const handler = HANDLERS[cmd];
  if (!handler) {
    io.err(`bash: ${toks[0]}: command not found...`); io.code(127); return;
  }
  let args = toks.slice(1);
  // expand env vars, $?, tilde and $(…) command substitution in args
  args = args.map(a => expandTilde(vm, expandVars(a, ctx, vm, lastExit), ctx));
  // glob expansion for path-taking commands (bash expands only when matches exist)
  args = expandGlobs(vm, cmd, args, ctx);
  // pass the real ctx when user is unchanged so cwd/env mutations persist
  const hctx: ExecCtx = user === ctx.user ? ctx : { ...ctx, user };
  handler(vm, args, io, hctx, result);
}

/** Expand $VAR and $? (positional params like $1/$# are left intact). */
function expandVars(a: string, ctx: ExecCtx, vm: RhelVM, lastExit: number): string {
  return a.replace(/\$\?/g, String(lastExit))
    .replace(/\$\{(USER|HOME|SHELL|PATH|PWD|OLDPWD|HOSTNAME|EUID|UID)\}/g, (_m0, v) => v === 'HOSTNAME' ? vm.hostname : ctx.env[v] ?? '')
    .replace(/\$(USER|HOME|SHELL|PATH|PWD|OLDPWD|HOSTNAME|EUID|UID)\b/g, (_m1, v) => v === 'HOSTNAME' ? vm.hostname : ctx.env[v] ?? '')
    // arbitrary exported/set variables; positional params like $1/$# stay intact
    .replace(/\$\{([A-Za-z_]\w*)\}/g, (_m2, v) => ctx.env[v] ?? '')
    .replace(/\$([A-Za-z_]\w*)\b/g, (_m3, v) => ctx.env[v] ?? '');
}

/** Expand ~ and ~user like bash (arg-level). */
function expandTilde(vm: RhelVM, a: string, ctx: ExecCtx): string {
  const home = ctx.env.HOME ?? (ctx.user === 'root' ? '/root' : `/home/${ctx.user}`);
  if (a === '~') return home;
  if (a.startsWith('~/')) return home + a.slice(1);
  const m = a.match(/^~([\w.-]+)(\/.*)?$/);
  if (m && vm.users[m[1]]) return vm.users[m[1]].home + (m[2] ?? '');
  return a;
}

/** Commands whose file arguments get shell glob expansion. */
const GLOB_CMDS = new Set(['ls', 'cat', 'rm', 'cp', 'mv', 'touch', 'mkdir', 'rmdir', 'head', 'tail', 'wc', 'chmod', 'chown', 'stat']);
function expandGlobs(vm: RhelVM, cmd: string, args: string[], ctx: ExecCtx): string[] {
  if (!args.length || !GLOB_CMDS.has(cmd)) return args;
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('-') || !/[*?]/.test(a)) { out.push(a); continue; }
    const slash = a.lastIndexOf('/');
    const dirPart = slash >= 0 ? a.slice(0, slash) : '';
    const pat = slash >= 0 ? a.slice(slash + 1) : a;
    const base = dirPart ? resolvePath(vm, dirPart, ctx.cwd) : ctx.cwd;
    const entries = Object.keys(vm.files).filter(k => parentOf(k) === base).map(k => basename(k));
    const re = new RegExp('^' + pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
    const matches = entries.filter(e => re.test(e)).sort();
    if (matches.length) matches.forEach(m => out.push(dirPart ? dirPart + '/' + m : m));
    else out.push(a);
  }
  return out;
}

function runSubstitution(inner: string, ctx: ExecCtx, vm: RhelVM, result: ExecResult): string {
  const sub = execLine(vm, inner, { ...ctx });
  const out = sub.stdout.join(' ').trim();
  return out.split(/\s+/).slice(0, 4).join(' ');
}

export function hasSudo(vm: RhelVM, ctx: ExecCtx): boolean {
  if (ctx.user === 'root') return true;
  const user = ctx.user;
  const wheelMember = vm.groups['wheel']?.members.includes(user) ?? false;
  if (wheelMember && vm.sudoWheelEnabled) return true;
  const contents = [
    ...Object.values(vm.sudoersD),
    vm.files['/etc/sudoers']?.content ?? '',
    ...Object.entries(vm.files).filter(([k]) => k.startsWith('/etc/sudoers.d/')).map(([, v]) => v.content ?? ''),
  ];
  for (const content of contents) {
    for (const raw of content.split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      if (line.startsWith(user + ' ') || line.startsWith('%' + user + ' ') || (line.startsWith('%wheel') && wheelMember)) return true;
    }
  }
  return false;
}

function doSu(vm: RhelVM, args: string[], io: IO, ctx: ExecCtx): void {
  const target = args.find(a => !a.startsWith('-')) ?? 'root';
  const hasDash = args[0] === '-' || args[0] === '-l';
  if (!vm.users[target]) { io.err(`su: user ${target} does not exist`); io.code(1); return; }
  if (target === 'root' && !vm.rootPasswordSet && !vm.autorelabel) { /* recovery flow allows passwd first */ }
  ctx.user = target;
  ctx.cwd = vm.users[target].home;
  ctx.env.HOME = ctx.cwd; ctx.env.USER = target;
  if (hasDash) io.out(`[simulated] switched to ${target} with login environment`);
  else io.out(`[simulated] switched user to ${target}`);
}

// ---------------- SELinux context helpers ----------------
export function defaultCtxFor(vm: RhelVM, path: string): string {
  for (let i = vm.selinux.fcontextRules.length - 1; i >= 0; i--) {
    const r = vm.selinux.fcontextRules[i];
    try { if (new RegExp('^' + r.pattern + '$').test(path)) return r.type + ':s0'; } catch { /* ignore */ }
  }
  const table: [RegExp, string][] = [
    [/^\/etc\//, 'etc_t'], [/^\/etc$/, 'etc_t'], [/^\/var\/www\//, 'httpd_sys_content_t'],
    [/^\/tmp\//, 'tmp_t'], [/^\/home\/[^/]+(\/|$)/, 'user_home_t'], [/^\/var\/log\//, 'var_log_t'],
    [/^\/var\/lib\//, 'var_lib_t'], [/^\/mnt\//, 'mnt_t'], [/^\/srv\//, 'var_t'],
    [/^\/opt\//, 'usr_t'], [/^\/root\//, 'admin_home_t'], [/^\/usr\//, 'usr_t'],
  ];
  for (const [re, t] of table) if (re.test(path)) return t + ':s0';
  return 'default_t:s0';
}

function setUserFile(vm: RhelVM, path: string, owner: string): void {
  const f = vm.files[path]; if (!f) return;
  f.owner = owner;
  f.group = owner === 'root' ? 'root' : (vm.users[owner]?.gid != null ? Object.values(vm.groups).find(g => g.gid === vm.users[owner].gid)?.name ?? 'root' : 'root');
}

// ============================================================
//  COMMAND HANDLERS
// ============================================================
type Handler = (vm: RhelVM, args: string[], io: IO, ctx: ExecCtx, result: ExecResult) => void;

const HANDLERS: Record<string, Handler> = {
  // ---------- navigation / files ----------
  pwd: (_vm, _a, io, ctx) => io.out(ctx.cwd),
  cd: (vm, args, io, ctx) => {
    const raw = args[0] ?? '';
    const home = ctx.env.HOME ?? (ctx.user === 'root' ? '/root' : `/home/${ctx.user}`);
    let target = raw || home;
    if (target === '-') {
      const old = ctx.env.OLDPWD;
      if (!old) { io.err('bash: cd: OLDPWD not set'); io.code(1); return; }
      ctx.env.OLDPWD = ctx.cwd;
      ctx.cwd = old; ctx.env.PWD = old;
      io.out(old);
      return;
    }
    if (target === '~') target = home;
    else if (target.startsWith('~/')) target = home + target.slice(1);
    else if (target.startsWith('~')) { const m = target.match(/^~([\w.-]+)(\/.*)?$/); if (m && vm.users[m[1]]) target = vm.users[m[1]].home + (m[2] ?? ''); }
    const p = resolvePath(vm, target, ctx.cwd);
    const f = getFile(vm, p);
    if (!f) { io.err(`bash: cd: ${raw || target}: No such file or directory`); io.code(1); return; }
    if (f.type !== 'dir') { io.err(`bash: cd: ${raw || target}: Not a directory`); io.code(1); return; }
    ctx.env.OLDPWD = ctx.cwd;
    ctx.cwd = p;
    ctx.env.PWD = p;
  },
  ls: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.ls);
    const paths = pos.length ? pos : ['.'];
    const lines: string[] = [];
    const inodeOf = (path: string) => { let h = 7; for (const c of path) h = (h * 31 + c.charCodeAt(0)) % 99999989; return h + 131072; };
    for (const raw of paths) {
      const p = resolvePath(vm, raw, ctx.cwd);
      const file = getFile(vm, p);
      if (!file) { io.err(`ls: cannot access '${raw}': No such file or directory`); io.code(2); continue; }
      if (file.type === 'dir' && !f.d) {
        let entries = Object.keys(vm.files).filter(k => parentOf(k) === p && k !== p);
        if (!f.a && !f.A) entries = entries.filter(k => !basename(k).startsWith('.'));
        entries.sort();
        if (f.l || f.Z) {
          lines.push(`total ${entries.length}`);
          for (const e of entries) { const ef = vm.files[e]; lines.push((f.i ? inodeOf(e) + ' ' : '') + lsLine(vm, ef, e, !!f.Z, !!f.h)); }
        } else entries.forEach(e => lines.push(f.i ? `${inodeOf(e)} ${basename(e)}` : basename(e)));
      } else lines.push(f.l || f.Z ? (f.i ? inodeOf(p) + ' ' : '') + lsLine(vm, file, p, !!f.Z, !!f.h) : f.i ? `${inodeOf(p)} ${basename(p)}` : basename(p));
    }
    io.out(...lines);
  },
  cat: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.cat);
    if (!pos.length) { io.err('cat: missing operand'); io.code(1); return; }
    for (const a of pos) {
      const p = resolvePath(vm, a, ctx.cwd);
      const file = getFile(vm, p);
      if (!file) { io.err(`cat: ${a}: No such file or directory`); io.code(1); continue; }
      if (file.type === 'dir') { io.err(`cat: ${a}: Is a directory`); io.code(1); continue; }
      const lines = (file.content ?? '').split('\n').slice(0, -1);
      if (f.n) io.out(...lines.map((l, i) => `${i + 1}\t${l}`));
      else io.out(...lines);
    }
  },
  echo: (vm, args, io, ctx) => {
    let flags = { e: false, n: false };
    let rest = args;
    while (rest.length && /^-(e|n|en|ne|E)$/.test(rest[0])) {
      if (rest[0].includes('e')) flags.e = true;
      if (rest[0].includes('n')) flags.n = true;
      rest = rest.slice(1);
    }
    let text = rest.join(' ');
    if (flags.e) text = text.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
    if (flags.n) { io.out(text); io.noFinalNewline = true; } // caller must NOT add the newline
    else io.out(...text.split('\n'));
  },  touch: (vm, args, io, ctx) => {
    if (!args.length) { io.err('touch: missing file operand'); io.code(1); return; }
    for (const a of args) {
      const p = resolvePath(vm, a, ctx.cwd);
      if (getFile(vm, p)) continue;
      if (!vm.files[parentOf(p)] && p !== '/') { io.err(`touch: cannot touch '${a}': No such file or directory`); io.code(1); continue; }
      const mode = 0o666 & ~vm.umask;
      vm.files[p] = { type: 'file', content: '', owner: ctx.user, group: groupOfUser(vm, ctx.user), mode, selinux: defaultCtxFor(vm, p), hardlinks: 1 };
    }
  },
  mkdir: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.mkdir);
    if (!pos.length) { io.err('mkdir: missing operand'); io.code(1); return; }
    for (const a of pos) {
      const p = resolvePath(vm, a, ctx.cwd);
      const existing = getFile(vm, p);
      if (existing) {
        // POSIX: mkdir -p silently succeeds (exit 0) on an existing directory
        if (existing.type === 'dir' && f.p) continue;
        io.err(`mkdir: cannot create directory '${a}': File exists`); io.code(1); continue;
      }
      if (f.p) { ensureParents(vm, p + '/x'); vm.files[p] = { type: 'dir', owner: ctx.user, group: groupOfUser(vm, ctx.user), mode: 0o777 & ~vm.umask & ~0o011 | 0o011, selinux: defaultCtxFor(vm, p) }; vm.files[p]!.mode = 0o755 & ~vm.umask | 0o111; }
      else if (!vm.files[parentOf(p)]) { io.err(`mkdir: cannot create directory '${a}': No such file or directory`); io.code(1); continue; }
      else vm.files[p] = { type: 'dir', owner: ctx.user, group: groupOfUser(vm, ctx.user), mode: (0o777 & ~vm.umask | 0o111), selinux: defaultCtxFor(vm, p) };
    }
  },
  rm: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.rm);
    for (const a of pos) {
      const p = resolvePath(vm, a, ctx.cwd);
      const file = getFile(vm, p);
      if (!file) { if (!f.f) io.err(`rm: cannot remove '${a}': No such file or directory`); io.code(1); continue; }
      const isDir = file.type === 'dir';
      if (isDir && !f.r && !f.R) { io.err(`rm: cannot remove '${a}': Is a directory`); io.code(1); continue; }
      const keys = Object.keys(vm.files).filter(k => k === p || (isDir && k.startsWith(p + '/')));
      if (keys.some(k => k !== p) && !f.r && !f.R) { io.err(`rm: cannot remove '${a}': Is a directory`); io.code(1); continue; }
      keys.forEach(k => delete vm.files[k]);
    }
  },
  cp: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.cp);
    if (pos.length < 2) { io.err('cp: missing destination file operand'); io.code(1); return; }
    const dst = resolvePath(vm, pos[pos.length - 1], ctx.cwd);
    const dstF = getFile(vm, dst);
    const dstIsDir = dstF?.type === 'dir';
    for (const src of pos.slice(0, -1)) {
      const sp = resolvePath(vm, src, ctx.cwd);
      const sf = getFile(vm, sp);
      if (!sf) { io.err(`cp: cannot stat '${src}': No such file or directory`); io.code(1); continue; }
      if (sf.type === 'dir' && !f.r && !f.R && !f.a) { io.err(`cp: -r not specified; omitting directory '${src}'`); io.code(1); continue; }
      const keys = sf.type === 'dir' && (f.r || f.R || f.a) ? Object.keys(vm.files).filter(k => k === sp || k.startsWith(sp + '/')) : [sp];
      for (const k of keys) {
        const rel = k.slice(sp.length);
        const target = dstIsDir ? (dst === '/' ? rel : dst + rel) : dst;
        if (vm.files[target]?.type === 'dir') { io.err(`cp: cannot overwrite directory '${target}' with non-directory`); io.code(1); continue; }
        // KEY TRAP: cp creates a NEW file → fresh default SELinux context of the target dir
        const file: VFile = { ...vm.files[k], selinux: defaultCtxFor(vm, target), hardlinks: 1 };
        vm.files[target] = file;      }
    }
  },
  mv: (vm, args, io, ctx) => {
    if (args.length < 2) { io.err('mv: missing destination file operand'); io.code(1); return; }
    const dst = resolvePath(vm, args[args.length - 1], ctx.cwd);
    const dstIsDir = vm.files[dst]?.type === 'dir';
    for (const src of args.slice(0, -1)) {
      const sp = resolvePath(vm, src, ctx.cwd);
      const sf = getFile(vm, sp);
      if (!sf) { io.err(`mv: cannot stat '${src}': No such file or directory`); io.code(1); continue; }
      const keys = sf.type === 'dir' ? Object.keys(vm.files).filter(k => k === sp || k.startsWith(sp + '/')) : [sp];
      for (const k of keys) {
        const target = dstIsDir ? dst + k.slice(sp.length) : dst;
        // KEY TRAP: mv MOVES the file → keeps its existing SELinux context
        vm.files[target] = { ...vm.files[k] };
        delete vm.files[k];
      }
    }
  },
  ln: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.ln);
    if (pos.length < 2) { io.err('ln: missing file operand'); io.code(1); return; }
    const target = resolvePath(vm, pos[0], ctx.cwd);
    const link = resolvePath(vm, pos[1], ctx.cwd);
    const tf = getFile(vm, target);
    if (!f.s && !tf) { io.err(`ln: failed to access '${pos[0]}': No such file or directory`); io.code(1); return; }
    if (f.s) vm.files[link] = { type: 'link', target, owner: ctx.user, group: groupOfUser(vm, ctx.user), mode: 0o777, selinux: defaultCtxFor(vm, link), hardlinks: 1 };
    else { const links = (tf!.hardlinks ?? 1) + 1; vm.files[link] = { ...tf!, hardlinks: links }; tf!.hardlinks = links; }
  },
  tee: (vm, args, io, ctx) => {
    if (!args.length) { io.err('tee: missing operand'); io.code(1); return; }
    const p = resolvePath(vm, args[0], ctx.cwd);
    writeFile(vm, p, io.stdin.join('\n') + '\n', { selinux: defaultCtxFor(vm, p) });
    io.out(...io.stdin);
  },
  rmdir: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.rmdir);
    if (!pos.length) { io.err('rmdir: missing operand'); io.code(1); return; }
    for (const a of pos) {
      const p = resolvePath(vm, a, ctx.cwd);
      const file = getFile(vm, p);
      if (!file) { io.err(`rmdir: failed to remove '${a}': No such file or directory`); io.code(1); continue; }
      if (file.type !== 'dir') { io.err(`rmdir: failed to remove '${a}': Not a directory`); io.code(1); continue; }
      if (Object.keys(vm.files).some(k => k !== p && k.startsWith(p + '/'))) { io.err(`rmdir: failed to remove '${a}': Directory not empty`); io.code(1); continue; }
      delete vm.files[p];
      if (f.p) {
        // -p walks up removing empty parents (stops at / or a non-empty dir)
        let q = p;
        for (;;) {
          const par = parentOf(q);
          if (par === '/' || !par) break;
          if (!getFile(vm, par)) break;
          if (Object.keys(vm.files).some(k => k !== par && k.startsWith(par + '/'))) break;
          delete vm.files[par];
          q = par;
        }
      }
    }
  },
  printf: (_vm, args, io) => {
    if (!args.length) { io.err('printf: usage: printf FORMAT [ARGUMENT]...'); io.code(1); return; }
    const fmt = args[0];
    let out = '';
    let ai = 1;
    for (let i = 0; i < fmt.length; i++) {
      const c = fmt[i];
      if (c === '\\' && i + 1 < fmt.length) {
        const n = fmt[i + 1];
        if (n === 'n') out += '\n';
        else if (n === 't') out += '\t';
        else if (n === '\\') out += '\\';
        else out += c + n;
        i++;
      } else if (c === '%' && i + 1 < fmt.length) {
        const n = fmt[i + 1];
        if (n === 's') out += args[ai++] ?? '';
        else if (n === 'd') out += String(parseInt(args[ai++] ?? '0') || 0);
        else if (n === '%') out += '%';
        else out += '%' + n;
        i++;
      } else out += c;
    }
    // printf does NOT append a trailing newline
    const lines = out.split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    io.out(...lines);
  },
  tr: (_vm, args, io) => {
    const setArg = (str: string) => {
      let out2 = '';
      for (let i = 0; i < str.length; i++) {
        if (str[i + 1] === '-' && str[i + 2] !== undefined && str.charCodeAt(i) <= str.charCodeAt(i + 2)) {
          for (let c = str.charCodeAt(i); c <= str.charCodeAt(i + 2); c++) out2 += String.fromCharCode(c);
          i += 2;
        } else out2 += str[i];
      }
      return out2;
    };
    const del = args.includes('-d');
    const sets = args.filter(a => a !== '-d');
    if (!sets.length) { io.err('usage: tr [-c] [-ds] STRING1 [STRING2]'); io.code(2); return; }
    if (del) {
      const dels = new Set(setArg(sets[0]).split(''));
      io.out(...io.stdin.join('\n').split('').filter(ch => !dels.has(ch)).join('').split('\n'));
      return;
    }
    const s1 = setArg(sets[0] ?? '');
    const s2 = setArg(sets[1] ?? '');
    const map: Record<string, string> = {};
    for (let i = 0; i < s1.length; i++) map[s1[i]] = s2[i] ?? s2[s2.length - 1] ?? '';
    io.out(...io.stdin.join('\n').split('').map(ch => map[ch] ?? ch).join('').split('\n'));
  },
  basename: (_vm, args, io) => {
    if (!args[0]) { io.err('basename: missing operand'); io.code(1); return; }
    const b = args[0].replace(/\/+$/, '');
    if (!b) { io.out('/'); return; }
    let name = b.split('/').pop() ?? '/';
    if (args[1] && name.endsWith(args[1])) name = name.slice(0, name.length - args[1].length);
    io.out(name || '/');
  },
  dirname: (_vm, args, io) => {
    if (!args[0]) { io.err('dirname: missing operand'); io.code(1); return; }
    const b = args[0].replace(/\/+$/, '') || '/';
    const i = b.lastIndexOf('/');
    io.out(i <= 0 ? '/' : b.slice(0, i) || '/');
  },
  realpath: (vm, args, io, ctx) => {
    if (!args[0]) { io.err('realpath: missing operand'); io.code(1); return; }
    const p = resolvePath(vm, expandTilde(vm, args[0], ctx), ctx.cwd);
    if (!getFile(vm, p)) { io.err(`realpath: ${args[0]}: No such file or directory`); io.code(1); return; }
    io.out(p);
  },
  env: (vm, _a, io, ctx) => {
    const entries = { ...ctx.env, HOSTNAME: vm.hostname, _: '/usr/bin/env' };
    io.out(...Object.entries(entries).map(([k, v]) => `${k}=${v}`).sort());
  },
  export: (_vm, args, io, ctx) => {
    if (!args.length) { io.out(...Object.entries(ctx.env).map(([k, v]) => `export ${k}="${v}"`).sort()); return; }
    for (const a of args) {
      const m = a.match(/^([A-Za-z_]\w*)=(.*)$/);
      if (m) ctx.env[m[1]] = m[2];
      else if (!/^[A-Za-z_]\w*$/.test(a)) { io.err(`export: \`${a}': not a valid identifier`); io.code(1); }
    }
  },
  true: (_vm, _a, io) => io.code(0),
  false: (_vm, _a, io) => io.code(1),
  type: (_vm, args, io) => {
    const BUILTINS = new Set(['cd', 'pwd', 'echo', 'type', 'true', 'false', 'export', 'history', 'alias', 'source', 'umask']);
    for (const a of args) {
      if (BUILTINS.has(a)) io.out(`${a} is a shell builtin`);
      else if (CMD_ALIAS[a]) io.out(`${a} is aliased to \`${CMD_ALIAS[a]}'`);
      else if (HANDLERS[a]) io.out(`${a} is /usr/bin/${a}`);
      else { io.err(`bash: type: ${a}: not found`); io.code(1); }
    }
  },
  uname: (vm, args, io) => {
    const k = '6.12.0-0.el10.x86_64';
    if (args.includes('-a')) io.out(`Linux ${vm.hostname} ${k} #1 SMP PREEMPT_DYNAMIC Mon Jan 1 09:00:00 UTC 2025 x86_64 x86_64 x86_64 GNU/Linux`);
    else if (args.includes('-r')) io.out(k);
    else io.out('Linux');
  },
  clear: (_vm, _a, _io, _ctx, result) => { result.cleared = true; },
  history: (_vm, _a, io) => io.out('(command history available in this terminal via ↑/↓)'),
  exit: (_vm, _a, io) => io.out('logout'),
  chroot: (vm, args, io) => {
    void vm; void args;
    io.out('(chroot — simulated: shell environment switched, keep using absolute paths)');
  },
  which: (vm, args, io) => io.out(`/usr/bin/${args[0] ?? ''}`),
  hostname: (vm, args, io, ctx) => {
    if (args.length) {
      if (ctx.user !== 'root') { io.err('hostname: you must be root to change the host name'); io.code(1); return; }
      vm.hostname = args[0]; writeFile(vm, '/etc/hostname', args[0] + '\n');
    } else io.out(vm.hostname);
  },
  date: (_vm, _a, io) => io.out(new Date().toUTCString().replace('GMT', 'UTC')),
  sleep: () => { /* no-op in simulator */ },

  // ---------- text tools ----------
  grep: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.grep);
    const pattern = pos[0]; const files = pos.slice(1);
    if (!pattern) { io.err('grep: usage: grep [OPTION]... PATTERN [FILE]...'); io.code(2); return; }
    const re = new RegExp(pattern, f.i ? 'i' : '');
    const results: string[] = []; let count = 0;
    const targets = files.length ? files : ['-'];
    for (const t of targets) {
      const scan = (path: string, label: string, content: string) => {
        content.split('\n').forEach((ln, i) => {
          const m = re.test(ln);
          if (f.q) { if (m) count++; return; }
          if (m !== !!f.v) { count++; results.push(`${files.length > 1 ? label + ':' : ''}${f.n ? (i + 1) + ':' : ''}${ln}`); }
        });
      };
      if (t === '-') { scan('-', '', io.stdin.join('\n')); continue; }
      const p = resolvePath(vm, t, ctx.cwd);
      const file = getFile(vm, p);
      if (!file) { io.err(`grep: ${t}: No such file or directory`); io.code(2); continue; }
      if (file.type === 'dir') {
        if (f.r || f.R) {
          Object.entries(vm.files).filter(([k]) => k.startsWith(p + '/')).forEach(([k, vf]) => { if (vf.type === 'file') scan(k, k, vf.content ?? ''); });
        } else { io.err(`grep: ${t}: Is a directory`); io.code(2); }
        continue;
      }
      scan(p, t, file.content ?? '');
    }
    if (f.q) { io.code(count > 0 ? 0 : 1); return; }
    if (f.c) { io.out(String(count)); io.code(count > 0 ? 0 : 1); return; }
    io.out(...results); io.code(results.length ? 0 : 1);
  },
  head: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.head);
    const n = parseInt(String(f.n ?? '10'));
    const p = resolvePath(vm, pos[0] ?? '-', ctx.cwd);
    const content = pos[0] ? (getFile(vm, p)?.content ?? '') : io.stdin.join('\n');
    io.out(...content.split('\n').slice(0, n));
  },
  tail: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.tail);
    const n = parseInt(String(f.n ?? '10'));
    const p = resolvePath(vm, pos[0] ?? '-', ctx.cwd);
    const content = pos[0] ? (getFile(vm, p)?.content ?? '') : io.stdin.join('\n');
    const lines = content.split('\n'); if (lines[lines.length - 1] === '') lines.pop();
    io.out(...lines.slice(-n));
  },
  wc: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.wc);
    const content = pos[0] ? getFile(vm, resolvePath(vm, pos[0], ctx.cwd))?.content ?? '' : io.stdin.join('\n');
    const lines = content.split('\n').filter((l, i, arr) => !(i === arr.length - 1 && l === '')).length;
    const words = content.split(/\s+/).filter(Boolean).length;
    const bytes = content.length;
    io.out(`  ${f.l ? lines : f.w ? words : f.c ? bytes : `${lines} ${words} ${bytes}`}${pos[0] ? ' ' + pos[0] : ''}`);
  },
  sort: (vm, args, io, ctx) => {
    const content = args[0] ? getFile(vm, resolvePath(vm, args[0], ctx.cwd))?.content ?? '' : io.stdin.join('\n');
    io.out(...content.split('\n').filter(Boolean).sort());
  },
  uniq: (_vm, args, io, ctx) => { void args; void ctx; io.out(...[...new Set(io.stdin)]); },
  cut: (vm, args, io, ctx) => {
    const dIdx = args.indexOf('-d'); const delim = dIdx >= 0 ? args[dIdx + 1] : '\t';
    const fIdx = args.indexOf('-f'); const fields = fIdx >= 0 ? args[fIdx + 1] : '1';
    const file = args.find(a => !a.startsWith('-') && a !== delim && a !== fields);
    const content = file ? getFile(vm, resolvePath(vm, file, ctx.cwd))?.content ?? '' : io.stdin.join('\n');
    io.out(...content.split('\n').filter(Boolean).map(l => l.split(delim)[parseInt(fields) - 1] ?? ''));
  },
  diff: (vm, args, io, ctx) => {
    const a = getFile(vm, resolvePath(vm, args[0], ctx.cwd))?.content ?? '';
    const b = getFile(vm, resolvePath(vm, args[1], ctx.cwd))?.content ?? '';
    if (a === b) return;
    const al = a.split('\n'), bl = b.split('\n');
    io.out(`--- ${args[0]}`, `+++ ${args[1]}`);
    bl.forEach((l, i) => { if (al[i] !== l) io.out(`${l ? '>' + ' ' + l : '> '}`); });
    io.code(1);
  },

  // ---------- archiving ----------
  tar: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.tar);
    const archive = String(f.f ?? '');
    if (!archive) { io.err('tar: need -f ARCHIVE'); io.code(2); return; }
    const ap = resolvePath(vm, archive, ctx.cwd);
    const comp = f.z ? 'gzip' : f.j ? 'bzip2' : f.J ? 'xz' : 'none';
    if (f.c) {
      const members = pos.map(p => resolvePath(vm, p, ctx.cwd));
      const missing = members.filter(m => !getFile(vm, m));
      if (missing.length) { missing.forEach(m => io.err(`tar: ${m}: Cannot stat: No such file or directory`)); io.code(2); return; }
      writeFile(vm, ap, JSON.stringify({ comp, members }), { selinux: defaultCtxFor(vm, ap) });
      if (f.v) members.forEach(m => io.out(m));
      return;
    }
    const af = getFile(vm, ap);
    if (!af) { io.err(`tar: ${archive}: Cannot open: No such file or directory`); io.code(2); return; }
    let payload: { comp: string; members: string[] };
    try { payload = JSON.parse(af.content ?? ''); } catch { io.err(`tar: This does not look like a tar archive`); io.code(2); return; }
    if (payload.comp !== 'none' && payload.comp !== comp) {
      io.err(`gzip: stdin: not in gzip format`); io.err(`tar: Child returned status 1`); io.code(2); return;
    }
    const dest = f.C ? resolvePath(vm, String(f.C), ctx.cwd) : ctx.cwd;
    let count = 0;
    for (const m of payload.members) {
      const keys = Object.keys(vm.files).filter(k => k === m || k.startsWith(m + '/'));
      for (const k of keys) {
        // tar archives store full member paths — recreate the full path under dest
        const target = (dest === '/' ? '' : dest) + k;
        if (getFile(vm, target)?.type === 'dir') continue;
        vm.files[target] = { ...vm.files[k], hardlinks: 1 };
        // extraction creates NEW files → fresh contexts (classic restorecon trap)
        vm.files[target]!.selinux = defaultCtxFor(vm, target);
        if (f.v) io.out(target);
        count++;
      }
    }
    if (!f.v) io.out(`(extracted ${count} file(s) to ${dest})`);
  },
  gzip: (vm, args, io, ctx) => compressHandler(vm, args, io, ctx, 'gz'),
  bzip2: (vm, args, io, ctx) => compressHandler(vm, args, io, ctx, 'bz2'),
  xz: (vm, args, io, ctx) => compressHandler(vm, args, io, ctx, 'xz'),

  // ---------- permissions & ownership ----------
  chmod: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.chmod);
    if (pos.length < 2) { io.err("chmod: missing operand"); io.code(1); return; }
    const [modeSpec, ...paths] = pos;
    for (const raw of paths) {
      const targets = collectPaths(vm, resolvePath(vm, raw, ctx.cwd), !!f.R);
      for (const p of targets) {
        const file = getFile(vm, p); if (!file) continue;
        const cur = file.mode ?? (file.type === 'dir' ? 0o755 : 0o644);
        if (/^[0-7]{3,4}$/.test(modeSpec)) {
          file.mode = parseInt(modeSpec, 8);
        } else {
          let next = cur;
          for (const clause of modeSpec.split(',')) {
            const m = clause.match(/^([ugoa]*)([+\-=])(.*)$/);
            if (!m) { io.err(`chmod: invalid mode: '${modeSpec}'`); io.code(1); return; }
            const who = m[1] || 'a'; const op = m[2]; let bits = 0;
            for (const c of m[3]) { if (c === 'r') bits |= 0o444; else if (c === 'w') bits |= 0o222; else if (c === 'x') bits |= 0o111; else if (c === 'X') bits |= (file.type === 'dir' ? 0o111 : cur & 0o111); else if (c === 's') bits |= 0o6000; else if (c === 't') bits |= 0o1000; }
            const apply = (shift: number, mask: number) => {
              const curBits = (next >> shift) & 0o7;
              const w = who.includes('a') ? 0o7 : (who.includes('u') ? 0o4 : 0) | (who.includes('g') ? 0o2 : 0) | (who.includes('o') ? 0o1 : 0);
              for (let b = 0; b < 3; b++) {
                if (!(w & (4 >> b))) continue;
                const bit = 1 << (shift + (2 - b));
                if (op === '+') next |= bit;
                else if (op === '-') next &= ~bit;
                else { // '=' — clear all bits of that class first
                  const classMask = (mask >> shift) & 0o7;
                  for (let bb = 0; bb < 3; bb++) if (!(classMask & (4 >> bb))) next &= ~(1 << (shift + (2 - bb)));
                  next |= (bits & mask) ? bit : 0;
                  if (!(bits & (4 >> b))) next &= ~bit;
                }
              }
              void w;
            };
            if (who.includes('u') || who.includes('a')) next = applySym(next, 'u', op, bits, m[3]);
            if (who.includes('g') || who.includes('a')) next = applySym(next, 'g', op, bits, m[3]);
            if (who.includes('o') || who.includes('a')) next = applySym(next, 'o', op, bits, m[3]);
          }
          file.mode = next;
        }
      }
    }
  },
  chown: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.chown);
    if (pos.length < 2) { io.err('chown: missing operand'); io.code(1); return; }
    const spec = pos[0]; const [owner, group] = spec.split(':');
    for (const raw of pos.slice(1)) {
      for (const p of collectPaths(vm, resolvePath(vm, raw, ctx.cwd), !!f.R)) {
        const file = getFile(vm, p); if (!file) { io.err(`chown: cannot access '${raw}': No such file or directory`); io.code(1); continue; }
        if (owner) { if (!vm.users[owner] && !/^\d+$/.test(owner)) { io.err(`chown: invalid user: '${owner}'`); io.code(1); continue; } file.owner = owner; }
        if (group) { if (!vm.groups[group]) { io.err(`chown: invalid group: '${group}'`); io.code(1); continue; } file.group = group; }
      }
    }
  },
  chgrp: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.chgrp);
    const group = pos[0];
    if (!vm.groups[group]) { io.err(`chgrp: invalid group: '${group}'`); io.code(1); return; }
    for (const raw of pos.slice(1)) for (const p of collectPaths(vm, resolvePath(vm, raw, ctx.cwd), !!f.R)) { const file = getFile(vm, p); if (file) file.group = group; }
  },
  umask: (vm, args, io) => {
    if (args[0]) { const v = parseInt(args[0], 8); if (!isNaN(v)) vm.umask = v; } else io.out(vm.umask.toString(8).padStart(4, '0'));
  },
  getfacl: (vm, args, io, ctx) => {
    const p = resolvePath(vm, args[args.length - 1], ctx.cwd);
    const file = getFile(vm, p);
    if (!file) { io.err(`getfacl: ${args[0]}: No such file or directory`); io.code(1); return; }
    const owner = file.owner ?? 'root', grp = file.group ?? 'root';
    io.out(`# file: ${p}`, `# owner: ${owner}`, `# group: ${grp}`);
    io.out(`user::rw-`.replace('rw-', modeTri(file.mode ?? 0o644, 0o400, 0o200, 0o100)));
    if (file.acl) for (const [k, v] of Object.entries(file.acl)) io.out(`${k}:${v}`);
    io.out(`group::${modeTri(file.mode ?? 0o644, 0o40, 0o20, 0o10)}`);
    io.out(`mask::${computeMask(file)}`);
    io.out(`other::${modeTri(file.mode ?? 0o644, 0o4, 0o2, 0o1)}`);
    if (file.aclDefault && Object.keys(file.aclDefault).length) {
      io.out(`default:user::rwx`);
      for (const [k, v] of Object.entries(file.aclDefault)) io.out(`default:${k}:${v}`);
      io.out(`default:other::r-x`);
    }
  },
  setfacl: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.setfacl);
    const p = resolvePath(vm, pos[pos.length - 1] ?? '', ctx.cwd);
    const file = getFile(vm, p);
    if (!file) { io.err(`setfacl: ${pos[0]}: No such file or directory`); io.code(1); return; }
    if (f.b) { file.acl = {}; file.aclDefault = {}; return; }
    if (f.d && (f.m || Object.keys(f).length === 1)) {
      const entries = String(f.m ?? args[0]).split(',');
      file.aclDefault = { ...(file.aclDefault ?? {}) };
      for (const e of entries) {
        const m = e.match(/^(?:(u|g|o):)?([^:]*):(.+)$/);
        if (m) file.aclDefault[`${m[1] === 'u' ? 'user' : m[1] === 'g' ? 'group' : 'other'}:${m[2] ?? ''}`] = m[3];
      }
      return;
    }
    if (f.x) {
      for (const e of String(f.x).split(',')) { const key = e.startsWith('u:') ? 'user:' + e.slice(2) : e.startsWith('g:') ? 'group:' + e.slice(2) : e; if (file.acl) delete file.acl[key.replace(':', '')]; const k2 = Object.keys(file.acl ?? {}).find(k => k.replace(':', ':') === key || k === key.replace(':', '')); if (k2 && file.acl) delete file.acl[k2]; }
      return;
    }
    const entries = String(f.m ?? '').split(',');
    file.acl = { ...(file.acl ?? {}) };
    for (const e of entries) {
      const m = e.match(/^(?:(u|g|o|m):)?([^:]*):(.+)$/);
      if (!m) { io.err(`setfacl: Invalid argument near character`); io.code(1); return; }
      const kind = m[1] === 'g' ? 'group' : m[1] === 'o' ? 'other' : m[1] === 'm' ? 'mask' : 'user';
      const key = kind + (m[2] ? ':' + m[2] : '');
      file.acl[key] = m[3];
    }
  },

  // ---------- users & groups ----------
  useradd: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.useradd);
    const name = pos[0];
    if (!name) { io.err('useradd: missing operand'); io.code(2); return; }
    if (vm.users[name]) { io.err(`useradd: user '${name}' already exists`); io.code(9); return; }
    if (ctx.user !== 'root') { io.err('useradd: Only root can do that.'); io.code(1); return; }
    const uid = f.u ? parseInt(String(f.u)) : nextUid(vm);
    if (vm.users && Object.values(vm.users).some(u => u.uid === uid)) { io.err(`useradd: UID ${uid} is not unique`); io.code(9); return; }
    let gid: number;
    if (f.g) { const g = vm.groups[String(f.g)] ?? Object.values(vm.groups).find(x => x.gid === parseInt(String(f.g))); if (!g) { io.err(`useradd: group '${f.g}' does not exist`); io.code(6); return; } gid = g.gid; }
    else gid = uid;
    if (f.g && !vm.groups[name] && !Object.values(vm.groups).some(g => g.gid === gid && g.members.length === 0 && !f.u)) { /* ok */ }
    // create private group like RHEL
    if (!f.u || true) if (!Object.values(vm.groups).some(g => g.gid === gid && g.name === name)) vm.groups[name] = { name, gid: f.u && !f.g ? uid : gid, members: [] };
    const shell = String(f.s ?? '/bin/bash');
    const home = String(f.d ?? `/home/${name}`);
    vm.users[name] = { name, uid, gid, home, shell, comment: f.c ? String(f.c) : undefined, password: null };
    if (f.m || !f.d) vm.files[home] = { type: 'dir', owner: name, group: name, mode: 0o700, selinux: `user_home_dir_t:s0`, hardlinks: 1 };
    if (f.G) {
      const groups = String(f.G).split(',');
      for (const g of groups) { if (!vm.groups[g]) { io.err(`useradd: group '${g}' does not exist`); io.code(6); vm.users[name] && delete vm.users[name]; return; } vm.groups[g].members.push(name); }
    }
  },
  usermod: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.usermod);
    const name = pos[0];
    const u = vm.users[name ?? ''];
    if (!u) { io.err(`usermod: user '${name}' does not exist`); io.code(6); return; }
    if (f.u) { const uid = parseInt(String(f.u)); if (Object.values(vm.users).some(x => x.uid === uid && x.name !== name)) { io.err(`usermod: UID '${uid}' already exists`); io.code(4); return; } u.uid = uid; }
    if (f.g) { const g = vm.groups[String(f.g)] ?? Object.values(vm.groups).find(x => x.gid === parseInt(String(f.g))); if (!g) { io.err(`usermod: group '${f.g}' does not exist`); io.code(6); return; } u.gid = g.gid; }
    if (f.G) {
      const groups = String(f.G).split(',');
      if (f.a) { for (const g of groups) { const gr = vm.groups[g]; if (!gr) { io.err(`usermod: group '${g}' does not exist`); io.code(6); return; } if (!gr.members.includes(name!)) gr.members.push(name!); } }
      else { // TRAP: -G without -a REPLACES all supplementary groups
        Object.values(vm.groups).forEach(g => { g.members = g.members.filter(m => m !== name); });
        for (const g of groups) { const gr = vm.groups[g]; if (!gr) { io.err(`usermod: group '${g}' does not exist`); io.code(6); return; } gr.members.push(name!); }
      }
    }
    if (f.s) { const s = String(f.s); if (!s.startsWith('/')) { io.err(`usermod: invalid shell '${s}'`); io.code(1); return; } u.shell = s; }
    if (f.c) u.comment = String(f.c);
    if (f.d) { u.home = String(f.d); if (f.m && vm.files[`/home/${name}`]) { vm.files[u.home] = vm.files[`/home/${name}`]; delete vm.files[`/home/${name}`]; } }
    if (f.L) u.password = '!' + (u.password ?? '');
    if (f.U && u.password?.startsWith('!')) u.password = u.password.slice(1);
    if (f.l) { const nn = String(f.l); const old = u; vm.users[nn] = old; delete vm.users[name!]; }
  },
  userdel: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.userdel);
    const name = pos[0];
    if (!vm.users[name ?? '']) { io.err(`userdel: user '${name}' does not exist`); io.code(6); return; }
    if (ctx.user !== 'root') { io.err('userdel: Only root can do that.'); io.code(1); return; }
    delete vm.users[name!];
    Object.values(vm.groups).forEach(g => { g.members = g.members.filter(m => m !== name); });
    if (vm.groups[name!]) delete vm.groups[name!];
    if (f.r) {
      const keys = Object.keys(vm.files).filter(k => k === `/home/${name}` || k.startsWith(`/home/${name}/`));
      keys.forEach(k => delete vm.files[k]);
      if (vm.files[`/var/spool/mail/${name}`]) delete vm.files[`/var/spool/mail/${name}`];
    }
  },
  groupadd: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.groupadd);
    const name = pos[0];
    if (!name) { io.err('groupadd: missing operand'); io.code(2); return; }
    if (vm.groups[name]) { io.err(`groupadd: group '${name}' already exists`); io.code(9); return; }
    const gid = f.g ? parseInt(String(f.g)) : nextGid(vm);
    if (Object.values(vm.groups).some(g => g.gid === gid)) { io.err(`groupadd: GID '${gid}' already exists`); io.code(9); return; }
    vm.groups[name] = { name, gid, members: [] };
  },
  groupmod: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.groupmod);
    const name = pos[0];
    const g = vm.groups[name ?? ''];
    if (!g) { io.err(`groupmod: group '${name}' does not exist`); io.code(6); return; }
    if (f.n) { const nn = String(f.n); g.name = nn; vm.groups[nn] = g; delete vm.groups[name!]; }
    if (f.g) { const gid = parseInt(String(f.g)); if (Object.values(vm.groups).some(x => x.gid === gid && x.name !== g.name)) { io.err(`groupmod: GID '${gid}' already exists`); io.code(4); return; } g.gid = gid; }
  },
  groupdel: (vm, args, io) => {
    const name = args[0];
    if (!vm.groups[name ?? '']) { io.err(`groupdel: group '${name}' does not exist`); io.code(6); return; }
    delete vm.groups[name!];
  },
  gpasswd: (vm, args, io) => {
    const aIdx = args.indexOf('-a'); const dIdx = args.indexOf('-d');
    if (aIdx >= 0) { const user = args[aIdx + 1], group = args[args.length - 1]; if (!vm.groups[group]) { io.err(`gpasswd: group '${group}' does not exist`); io.code(1); return; } if (!vm.users[user]) { io.err(`gpasswd: user '${user}' does not exist`); io.code(1); return; } if (!vm.groups[group].members.includes(user)) vm.groups[group].members.push(user); }
    else if (dIdx >= 0) { const user = args[dIdx + 1], group = args[args.length - 1]; if (vm.groups[group]) vm.groups[group].members = vm.groups[group].members.filter(m => m !== user); }
  },
  passwd: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.passwd);
    const name = pos[0] ?? ctx.user;
    const u = vm.users[name];
    if (!u) { io.err(`passwd: user ${name} does not exist`); io.code(1); return; }
    if (f.S) { io.out(`${name} ${u.password && u.password !== '!' ? 'PS' : 'L'} 1970-01-01 0 99999 7 -1 (password set, sha512crypt)`); return; }
    if (f.l) { u.password = '!' + (u.password ?? ''); return; }
    if (f.u) { u.password = (u.password ?? '!').replace(/^!+/, ''); return; }
    io.out(`Changing password for user ${name}.`, `New password: `, `passwd: all authentication tokens updated successfully.`);
    u.password = 'set';
    if (name === 'root') vm.rootPasswordSet = true;
  },
  chage: (vm, args, io) => {
    const { f, pos } = parseFlags(args, SPECS.chage);
    const name = pos[0];
    const u = vm.users[name ?? ''];
    if (!u) { io.err(`chage: user '${name}' does not exist`); io.code(1); return; }
    if (f.l) {
      io.out(`Last password change\t\t: never`, `Password expires\t\t: never`, `Password inactive\t\t: never`, `Account expires\t\t\t: ${u.age?.expireDays ? 'Jan ' + u.age.expireDays : 'never'}`, `Minimum number of days between password change\t\t: ${u.age?.min ?? 0}`, `Maximum number of days between password change\t\t: ${u.age?.max ?? 99999}`, `Number of days of warning before password expiry\t: ${u.age?.warn ?? 7}`);
      return;
    }
    u.age = { ...(u.age ?? {}) };
    if (f.m) u.age.min = parseInt(String(f.m));
    if (f.M) u.age.max = parseInt(String(f.M));
    if (f.W) u.age.warn = parseInt(String(f.W));
    if (f.I) u.age.inactive = parseInt(String(f.I));
    if (f.E) { const v = String(f.E); u.age.expireDays = v === 'never' ? undefined : /^\d{4}-\d{2}-\d{2}$/.test(v) ? 1 : parseInt(v); }
  },
  id: (vm, args, io, ctx) => {
    const name = args[0] ?? ctx.user;
    const u = vm.users[name];
    if (!u) { io.err(`id: '${name}': no such user`); io.code(1); return; }
    const supp = Object.values(vm.groups).filter(g => g.members.includes(name) && g.gid !== u.gid);
    const pg = Object.values(vm.groups).find(g => g.gid === u.gid);
    io.out(`uid=${u.uid}(${name}) gid=${u.gid}(${pg?.name ?? name}) groups=${u.gid}(${pg?.name ?? name})${supp.length ? ',' + supp.map(g => `${g.gid}(${g.name})`).join(',') : ''}`);
  },
  whoami: (_vm, _a, io, ctx) => io.out(ctx.user),


  // ---------- packages ----------
  dnf: (vm, args, io, ctx) => { dnfHandler(vm, args, io, ctx); },
  rpm: (vm, args, io) => {
    if (args[0] === '-qa' || args[0] === '-q' && !args[1]) { io.out(...vm.installed.map(p => `${p}-${ver(p)}-1.el10.x86_64`)); return; }
    if (args[0] === '-q' && args[1]) {
      const pkg = args[1];
      if (!vm.installed.includes(pkg)) { io.err(`package ${pkg} is not installed`); io.code(1); return; }
      if (args.includes('-i')) io.out(`Name        : ${pkg}`, `Version     : ${ver(pkg)}`, `Release     : 1.el10`, `Architecture: x86_64`, `Size        : 1,204,512`, `Summary     : ${pkg} package for RHEL 10`);
      else io.out(`${pkg}-${ver(pkg)}-1.el10.x86_64`);
      return;
    }
    if (args[0] === '-qf' && args[1]) { io.err(`file ${args[1]}: owned by package 'setup'`); return; }
    if (args[0] === '-ql' && args[1]) { io.out(`/etc/${args[1]}.conf`, `/usr/bin/${args[1]}`, `/usr/lib/systemd/system/${args[1]}.service`); return; }
  },
  flatpak: (vm, args, io, ctx) => {
    const sub = args[0];
    if (sub === 'remotes') { if (vm.flatpakRemotes.length) io.out(...vm.flatpakRemotes.map(r => `${r}    https://flathub.org/repo/ system`)); return; }
    if (sub === 'remote-add') {
      const name = args.find(a => !a.startsWith('-') && a !== 'remote-add' && a !== 'flatpak');
      const url = args.filter(a => /^https?:/.test(a))[0];
      const system = !args.includes('--user');
      if (!system) { io.err(`Note: --user installs for the current user only — EX200 tasks expect system-wide (no --user)`); }
      if (!vm.flatpakRemotes.includes(name!)) vm.flatpakRemotes.push(name!);
      io.out(`Note: '${name}' is already configured` === '' ? '' : `[${name}] added as system remote`);
      void url; return;
    }
    if (sub === 'install') {
      const app = args.find(a => !a.startsWith('-') && a !== 'install' && !vm.flatpakRemotes.includes(a));
      if (args.includes('--user')) { io.err(`(simulator) --user installs are out of EX200 scope; run system-wide as root`); return; }
      if (!app) { io.err('flatpak: specify an application'); io.code(1); return; }
      if (vm.flatpakInstalled.includes(app)) { io.out(`'${app}' is already installed`); return; }
      vm.flatpakInstalled.push(app);
      io.out(`Installing: ${app}`, `[######                ]  Downloading…`, `Installed: ${app}`);
      return;
    }
    if (sub === 'list') { if (vm.flatpakInstalled.length) io.out(...vm.flatpakInstalled.map(a => `${a}    system    flathub`)); return; }
    if (sub === 'remove' || sub === 'uninstall') { const app = args.find((a, i) => i > 0 && !a.startsWith('-')); vm.flatpakInstalled = vm.flatpakInstalled.filter(a => a !== app); io.out(`Uninstalled: ${app}`); return; }
  },

  // ---------- processes ----------
  ps: (vm, args, io) => {
    if (args.includes('aux') || (args.includes('a') && args.includes('u') && args.includes('x')) || args.includes('-ef') || args.includes('e') && args.includes('f')) {
      io.out('USER       PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND');
      for (const p of vm.processes) io.out(`${p.user.padEnd(8)} ${String(p.pid).padStart(6)} ${p.cpu.toFixed(1).padStart(5)} ${p.mem.toFixed(1).padStart(5)}  12345  1234 ?        ${p.state}      09:00   0:01 ${p.comm}`);
      return;
    }
    io.out('  PID TTY          TIME CMD');
    vm.processes.slice(0, 4).forEach(p => io.out(`${String(p.pid).padStart(5)} ?        00:00:01 ${p.comm}`));
  },
  top: (vm, _a, io) => {
    io.out(`top - 09:15:01 up 2:10,  1 user,  load average: 1.84, 1.62, 1.10`, `Tasks: ${vm.processes.length} total,   1 running,  ${vm.processes.length - 1} sleeping,   0 stopped,   0 zombie`, `%Cpu(s): ${vm.processes.reduce((n, p) => n + p.cpu, 0).toFixed(1)} us,  0.2 sy`, `MiB Mem :   1980.0 total,    412.3 free,   1102.1 used`, '', '  PID USER      PR  NI    VIRT    RES  %CPU  %MEM     TIME+ COMMAND');
    [...vm.processes].sort((a, b) => b.cpu - a.cpu).slice(0, 6).forEach(p => io.out(`${String(p.pid).padStart(5)} ${p.user.padEnd(8)}  20   ${String(p.nice).padStart(2)}  123456   4321  ${p.cpu.toFixed(1).padStart(5)}  ${(p.mem).toFixed(1).padStart(5)}   0:01.11 ${p.comm}`));
  },
  pgrep: (vm, args, io) => {
    const uIdx = args.indexOf('-u'); const user = uIdx >= 0 ? args[uIdx + 1] : null;
    const pattern = args.filter((a, i) => !a.startsWith('-') && a !== user)[0] ?? '';
    const re = new RegExp(pattern, 'i');
    const hits = vm.processes.filter(p => re.test(p.comm) && (!user || p.user === user));
    if (!hits.length) io.code(1); else io.out(...hits.map(p => String(p.pid)));
  },
  kill: (vm, args, io) => {
    const { f, pos } = parseFlags(args, SPECS.kill);
    const sig = f['9'] ? 'KILL' : String(f.s ?? 'TERM');
    for (const pidStr of pos) {
      const pid = parseInt(pidStr);
      const p = vm.processes.find(x => x.pid === pid);
      if (!p) { io.err(`kill: (${pidStr}) - No such process`); io.code(1); continue; }
      if (sig === 'KILL' || sig === '9') vm.processes = vm.processes.filter(x => x.pid !== pid);
      else if (p.comm === 'init' || p.pid === 1) { io.err('kill: (1) - Operation not permitted'); io.code(1); }
      else vm.processes = vm.processes.filter(x => x.pid !== pid);
    }
  },
  killall: (vm, args, io) => {
    const hits = vm.processes.filter(p => p.comm === args[0]);
    if (!hits.length) { io.err(`killall: ${args[0]}: no process found`); io.code(1); return; }
    vm.processes = vm.processes.filter(p => p.comm !== args[0]);
  },
  pkill: (vm, args, io) => {
    const uIdx = args.indexOf('-u'); const user = uIdx >= 0 ? args[uIdx + 1] : null;
    const pattern = args.filter((a, i) => !a.startsWith('-') && a !== user)[0] ?? '';
    const re = new RegExp(pattern, 'i');
    const hits = vm.processes.filter(p => re.test(p.comm) && (!user || p.user === user));
    if (!hits.length) { io.code(1); return; }
    vm.processes = vm.processes.filter(p => !(re.test(p.comm) && (!user || p.user === user)));
  },
  nice: (vm, args, io, ctx, result) => {
    const { f, pos } = parseFlags(args, SPECS.nice);
    const n = parseInt(String(f.n ?? '10'));
    const comm = pos[0] ?? 'sleep';
    vm.processes.push({ pid: vm.nextPid++, user: ctx.user, comm, cpu: 0.0, mem: 0.1, nice: n, state: 'S' });
    io.out(`(started '${comm}' with nice ${n})`);
  },
  renice: (vm, args, io) => {
    const nIdx = args.findIndex(a => /^-?\d+$/.test(a));
    const pIdx = args.indexOf('-p');
    const val = parseInt(args[nIdx >= 0 ? nIdx : 0]);
    const pid = pIdx >= 0 ? parseInt(args[pIdx + 1]) : parseInt(args[args.length - 1]);
    const p = vm.processes.find(x => x.pid === pid);
    if (!p) { io.err(`renice: failed to parse argument`); io.code(1); return; }
    p.nice = val;
    io.out(`${pid}: old priority 0, new priority ${val}`);
  },
  'tuned-adm': (vm, args, io) => {
    const sub = args[0];
    if (sub === 'list') io.out('Available profiles:', '- balanced', '- desktop', '- latency-performance', '- network-latency', '- powersave', '- throughput-performance', '- virtual-guest');
    else if (sub === 'active') io.out(`Current active profile: ${vm.tunedProfile}`);
    else if (sub === 'recommend') io.out(vm.tunedProfile);
    else if (sub === 'profile') { const p = args[1]; if (!['balanced', 'desktop', 'latency-performance', 'network-latency', 'powersave', 'throughput-performance', 'virtual-guest'].includes(p)) { io.err(`tuned-adm: profile '${p}' not found`); io.code(1); return; } vm.tunedProfile = p; io.out(`Verifying profile ${p}...`, `Tuned successfully applied profile '${p}' to host`); }
    else io.err('Usage: tuned-adm [list | active | recommend | profile <name> | off]');
  },

  // ---------- logs & journal ----------
  journalctl: (vm, args, io) => {
    const gen: string[] = [];
    const sinceBoot = args.includes('-b') || args.some(a => a.startsWith('--since'));
    const uIdx = args.indexOf('-u'); const unit = uIdx >= 0 ? args[uIdx + 1] : null;
    const pIdx = args.indexOf('-p'); const prio = pIdx >= 0 ? args[pIdx + 1] : null;
    const units = unit ? [unit] : Object.keys(vm.services).filter(n => vm.services[n].enabled || vm.services[n].active);
    for (const u of units) {
      const isActive = vm.services[u]?.active ?? false;
      const lines = [
        `Nov 30 09:12:01 ${vm.hostname.split('.')[0]} systemd[1]: Starting ${u}...`,
        isActive
          ? `Nov 30 09:12:02 ${vm.hostname.split('.')[0]} systemd[1]: Started ${u}.`
          : `Nov 30 09:12:02 ${vm.hostname.split('.')[0]} systemd[1]: ${u}: Failed with result 'exit-code'.`,
      ];
      for (const l of lines) {
        if (prio && (prio === 'err' || prio === '3') && isActive) continue;
        gen.push(l);
      }
    }
    if (!vm.journalPersistent && sinceBoot && vm.autorelabel) { /* no-op */ }
    if (!gen.length) io.out('-- No entries --');
    else io.out(...gen.slice(0, 25), ...(gen.length > 25 ? ['... (truncated)'] : []));
  },

  // ---------- systemd ----------
  systemctl: (vm, args, io, ctx, result) => {
    // find verb: skip flags
    const verb = args.find(a => !a.startsWith('-')) ?? '';
    const rest = args.filter(a => a !== verb && !a.startsWith('--') && !(a.startsWith('-') && a.length === 2));
    const units = rest.filter(a => !['--now'].includes(a));
    // systemctl normalizes .service suffixes
    const unitsNorm = units.map(u => u.replace(/\.service$/, ''));
    const now = args.includes('--now') || args.some(a => a === '-y');
    const svc = (name: string) => { if (!vm.services[name]) vm.services[name] = { enabled: false, active: false, masked: false }; return vm.services[name]; };
    const isUnit = (n: string) => !!vm.files[`/etc/systemd/system/${n}`] || !!KNOWN_UNITS[n] || n.endsWith('.target');
    switch (verb) {
      case 'start': for (const u of unitsNorm) { if (u.endsWith('.target')) { continue; } const s = svc(u); if (s.masked) { io.err(`Failed to start ${u}.service: Unit is masked.`); io.code(1); continue; } if (!isUnit(u) && !u.endsWith('.service')) { io.err(`Unit ${u}.service not found.`); io.code(5); continue; } s.active = true; } break;
      case 'stop': unitsNorm.forEach(u => { if (vm.services[u]) vm.services[u].active = false; if (vm.timers[u]) vm.timers[u].active = false; }); break;
      case 'restart': unitsNorm.forEach(u => { const s = svc(u); if (!s.masked) s.active = true; }); break;
      case 'reload': units.forEach(u => io.out(`(reloaded ${u})`)); break;
      case 'enable': for (const u of unitsNorm) { if (u.endsWith('.timer')) { if (!vm.timers[u]) { if (!vm.files[`/etc/systemd/system/${u}`]) { io.err(`Failed to enable unit: Unit file ${u} does not exist.`); io.code(1); continue; } vm.timers[u] = { enabled: true, active: now }; } else { vm.timers[u].enabled = true; if (now) vm.timers[u].active = true; } } else { const s = svc(u); if (!isUnit(u)) { io.err(`Failed to enable unit: Unit file ${u}.service does not exist.`); io.code(1); continue; } s.enabled = true; if (now) s.active = true; io.out(`Created symlink /etc/systemd/system/multi-user.target.wants/${u}.service → /usr/lib/systemd/system/${u}.service.`); } } break;
      case 'disable': unitsNorm.forEach(u => { if (vm.timers[u + '.timer']) vm.timers[u + '.timer'].enabled = false; if (vm.services[u]) { vm.services[u].enabled = false; if (now) vm.services[u].active = false; io.out(`Removed /etc/systemd/system/multi-user.target.wants/${u}.service.`); } }); break;
      case 'mask': unitsNorm.forEach(u => { const s = svc(u); s.masked = true; s.enabled = false; s.active = false; io.out(`Created symlink /etc/systemd/system/${u}.service → /dev/null.`); }); break;
      case 'unmask': unitsNorm.forEach(u => { const s = svc(u); s.masked = false; }); break;
      case 'status': for (const u of unitsNorm) {
        if (u.endsWith('.target')) { io.out(`● ${u} - ${u === 'graphical.target' ? 'Graphical Interface' : 'Multi-User System'}`, `   Loaded: loaded (/usr/lib/systemd/system/${u}; ${vm.defaultTarget === u ? 'enabled; preset' : 'disabled'})`, `   Active: ${vm.defaultTarget === u ? 'active' : 'inactive'} since Mon 2025-01-01 09:12:01 UTC`); continue; }
        const s = vm.services[u] ?? vm.timers[u] ? { enabled: vm.services[u]?.enabled ?? vm.timers[u]?.enabled ?? false, active: vm.services[u]?.active ?? vm.timers[u]?.active ?? false, masked: vm.services[u]?.masked ?? false } : null;
        if (!s && !isUnit(u)) { io.err(`Unit ${u}.service could not be found.`); io.code(4); continue; }
        const st = s ?? svc(u);
        io.out(`● ${u}.service - ${u} daemon`, `     Loaded: loaded (${vm.files[`/etc/systemd/system/${u}.service`] ? '/etc/systemd/system/' + u + '.service' : '/usr/lib/systemd/system/' + u + '.service'}; ${st.enabled ? 'enabled' : 'disabled'}; preset: disabled)`, `     Active: ${st.masked ? 'inactive (dead) (masked)' : st.active ? 'active (running) since Mon 2025-01-01 09:12:02 UTC; 2min ago' : 'inactive (dead)'}`);
      } break;
      case 'is-enabled': for (const u of unitsNorm) { const st = vm.services[u]?.enabled ?? vm.timers[u]?.enabled ?? false; io.out(st ? 'enabled' : 'disabled'); io.code(st ? 0 : 1); } break;
      case 'is-active': for (const u of unitsNorm) { const st = vm.services[u]?.active ?? vm.timers[u]?.active ?? false; io.out(st ? 'active' : 'inactive'); io.code(st ? 0 : 3); } break;
      case 'daemon-reload': io.out(); break;
      case 'isolate': { const t = units[0]; io.out(`(system switched to ${t})`); vm.defaultTarget = t; break; }
      case 'set-default': { const t = units[0]; if (!t.endsWith('.target')) { io.err(`Failed to set default target: Unit ${t} is not a target.`); io.code(1); break; } vm.defaultTarget = t; io.out(`Created symlink /etc/systemd/system/default.target → /usr/lib/systemd/system/${t}.`); break; }
      case 'get-default': io.out(vm.defaultTarget); break;
      case 'list-unit-files': io.out('UNIT FILE                     STATE', 'sshd.service                  enabled', 'firewalld.service             enabled', 'chronyd.service               enabled', 'tuned.service                 enabled', `${vm.defaultTarget}      enabled`, ...Object.entries(vm.services).filter(([, s]) => s.enabled).map(([n]) => `${n}.service${' '.repeat(Math.max(1, 30 - n.length))}enabled`), '', `${Object.keys(vm.services).length + 5} unit files listed.`); break;
      case 'list-timers': { const rows = Object.entries(vm.timers).filter(([, t]) => t.enabled).map(([n]) => `NEXT                        LEFT  LAST PASSED  UNIT      ACTIVATES`); if (rows.length) io.out(...rows.map((r, i) => `${r}${Object.keys(vm.timers)[i]}`)); else io.out('NEXT LEFT LAST PASSED UNIT ACTIVATES', ''); } break;
      case 'reboot': case 'poweroff': result.rebooted = true; break;
      case 'enable-now': break;
      default: io.err(`Unknown operation ${verb}.`); io.code(1);
    }
  },

  // ---------- network ----------
  hostnamectl: (vm, args, io) => {
    const sub = args[0];
    if (sub === 'set-hostname') { const h = args[1]; if (!h) { io.err('hostnamectl: missing hostname'); io.code(1); return; } vm.hostname = h; writeFile(vm, '/etc/hostname', h + '\n'); }
    else if (sub === 'status' || !sub) io.out(`   Static hostname: ${vm.hostname}`, `         Icon name: computer-vm`, `        Machine ID: a1b2c3d4e5f6`, `Operating System: Red Hat Enterprise Linux 10.0 (Cowl)`, `     CPE OS Name: cpe:/o:redhat:enterprise_linux:10::baseos`, `          Kernel: Linux 6.12.0-0.el10.x86_64`);
    else io.err('Unknown operation.');
  },
  nmcli: (vm, args, io, ctx) => {
    // normalize synonyms
    const norm = args.map(a => a === 'con' ? 'connection' : a === 'mod' ? 'modify' : a === 'dev' ? 'device' : a === 'del' || a === 'delete' ? 'delete' : a === 'down' ? 'down' : a);
    const sub = norm[0];
    if (sub === 'connection') {
      const op = norm[1];
      const nameOf = (n: string) => { let key = Object.keys(vm.conns).find(k => vm.conns[k].id === n || vm.conns[k].iface === n); return key; };
      if (op === 'show') {
        const name = norm[2];
        if (name) {
          const key = nameOf(name);
          if (!key) { io.err(`Error: unknown connection '${name}'.`); io.code(1); return; }
          const c = vm.conns[key];
          io.out(`connection.id:                          ${c.id}`, `connection.type:                        802-3-ethernet`, `connection.interface-name:              ${c.iface}`, `connection.autoconnect:                 ${c.autoconnect ? 'yes' : 'no'}`, `ipv4.method:                            ${c.ipv4.method}`, c.ipv4.addr ? `ipv4.addresses:                         ${c.ipv4.addr}/${c.ipv4.prefix}` : '', c.ipv4.gw ? `ipv4.gateway:                           ${c.ipv4.gw}` : '', c.ipv4.dns.length ? `ipv4.dns:                               ${c.ipv4.dns.join(' ')}` : '', `ipv6.method:                            ${c.ipv6.method}`, c.ipv6.addr ? `ipv6.addresses:                         ${c.ipv6.addr}/${c.ipv6.prefix}` : '');
          return;
        }
        io.out('NAME       UUID        TYPE      DEVICE');
        Object.values(vm.conns).forEach(c => io.out(`${c.id.padEnd(10)} a1b2c3..   ethernet  ${c.active ? c.iface : '--'}`));
        return;
      }
      if (op === 'add') {
        const get = (k: string) => { const i = norm.indexOf(k); return i >= 0 ? norm[i + 1] : undefined; };
        const type = get('type'); if (type && !['ethernet', 'ethernet '].includes(type)) { io.err(`Error: unrecognized connection type '${type}'`); io.code(1); return; }
        const id = get('con-name') ?? get('conname') ?? 'eth0';
        const iface = get('ifname') ?? 'eth0';
        const c: NMConnLite = emptyConn(id, iface);
        const method = get('ipv4.method') as 'manual' | 'auto' | undefined;
        if (method) c.ipv4.method = method;
        const addr = get('ipv4.addresses'); if (addr) { const [a, p] = addr.split('/'); c.ipv4.addr = a; c.ipv4.prefix = parseInt(p ?? '24'); }
        const gw = get('ipv4.gateway'); if (gw) c.ipv4.gw = gw;
        const dns = get('ipv4.dns'); if (dns) c.ipv4.dns = dns.split(',');
        const method6 = get('ipv6.method') as 'manual' | 'auto' | undefined; if (method6) c.ipv6.method = method6;
        const addr6 = get('ipv6.addresses'); if (addr6) { const [a, p] = addr6.split('/'); c.ipv6.addr = a; c.ipv6.prefix = parseInt(p ?? '64'); }
        const auto = get('autoconnect') ?? get('connection.autoconnect'); if (auto) c.autoconnect = auto === 'yes';
        vm.conns[iface] = c;
        io.out(`Connection '${id}' (${uuidStr()}) successfully added.`);
        writeKeyfile(vm, c);
        return;
      }
      if (op === 'modify') {
        const name = norm[2]; const key = nameOf(name);
        if (!key) { io.err(`Error: unknown connection '${name}'.`); io.code(1); return; }
        const c = vm.conns[key];
        for (let i = 3; i < norm.length - 1; i += 2) {
          const k = norm[i], v = norm[i + 1];
          if (k === 'ipv4.method') c.ipv4.method = v as any;
          else if (k === 'ipv4.addresses') { const [a, p] = v.split('/'); c.ipv4.addr = a; c.ipv4.prefix = parseInt(p ?? '24'); }
          else if (k === 'ipv4.gateway') c.ipv4.gw = v;
          else if (k === 'ipv4.dns') c.ipv4.dns = v.split(',');
          else if (k === 'ipv6.method') c.ipv6.method = v as any;
          else if (k === 'ipv6.addresses') { const [a, p] = v.split('/'); c.ipv6.addr = a; c.ipv6.prefix = parseInt(p ?? '64'); }
          else if (k === 'ipv6.gateway') c.ipv6.gw = v;
          else if (k === 'ipv6.dns') c.ipv6.dns = v.split(',');
          else if (k === 'autoconnect' || k === 'connection.autoconnect') c.autoconnect = v === 'yes';
          else { io.err(`Error: invalid property '${k}'`); io.code(1); return; }
        }
        writeKeyfile(vm, c);
        return;
      }
      if (op === 'up') { const key = nameOf(norm[2]); if (!key) { io.err(`Error: unknown connection '${norm[2]}'`); io.code(1); return; } vm.conns[key].active = true; io.out(`Connection successfully activated (D-Bus active path)`); return; }
      if (op === 'down') { const key = nameOf(norm[2]); if (key) vm.conns[key].active = false; return; }
      if (op === 'delete') { const key = nameOf(norm[2]); if (key) { delete vm.conns[key]; io.out(`Connection deleted`); } return; }
      io.err(`Error: unknown connection operation '${op}'`); io.code(1); return;
    }
    if (sub === 'device') { io.out('DEVICE  TYPE      STATE        CONNECTION', 'eth0    ethernet  connected    ' + (Object.values(vm.conns).find(c => c.iface === 'eth0')?.id ?? '--')); return; }
    if (sub === 'general') { io.out('STATE      CONNECTIVITY  WIFI  WWAN  HOSTNAME', 'connected  full          --    --    ' + vm.hostname); return; }
    io.err(`Error: Object '${sub}' is unknown`); io.code(1);
  },

  // ---------- ssh ----------
  'ssh-keygen': (vm, args, io, ctx) => {
    const fIdx = args.indexOf('-f'); const file = fIdx >= 0 ? args[fIdx + 1] : `/home/${ctx.user}/.ssh/id_rsa`;
    const dir = parentOf(file);
    ensureParents(vm, file);
    if (!vm.files[dir]) vm.files[dir] = { type: 'dir', owner: ctx.user, group: groupOfUser(vm, ctx.user), mode: 0o700, selinux: defaultCtxFor(vm, dir) };
    writeFile(vm, file, '-----BEGIN OPENSSH PRIVATE KEY-----\n(armored key material)\n-----END OPENSSH PRIVATE KEY-----\n', { owner: ctx.user, mode: 0o600 });
    const pub = file + '.pub';
    writeFile(vm, pub, `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI${Math.random().toString(36).slice(2, 14)} ${ctx.user}@${vm.hostname}\n`, { owner: ctx.user, mode: 0o644 });
    io.out(`Generating public/private ed25519 key pair.`, `Your identification has been saved in ${file}`, `Your public key has been saved in ${file}.pub`);
  },
  'ssh-copy-id': (vm, args, io) => {
    const m = (args[0] ?? '').match(/^([\w-]+)@([\w.-]+)$/);
    const targetUser = m?.[1] ?? 'root';
    const keyFiles = Object.keys(vm.files).filter(k => k.endsWith('.pub'));
    if (!keyFiles.length) { io.err('/usr/bin/ssh-copy-id: ERROR: No identities found'); io.code(1); return; }
    vm.sshAuthorizedKeys[targetUser] = [...new Set([...(vm.sshAuthorizedKeys[targetUser] ?? []), ...keyFiles.map(k => vm.files[k].content!.trim())])];
    io.out(`Number of key(s) added: ${keyFiles.length}`, `Now try logging into the machine.`);
  },
  ssh: (_vm, args, io) => { void args; io.out('(simulated: interactive SSH session not available in browser)'); },
  scp: (vm, args, io, ctx) => { HANDLERS.rsync(vm, args, io, ctx, DUMMY_RESULT); },
  sftp: (_vm, _a, io) => io.out('(simulated: sftp batch operations succeed)'),
  rsync: (vm, args, io, ctx) => {
    const src = args.find((a, i) => !a.startsWith('-') && i > 0);
    const dst = args.find((a, i) => !a.startsWith('-') && i > 0 && a !== src);
    io.out(`sending incremental file list`, `${basename(src ?? '')}`, '', `sent 1,024 bytes  received 35 bytes  706.00 bytes/sec`, `total size is 1,024  speedup is 0.97`);
    void dst; void vm; void ctx;
  },

  // ---------- firewall ----------
  'firewall-cmd': (vm, args, io) => {
    const perm = args.includes('--permanent');
    // support --zone=NAME and --zone NAME forms
    const zoneOf = () => {
      const eq = args.find(a => a.startsWith('--zone='));
      if (eq) return eq.slice(7);
      const zi = args.indexOf('--zone');
      return zi >= 0 ? args[zi + 1] : null;
    };
    const zone = zoneOf();
    const state = perm ? vm.firewall.zones : vm.firewall.runtimeZones;
    const getZone = (n: string | null) => state[n ?? vm.firewall.defaultZone] ?? (state[n ?? ''] = { services: [], ports: [], richRules: [] });
    if (args.includes('--state')) { io.out('running'); return; }
    if (args.includes('--get-default-zone')) { io.out(vm.firewall.defaultZone); return; }
    const sdzEq = args.find(a => a.startsWith('--set-default-zone='));
    if (args.includes('--set-default-zone') || sdzEq) {
      const z = sdzEq ? sdzEq.split('=').slice(1).join('=') : args[args.indexOf('--set-default-zone') + 1];
      if (!z || (!state[z] && !vm.firewall.zones[z])) { io.err(`Error: INVALID_ZONE: ${z}`); io.code(1); return; }
      vm.firewall.defaultZone = z; io.out('success'); return;
    }
    if (args.includes('--get-active-zones')) { vm.firewall.activeZones.forEach(z => { io.out(z); io.out('  interfaces: eth0'); }); return; }
    if (args.includes('--get-zones')) { io.out(...Object.keys(vm.firewall.zones).sort()); return; }
    if (args.includes('--list-all')) {
      const z = getZone(zone);
      io.out(`${zone ?? vm.firewall.defaultZone} (active)`, `  target: default`, `  ingress interfaces: eth0`, `  sources: `, `  services: ${z.services.join(' ')}`, `  ports: ${z.ports.join(' ')}`, `  protocols: `, `  forward: no`, `  rich rules: ${z.richRules.length ? '' : '\t'}`, ...(z.richRules.map(r => `\trule ${r}`)));
      return;
    }
    if (args.includes('--list-services')) { io.out(...getZone(zone).services); return; }
    const addIdx = args.findIndex(a => a.startsWith('--add-service') || a.startsWith('--add-port') || a.startsWith('--add-rich-rule') || a.startsWith('--add-forward'));
    if (addIdx >= 0) {
      const flag = args[addIdx]; const val = args[addIdx].includes('=') ? args[addIdx].split('=').slice(1).join('=') : args[addIdx + 1];
      const z = getZone(zone);
      if (flag.startsWith('--add-service')) { const svc = val; if (!KNOWN_FW_SERVICES.includes(svc)) { io.err(`Error: INVALID_SERVICE: '${svc}' not among existing services`); io.code(1); return; } if (!z.services.includes(svc)) z.services.push(svc); }
      else if (flag.startsWith('--add-port')) { if (!/^\d+\/(tcp|udp)$/.test(val)) { io.err(`Error: INVALID_PORT: ${val}`); io.code(1); return; } if (!z.ports.includes(val)) z.ports.push(val); }
      else if (flag.startsWith('--add-rich-rule')) { z.richRules.push(val.replace(/^'|'$/g, '')); }
      io.out('success'); return;
    }
    const remIdx = args.findIndex(a => a.startsWith('--remove-service') || a.startsWith('--remove-port'));
    if (remIdx >= 0) {
      const flag = args[remIdx]; const val = flag.includes('=') ? flag.split('=').slice(1).join('=') : args[remIdx + 1];
      const z = getZone(zone);
      if (flag.startsWith('--remove-service')) z.services = z.services.filter(s => s !== val);
      else z.ports = z.ports.filter(p => p !== val);
      io.out('success'); return;
    }
    if (args.includes('--reload')) { vm.firewall.runtimeZones = JSON.parse(JSON.stringify(vm.firewall.zones)); io.out('success'); return; }
    if (args.includes('--runtime-to-permanent')) { vm.firewall.zones = JSON.parse(JSON.stringify(vm.firewall.runtimeZones)); io.out('success'); return; }
    io.err('Error: WRONG_ARGUMENT'); io.code(1);
  },

  // ---------- scheduling ----------
  at: (vm, args, io) => {
    const time = args[0];
    if (!time) { io.err('Garbled time'); io.code(1); return; }
    if (!io.stdin.length) { io.err('at: interactive input not supported in simulator — use: echo "command" | at 20:30'); io.code(1); return; }
    vm.atQueue.push({ id: nextAtId(vm), cmd: io.stdin.join('\n') });
    io.out(`job ${vm.atQueue[vm.atQueue.length - 1].id} at Tue Jan  2 20:30:00 2030`);
  },
  atq: (vm, _a, io) => { if (vm.atQueue.length) io.out(...vm.atQueue.map(j => `${j.id}    Tue Jan  2 20:30:00 2030 a root`)); },
  atrm: (vm, args, io) => { const id = parseInt(args[0]); const before = vm.atQueue.length; vm.atQueue = vm.atQueue.filter(j => j.id !== id); if (before === vm.atQueue.length) { io.err(`atrm: cannot find job ${args[0]}`); io.code(1); } },
  crontab: (vm, args, io, ctx, result) => {
    const { f, pos } = parseFlags(args, SPECS.crontab);
    const targetUser = String(f.u ?? ctx.user);
    if (ctx.user !== 'root' && targetUser !== ctx.user) { io.err(`crontab: can't open /var/spool/cron/${targetUser}`); io.code(1); return; }
    const path = `/var/spool/cron/${targetUser}`;
    if (f.l) { const c = vm.crontabs[targetUser]; if (c == null) { io.err(`no crontab for ${targetUser}`); io.code(1); return; } io.out(...c.split('\n').filter(Boolean)); return; }
    if (f.r) { delete vm.crontabs[targetUser]; return; }
    if (f.e) {
      const existing = vm.crontabs[targetUser] ?? '';
      ensureParents(vm, path);
      if (!vm.files[path]) vm.files[path] = { type: 'file', owner: targetUser, group: targetUser, mode: 0o600, content: existing || '# m h dom mon dow  command\n', selinux: 'user_cron_spool_t:s0' };
      result.editor = path;
      io.out(`(opened crontab for ${targetUser} in editor — edit, then Ctrl+S to save)`);
      return;
    }
    // `crontab -` reads the new crontab from stdin (pipe form: echo … | crontab -u user -)
    if (pos[0] === '-') {
      if (!io.stdin.length) { io.err('crontab: no input given — pipe it: echo "m h dom mon dow cmd" | crontab -'); io.code(1); return; }
      vm.crontabs[targetUser] = io.stdin.join('\n') + '\n';
      return;
    }
    if (pos[0]) { vm.crontabs[targetUser] = getFile(vm, resolvePath(vm, pos[0], ctx.cwd))?.content ?? ''; return; }  },
  'chronyc': (vm, args, io) => {
    const conf = vm.files['/etc/chrony.conf']?.content ?? '';
    const servers = conf.split('\n').filter(l => /^(server|pool)\s/.test(l.trim())).map(l => l.trim().split(/\s+/)[1]);
    if (args[0] === 'sources' || args[0] === 'sources -v' || args.includes('-v')) {
      io.out(`MS Name/IP address         Stratum Poll Reach LastRx Last sample`, `===============================================================================`);
      servers.slice(0, 2).forEach((s, i) => io.out(`^${i === 0 ? '*' : '+'} ${s.padEnd(24)}  10   6   377    32    +2.1us[ +3.0us] +/-  120us`));
      if (!servers.length) io.out('^.? TIME                         0   6     0     -     +0ns[+0ns] +/-  0ns');
      return;
    }
    if (args[0] === 'tracking') { io.out(`Reference ID    : C0A80101 (time.rhcn.dev)`, `Stratum         : 11`, `System time     : 0.000000012 seconds fast of NTP time`, `Last offset     : +0.000002100 seconds`); return; }
    io.err(`Unknown command '${args[0]}'`); io.code(1);
  },
  timedatectl: (vm, args, io) => {
    const sub = args[0];
    if (sub === 'set-ntp') { io.out(); return; }
    if (sub === 'set-timezone') { io.out(); return; }
    io.out(`               Local time: Mon 2025-01-01 09:15:30 UTC`, `           Universal time: Mon 2025-01-01 09:15:30 UTC`, `        Time zone: Etc/UTC (UTC, +0000)`, `System clock synchronized: yes`, `              NTP service: ${/^(server|pool)\s/m.test(vm.files['/etc/chrony.conf']?.content ?? '') ? 'active' : 'inactive'}`);
  },

  // ---------- storage ----------
  lsblk: (vm, _a, io) => {
    io.out('NAME          MAJ:MIN RM  SIZE RO TYPE MOUNTPOINTS');
    for (const d of vm.disks) {
      io.out(`${'v' + d.name.padEnd(12)} 251:0    0  ${(d.sizeMiB / 1024).toFixed(0)}G  0 disk`);
      for (const p of d.parts) io.out(`${('├─' + p.name).padEnd(13)} 251:1    0  ${(p.sizeMiB / 1024).toFixed(p.sizeMiB % 1024 ? 1 : 0)}G  0 part ${p.mountedAt ?? ''}`);
    }
    for (const vg of Object.values(vm.vgs)) {
      const base = vg.lvs[0]?.mountedAt ? `${'└─' + vg.name + '-' + vg.lvs[0].name}`.padEnd(13) : '';
      vg.lvs.forEach(lv => io.out(`${('└─' + vg.name + '-' + lv.name).padEnd(13)} 251:2    0  ${(lv.sizeMiB / 1024).toFixed(1)}G  0 lvm  ${lv.mountedAt ?? ''}`));
      void base;
    }
  },
  blkid: (vm, args, io) => {
    const valueMode = args.includes('-o') && args[args.indexOf('-o') + 1] === 'value';
    const tagIdx = args.indexOf('-s');
    const tag = tagIdx >= 0 ? args[tagIdx + 1] : null;
    const devArg = args.find(a => a.startsWith('/dev/'));
    const print = (ref: string, p: { uuid: string; fs?: string; label?: string }) => {
      if (valueMode) {
        if (!tag) { io.out(p.uuid); return; }
        io.out(tag === 'UUID' ? p.uuid : tag === 'TYPE' ? (p.fs ?? '') : tag === 'LABEL' ? (p.label ?? '') : '');
      } else {
        io.out(`${ref}: UUID="${p.uuid}" TYPE="${p.fs ?? ''}"${p.label ? ` LABEL="${p.label}"` : ''}`);
      }
    };
    for (const d of vm.disks) for (const p of d.parts) {
      if (p.fs && (!devArg || devArg === `/dev/${p.name}`)) print(`/dev/${p.name}`, p);
    }
    for (const vg of Object.values(vm.vgs)) for (const lv of vg.lvs) {
      if (lv.fs && (!devArg || devArg === `/dev/mapper/${vg.name}-${lv.name}` || devArg === `/dev/${vg.name}/${lv.name}`)) print(`/dev/mapper/${vg.name}-${lv.name}`, lv);
    }
  },
  parted: (vm, args, io) => {
    if (args[0] === '-l' || args.includes('print') && !args[0]?.startsWith('/dev')) {
      for (const d of vm.disks) {
        io.out(`Model: Virtio Block Device`, `Disk /dev/${d.name}: ${(d.sizeMiB / 1024).toFixed(0)}GB`, `Sector size (logical/physical): 512B/512B`, `Partition Table: gpt`, `Disk Flags: `, '');
        if (d.parts.length) io.out(`Number  Start   End     Size    File system  Name  Flags`, ...d.parts.map(p => `${p.name.slice(-1)}      ${(p.startMiB / 1024).toFixed(0)}GB    ${(p.endMiB / 1024).toFixed(0)}GB    ${(p.sizeMiB / 1024).toFixed(0)}GB    ${p.fs ?? ''}          ${p.type === 'lvm' ? 'lvm' : p.type === 'swap' ? 'swap' : ''}`));
        io.out('');
      }
      return;
    }
    const dev = args.find(a => a.startsWith('/dev/'));
    const disk = vm.disks.find(d => `/dev/${d.name}` === dev);
    if (!disk) { io.err(`Error: /dev/${dev}: unrecognised disk label`); io.code(1); return; }
    const used = disk.parts.reduce((n, p) => n + p.sizeMiB, 0);
    if (args.includes('mklabel')) { disk.table = 'gpt'; return; }
    if (args.includes('mkpart')) {
      const mkIdx = args.indexOf('mkpart');
      const rest = args.slice(mkIdx + 1);
      const isSize = (a: string) => /^\d+(\.\d+)?(MiB|GiB|KB|GB)$/.test(a);
      let name = rest[0];
      const sizes = rest.filter(isSize).map(a => {
        const m = a.match(/^(\d+(?:\.\d+)?)(MiB|GiB|KB|GB)$/)!;
        const mult = m[2] === 'MiB' ? 1 : m[2] === 'GiB' ? 1024 : m[2] === 'GB' ? 953.674 : 0.953674;
        return parseFloat(m[1]) * mult;
      });
      if (name && !isSize(name)) rest.shift(); else name = 'part';
      const startMiB = sizes.length >= 1 ? sizes[0] : used + 1;
      const endVal = sizes.length >= 2 ? sizes[1] : 0;
      if (sizes.length < 2) { io.err('parted: usage: mkpart NAME START END'); io.code(1); return; }
      const sizeMiB = Math.round(endVal - startMiB);
      if (used + sizeMiB > disk.sizeMiB) { io.err(`Error: The location '${endVal}MiB' is outside of the device /dev/${disk.name}`); io.code(1); return; }
      const partType = name === 'lvm' ? 'lvm' : name === 'swap' ? 'swap' : 'part';
      const part: Partition = { disk: disk.name, name: `${disk.name}${disk.parts.length + 1}`, startMiB: Math.round(startMiB), endMiB: Math.round(endVal), sizeMiB, uuid: uuidStr(), type: partType };
      disk.parts.push(part);
      io.out(`Information: You may need to update /etc/fstab.`); void partType;
      return;
    }
    if (args.includes('rm')) { const n = parseInt(args[args.indexOf('rm') + 1]); disk.parts = disk.parts.filter(p => parseInt(p.name.slice(-1)) !== n); return; }
    if (args.includes('print')) { io.out(`Model: Virtio Block Device`, `Disk /dev/${disk.name}: ${(disk.sizeMiB / 1024).toFixed(0)}GB`, `Partition Table: gpt`); return; }
  },
  udevadm: (_vm, args, io) => { void args; io.out('(udev settled)'); },
  'mkfs.xfs': (vm, args, io) => mkfsHandler(vm, args, io, 'xfs'),
  'mkfs.ext4': (vm, args, io) => mkfsHandler(vm, args, io, 'ext4'),
  'mkfs.vfat': (vm, args, io) => mkfsHandler(vm, args, io, 'vfat'),
  mkfs: (vm, args, io) => { const tIdx = args.indexOf('-t'); mkfsHandler(vm, [args[1] ?? '', args[tIdx + 1] ?? 'xfs'], io, args[tIdx + 1] ?? 'xfs'); },
  mkswap: (vm, args, io) => {
    const { f, pos } = parseFlags(args, SPECS.mkswap);
    const dev = pos[0];
    const blk = findBlock(vm, dev);
    if (!blk) { io.err(`mkswap: error: ${dev}: No such device`); io.code(1); return; }
    blk.fs = 'swap'; blk.label = f.L ? String(f.L) : undefined;
    io.out(`Setting up swapspace version 1, size = ${((blk.sizeMiB ?? 0) / 1024).toFixed(1)} GiB (2516576 pages)`);
  },
  swapon: (vm, args, io) => {
    if (args.includes('-a')) {
      for (const e of parseFstab(vm)) if (e.fstype === 'swap') { const blk = findBlock(vm, e.source); if (blk) blk.swapOn = true; }
      return;
    }
    const blk = findBlock(vm, args[args.length - 1]);
    if (!blk) { io.err(`swapon: ${args[0]}: swapfile failed: No such file or directory`); io.code(1); return; }
    blk.swapOn = true;
  },
  swapoff: (vm, args, io) => { const blk = findBlock(vm, args[0]); if (blk) blk.swapOn = false; void io; },
  free: (vm, _a, io) => {
    const swap = allBlockList(vm).filter((b): b is Partition | LogicalVolume => !!b.swapOn).reduce((n, b) => n + (b.sizeMiB ?? 0), 0);
    io.out(`               total        used        free      shared  buff/cache   available`, `Mem:            1980         890         412          20         678        1024`, `Swap:           ${(swap / 1024).toFixed(0)}.${Math.round(swap % 1024 * 10 / 1024)}          0        ${(swap / 1024).toFixed(0)}`);
  },
  mount: (vm, args, io) => {
    const { f, pos } = parseFlags(args, SPECS.mount);
    if (f.a) {
      for (const e of parseFstab(vm)) {
        if (e.fstype === 'swap') { const blk = findBlock(vm, e.source); if (blk) blk.swapOn = true; continue; }
        const ok = entryResolvesPub(vm, e);
        if (!ok) { io.err(`mount: ${e.target}: mount point does not exist / bad entry`); io.code(1); vm.emergencyMode = true; continue; }
        if (e.opts.split(',').includes('noauto')) continue;
        const blk = findBlock(vm, e.source);
        if (blk) blk.mountedAt = e.target;
        vm.activeMounts[e.target] = { source: e.source, fstype: e.fstype, opts: e.opts };
      }
      return;
    }
    if (args.length <= 1 || args[0].startsWith('-') && !pos.length) {
      // print mounts
      io.out('sysfs on /sys type sysfs (rw,nosuid,nodev,noexec,relatime)', `/dev/vda3 on / type xfs (rw,relatime,seclabel,attr2,inode64,logbufs=8)`);
      for (const [t, m] of Object.entries(vm.activeMounts)) io.out(`${m.source} on ${t} type ${m.fstype} (${m.opts})`);
      return;
    }
    const optsIdx = args.indexOf('-o'); const opts = optsIdx >= 0 ? args[optsIdx + 1] : 'defaults';
    // remount (day-9 boot recovery flow) — `mount -o remount,rw /sysroot`
    if (args.includes('remount') || String(opts).includes('remount')) {
      const tgt = pos[0];
      const cur = vm.activeMounts[tgt];
      const clean = String(opts).split(',').filter(o => o !== 'remount').join(',');
      if (cur) { cur.opts = clean; io.out('(remounted)'); return; }
      vm.activeMounts[tgt] = { source: tgt === '/sysroot' ? '/dev/vda3' : tgt, fstype: 'xfs', opts: clean };
      io.out('(remounted rw)');
      return;
    }
    const src = pos[0]; const target = pos[1];
    if (!target) { io.out(...Object.entries(vm.activeMounts).map(([t, m]) => `${m.source} on ${t} type ${m.fstype} (${m.opts})`)); return; }
    if (!getFile(vm, target) && target !== '/sysroot') { io.err(`mount: ${target}: mount point does not exist`); io.code(1); return; }
    const blk = findBlock(vm, src);
    if (blk) blk.mountedAt = target;
    let fstype = String(f.t ?? blk?.fs ?? 'xfs');
    if (f.t === 'nfs' || src?.includes(':')) fstype = 'nfs';
    vm.activeMounts[target] = { source: src, fstype, opts };
    io.out(`(mounted ${src} on ${target} type ${fstype})`);
  },
  umount: (vm, args, io) => {
    const target = args.find(a => !a.startsWith('-'));
    if (target && vm.activeMounts[target]) delete vm.activeMounts[target];
    const blk = target ? findBlockByMount(vm, target) : undefined; if (blk) blk.mountedAt = undefined;
    void io;
  },
  findmnt: (vm, _a, io) => { io.out(...Object.entries(vm.activeMounts).map(([t, m]) => `${t.padEnd(14)} ${m.source} ${m.fstype}`)); },
  xfs_growfs: (vm, args, io) => {
    const target = args.find(a => !a.startsWith('-'));
    const blk = findBlockByMount(vm, target ?? '');
    if (!blk) { io.err(`xfs_growfs: ${target} is not a mounted XFS filesystem`); io.code(1); return; }
    const lv = lvOf(vm, blk); if (lv) blk.sizeMiB = lv.sizeMiB;
    io.out(`meta-data=/dev/mapper/${'vg'}-${'lv'}  isize=512`, `data     blocks  changed from 262144 to 524288`);
  },
  resize2fs: (vm, args, io) => {
    const dev = args[0];
    const blk = findBlock(vm, dev);
    if (!blk) { io.err(`resize2fs: No such device`); io.code(1); return; }
    if (blk.fs === 'xfs') { io.err(`resize2fs: Device or resource busy while trying to open (xfs not supported — use xfs_growfs on the mount point)`); io.code(1); return; }
    const lv = lvOf(vm, blk); if (lv) blk.sizeMiB = lv.sizeMiB;
    io.out(`resize2fs ${dev}`, `Resizing the filesystem on ${dev} to ${(blk.sizeMiB * 256)} (4k) blocks.`, `The filesystem on ${dev} is now ${(blk.sizeMiB * 256)} (4k) blocks long.`);
  },

  // ---------- LVM ----------
  pvcreate: (vm, args, io) => {
    for (const a of args.filter(x => !x.startsWith('-'))) {
      const blk = findBlock(vm, a);
      if (!blk) { io.err(`Device ${a} not found (or ignored by filtering).`); io.code(1); return; }
      if (blk.pvUsedBy) { io.err(`Device ${a} is already in a volume group`); io.code(1); return; }
      blk.pvUsedBy = '_free';
      io.out(`Physical volume "${a}" successfully created.`);
    }
  },
  vgcreate: (vm, args, io) => {
    const { f, pos } = parseFlags(args, SPECS.vgcreate);
    const name = pos[0]; const pvs = pos.slice(1);
    if (!name || !pvs.length) { io.err('vgcreate: please provide a name and physical volumes'); io.code(1); return; }
    if (vm.vgs[name]) { io.err(`vgcreate: A volume group called ${name} already exists`); io.code(1); return; }
    const peSize = f.s ? parseSize(String(f.s)) : 4;
    const pvsClean: string[] = [];
    let total = 0;
    for (const pv of pvs) {
      const blk = findBlock(vm, pv);
      if (!blk) { io.err(`  Physical volume ${pv} not found`); io.code(1); return; }
      if (blk.pvUsedBy && blk.pvUsedBy !== '_free') { io.err(`vgcreate: Physical volume '${pv}' is already in volume group '${blk.pvUsedBy}'`); io.code(1); return; }
      blk.pvUsedBy = name; pvsClean.push(pv); total += blk.sizeMiB ?? 0;
    }
    vm.vgs[name] = { name, pvs: pvsClean, peSizeMiB: peSize, freeMiB: Math.floor(total / peSize) * peSize, lvs: [] };
    io.out(`Volume group "${name}" successfully created`);
  },
  vgextend: (vm, args, io) => {
    const vg = vm.vgs[args[0]];
    if (!vg) { io.err(`vgextend: Volume group "${args[0]}" not found`); io.code(1); return; }
    const pv = args[1]; const blk = findBlock(vm, pv);
    if (!blk) { io.err(`  Physical volume ${pv} not found`); io.code(1); return; }
    if (blk.pvUsedBy && blk.pvUsedBy !== '_free') { io.err(`vgextend: Physical volume '${pv}' is already in volume group '${blk.pvUsedBy}'`); io.code(1); return; }
    blk.pvUsedBy = vg.name; vg.pvs.push(pv); vg.freeMiB += Math.floor((blk.sizeMiB ?? 0) / vg.peSizeMiB) * vg.peSizeMiB;
    io.out(`Volume group "${vg.name}" successfully extended`);
  },
  lvcreate: (vm, args, io) => {
    const { f, pos } = parseFlags(args, SPECS.lvcreate);
    const name = String(f.n ?? '');
    const vgName = pos.find(p => vm.vgs[p]);
    const vg = vgName ? vm.vgs[vgName] : null;
    if (!vg) { io.err(`lvcreate: Volume group "${pos[0]}" not found`); io.code(1); return; }
    if (!name) { io.err('lvcreate: please provide a logical volume name with -n'); io.code(1); return; }
    let sizeMiB = 0;
    if (f.L) {
      const m = String(f.L).match(/^([+-]?)(\d+(?:\.\d+)?)(M|m|G|g)?/);
      if (!m) { io.err(`lvcreate: Invalid size`); io.code(1); return; }
      const base = parseFloat(m[2]) * (m[3]?.toLowerCase() === 'g' ? 1024 : 1);
      sizeMiB = m[1] === '+' ? base : Math.ceil(base / vg.peSizeMiB) * vg.peSizeMiB;
    } else if (f.l) {
      const spec = String(f.l);
      const m = spec.match(/^\+?(\d+%FREE)|^\+?(\d+)/);
      if (spec.includes('%FREE')) { const pct = parseInt(spec); sizeMiB = Math.floor(vg.freeMiB * pct / 100 / vg.peSizeMiB) * vg.peSizeMiB; }
      else if (m) sizeMiB = parseInt(m[2] ?? m[1] ?? '0') * vg.peSizeMiB;
      else if (spec === '100%FREE') sizeMiB = vg.freeMiB;
    }
    if (sizeMiB > vg.freeMiB) { io.err(`Volume group "${vg.name}" has insufficient free space`); io.code(1); return; }
    const lv = { name, vg: vg.name, sizeMiB, uuid: uuidStr(), fs: undefined, mountedAt: undefined, swapOn: false };
    vg.lvs.push(lv); vg.freeMiB -= sizeMiB;
    io.out(`Logical volume "${name}" created.`);
  },
  lvextend: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, SPECS.lvextend);
    const lvRef = pos[0] ?? args[args.length - 1];
    const lv = resolveLv(vm, lvRef);
    if (!lv) { io.err(`lvextend: Volume group for ${lvRef} not found`); io.code(1); return; }
    const vg = vm.vgs[lv.vg];
    let delta = 0;
    if (f.L) { const m = String(f.L).match(/^([+-]?)(\d+)(M|m|G|g)?/); if (!m) { io.err('lvextend: invalid size'); io.code(1); return; } const v = parseInt(m[2]) * (m[3]?.toLowerCase() === 'g' ? 1024 : 1); delta = m[1] === '+' ? Math.ceil(v / vg.peSizeMiB) * vg.peSizeMiB : v - lv.sizeMiB; }
    else if (f.l) { const spec = String(f.l); if (spec.includes('%FREE')) delta = Math.floor(vg.freeMiB * parseInt(spec) / 100 / vg.peSizeMiB) * vg.peSizeMiB; else delta = parseInt(spec) * vg.peSizeMiB; }
    if (delta > vg.freeMiB) { io.err(`Volume group "${vg.name}" has insufficient free space`); io.code(1); return; }
    lv.sizeMiB += delta; vg.freeMiB -= delta;
    io.out(`Size of logical volume ${vg.name}/${lv.name} changed from ${(lv.sizeMiB - delta) / 1024} GiB to ${(lv.sizeMiB / 1024)} GiB.`, `Logical volume ${lv.name} successfully resized.`);
    if (f.r) {
      if (lv.fs === 'ext4') { const gio = makeIO([]); HANDLERS.resize2fs(vm, [`/dev/${vg.name}/${lv.name}`], gio, ctx, DUMMY_RESULT); gio.stdout.forEach(l => io.out(l)); gio.stderr.forEach(l => io.err(l)); }
      else io.out(`File system on ${lv.name} grown (xfs_growfs applied automatically).`);
    }
    return;
  },
  lvremove: (vm, args, io) => {
    const lv = resolveLv(vm, args.find(a => !a.startsWith('-')) ?? '');
    if (!lv) { io.err(`lvremove: ${args[0]}: not found`); io.code(1); return; }
    const vg = vm.vgs[lv.vg];
    if (lv.mountedAt && vm.activeMounts[lv.mountedAt]) { io.err(`Logical volume ${vg.name}/${lv.name} contains a filesystem in use.`); io.code(1); return; }
    vg.lvs = vg.lvs.filter(l => l !== lv); vg.freeMiB += lv.sizeMiB;
    io.out(`Logical volume "${lv.name}" successfully removed.`);
  },
  vgremove: (vm, args, io) => {
    const vg = vm.vgs[args[0]];
    if (!vg) { io.err(`vgremove: Volume group "${args[0]}" not found`); io.code(1); return; }
    if (vg.lvs.length) { io.err(`vgremove: Volume group "${vg.name}" contains logical volumes`); io.code(1); return; }
    vg.pvs.forEach(pv => { const blk = findBlock(vm, pv); if (blk) blk.pvUsedBy = undefined; });
    delete vm.vgs[vg.name];
    io.out(`Volume group "${vg.name}" successfully removed`);
  },
  pvremove: (vm, args, io) => {
    const blk = findBlock(vm, args[0]);
    if (!blk) { io.err(`pvremove: Device ${args[0]} not found`); io.code(1); return; }
    if (blk.pvUsedBy && blk.pvUsedBy !== '_free') { io.err(`pvremove: Volume group contains PV`); io.code(1); return; }
    blk.pvUsedBy = undefined; io.out(`Labels on physical volume "${args[0]}" successfully wiped.`);
  },
  lvs: (vm, _a, io) => {
    io.out('  LV    VG    Attr       LSize   Pool Origin Data%');
    for (const vg of Object.values(vm.vgs)) for (const lv of vg.lvs) io.out(`  ${lv.name.padEnd(5)} ${vg.name.padEnd(5)} -wi-a----- ${(lv.sizeMiB / 1024).toFixed(2)}g`);
  },
  vgs: (vm, _a, io) => { io.out('  VG    #PV #LV #SN Attr   VSize  VFree'); for (const vg of Object.values(vm.vgs)) io.out(`  ${vg.name.padEnd(5)} ${String(vg.pvs.length).padStart(3)} ${String(vg.lvs.length).padStart(3)}   0 wz--n- ${(totalVgSize(vm, vg) / 1024).toFixed(2)}g ${(vg.freeMiB / 1024).toFixed(2)}g`); },
  pvs: (vm, _a, io) => { io.out('  PV    VG    Fmt  Attr PSize  PFree'); for (const d of vm.disks) for (const p of d.parts) if (p.pvUsedBy) io.out(`  /dev/${p.name.padEnd(5)} ${(p.pvUsedBy === '_free' ? '' : p.pvUsedBy).padEnd(5)} lvm2 a--  ${(p.sizeMiB / 1024).toFixed(2)}g 0`); },

  // ---------- SELinux ----------
  getenforce: (vm, _a, io) => io.out(vm.selinux.runtime),
  setenforce: (vm, args, io) => {
    const v = args[0];
    const mapped = v === '0' || /^permissive$/i.test(v) ? 'Permissive' : v === '1' || /^enforcing$/i.test(v) ? 'Enforcing' : null;
    if (!mapped) { io.err('usage: setenforce [ Enforcing | Permissive | 1 | 0 ]'); io.code(1); return; }
    vm.selinux.runtime = mapped;
  },
  sestatus: (vm, _a, io) => io.out(`SELinux status:                 enabled`, `SELinuxfs mount:                /sys/fs/selinux`, `SELinux root directory:         /etc/selinux`, `Loaded policy name:             targeted`, `Current mode:                   ${vm.selinux.runtime.toLowerCase()}`, `Mode from config file:          ${vm.selinux.config}`, `Policy MLS status:              enabled`),
  getsebool: (vm, args, io) => {
    if (args[0] === '-a') { const def = DEFAULT_BOOLS; io.out(...Object.entries(vm.selinux.booleans).map(([k, v]) => `${k} --> ${v.runtime ? 'on' : 'off'}`), ...Object.entries(def).filter(([k]) => !vm.selinux.booleans[k]).map(([k, v]) => `${k} --> ${v}`)); return; }
    const b = args[0]; const val = vm.selinux.booleans[b]?.runtime ?? DEFAULT_BOOLS[b] === 'on';
    if (DEFAULT_BOOLS[b] === undefined && vm.selinux.booleans[b] === undefined) { io.err(`Error getting value for boolean '${b}'`); io.code(1); return; }
    io.out(`${b} --> ${val ? 'on' : 'off'}`);
  },
  setsebool: (vm, args, io) => {
    const perm = args.includes('-P');
    const assignment = args.filter(a => !a.startsWith('-')).join(' ').trim();
    const m = assignment.match(/^([\w.]+)\s*(=|->)?\s*(on|off|1|0|true|false)$/i);
    if (!m) { io.err('setsebool: could not parse assignment'); io.code(1); return; }
    const name = m[1]; const val = /^(on|1|true)$/i.test(m[3]);
    const entry = vm.selinux.booleans[name] ?? (vm.selinux.booleans[name] = { runtime: DEFAULT_BOOLS[name] === 'on', permanent: DEFAULT_BOOLS[name] === 'on' });
    entry.runtime = val;
    if (perm) entry.permanent = val;
    else io.out(`(warning: runtime-only change — reverts on reboot)`);
  },
  semanage: (vm, args, io) => {
    const kind = args[0];
    const op = args[1] ?? args.find(a => ['-a', '-l', '-d', '-m'].includes(a));
    if (kind === 'fcontext') {
      if (args.includes('-l')) { if (vm.selinux.fcontextRules.length) io.out(...vm.selinux.fcontextRules.map(r => `${r.pattern.replace(/\(/g, '\\(').replace(/\)/g, '\\)')} all files          system_u:object_r:${r.type}:s0`)); return; }
      if (args.includes('-a')) {
        const tIdx = args.indexOf('-t'); const type = args[tIdx + 1];
        const pattern = args.find((a, i) => i > 0 && (a.startsWith('/') || a.startsWith('~')));
        if (!type || !pattern) { io.err('semanage: usage: semanage fcontext -a -t TYPE PATH'); io.code(1); return; }
        if (vm.selinux.fcontextRules.some(r => r.pattern === pattern)) { io.err(`ValueError: File context definition already exists`); io.code(1); return; }
        vm.selinux.fcontextRules.push({ pattern, type });
        io.out(`(fcontext rule added for ${pattern} → ${type})`);
        return;
      }
      if (args.includes('-d')) { const pattern = args.find(a => a.startsWith('/')); vm.selinux.fcontextRules = vm.selinux.fcontextRules.filter(r => r.pattern !== pattern); return; }
    }
    if (kind === 'port') {
      if (args.includes('-l')) { io.out(...KNOWN_PORTS.map(p => `${p}`), ...vm.selinux.ports.map(p => `${p.type}_port_t  tcp  ${p.port}`)); return; }
      if (args.includes('-a')) {
        const tIdx = args.indexOf('-t'); const type = args[tIdx + 1];
        const pIdx = args.indexOf('-p'); const proto = (args[pIdx + 1] as 'tcp' | 'udp') ?? 'tcp';
        const port = parseInt(args[args.length - 1]);
        if (!type || isNaN(port)) { io.err('semanage: usage: semanage port -a -t TYPE -p tcp PORT'); io.code(1); return; }
        if (vm.selinux.ports.some(p => p.port === port)) { io.err(`ValueError: Port ${port}/tcp already defined`); io.code(1); return; }
        vm.selinux.ports.push({ port, proto, type: type.replace(/_port_t$/, '') + '_port_t' });
        io.out(`(port ${port}/${proto} labelled ${type})`);
        return;
      }
    }
    io.err(`semanage: unknown operation`); io.code(1);
  },
  restorecon: (vm, args, io, ctx) => {
    const { f, pos } = parseFlags(args, { R: {}, v: {} });
    for (const raw of pos) {
      for (const p of collectPaths(vm, resolvePath(vm, raw, ctx.cwd), !!f.R)) {
        const file = getFile(vm, p); if (!file) continue;
        const newCtx = defaultCtxFor(vm, p);
        if (f.v && file.selinux !== newCtx) io.out(`Relabeled ${p} from ${file.selinux ?? 'unlabeled_t'} to ${newCtx}`);
        file.selinux = newCtx;
      }
    }
  },
  chcon: (vm, args, io, ctx) => {
    const tIdx = args.indexOf('-t'); const type = args[tIdx + 1];
    const path = args[args.length - 1];
    const p = resolvePath(vm, path, ctx.cwd);
    const file = getFile(vm, p);
    if (!file) { io.err(`chcon: cannot access '${path}': No such file or directory`); io.code(1); return; }
    file.selinux = type + ':s0';
    io.out('(context changed — note: chcon changes do NOT survive a relabel)');
  },
  sealert: (vm, _a, io) => { void vm; io.out('(sealert browser: SELinux denials would be listed here — check /var/log/audit/audit.log in the exam)'); },
  ausearch: (vm, args, io) => {
    void args;
    const denied = vm.selinux.ports.some(p => p.port === 0);
    io.out(`----`, `type=AVC msg=audit(1735732801.234:567): avc:  denied  { name_bind } for  pid=2345 comm="httpd" src=8443 scontext=system_u:system_r:httpd_t:s0 tcontext=system_u:object_r:unlabeled_port_t:s0 tclass=tcp_socket`, denied ? '' : '');
  },

  // ---------- boot / grub ----------
  grubby: (vm, args, io) => {
    // support both `--update-kernel=ALL --args="..."` and separated forms
    const kv: Record<string, string | true> = {};
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a.startsWith('--') && a.includes('=')) kv[a.slice(2).split('=')[0]] = a.slice(2).split('=').slice(1).join('=');
      else if (a.startsWith('--')) kv[a.slice(2)] = args[++i] ?? 'true';
    }
    const info = () => io.out(`index=0`, `kernel=/boot/vmlinuz-6.12.0-0.el10.x86_64`, `args="ro ${vm.kernelArgs.join(' ')}"`, `root=/dev/mapper/rhel-root`, `title=Red Hat Enterprise Linux (6.12.0-0.el10.x86_64) 10.0`);
    if (kv['info'] !== undefined) { info(); return; }
    if (kv['update-kernel'] !== undefined) {
      const kernel = String(kv['update-kernel']);
      if (kv['args'] !== undefined) {
        const newArgs = String(kv['args']).split(' ').filter(Boolean);
        for (const a of newArgs) { const key = a.split('=')[0]; vm.kernelArgs = vm.kernelArgs.filter(k => k.split('=')[0] !== key); vm.kernelArgs.push(a); }
        if (kernel === 'ALL') io.out('(kernel args updated persistently across all kernels)'); else io.out('(kernel args updated)');
      }
      if (kv['remove-args'] !== undefined) {
        const remove = String(kv['remove-args']).split(' ').filter(Boolean);
        vm.kernelArgs = vm.kernelArgs.filter(k => !remove.some(r => k.split('=')[0] === r));
        io.out('(kernel args removed)');
      }
      return;
    }
    if (kv['default-kernel'] !== undefined) { info(); return; }
  },
  'grub2-mkconfig': (vm, args, io) => {
    io.out(`Generating grub configuration file ...`, `Found linux image: /boot/vmlinuz-6.12.0-0.el10.x86_64`, `done`);
    const cfg = vm.files['/etc/default/grub']?.content ?? '';
    const m = cfg.match(/GRUB_CMDLINE_LINUX="(.*)"/);
    if (m) { vm.kernelArgs = m[1].split(' ').filter(Boolean); }
    void args;
  },

  // ---------- editor openers ----------
  vim: (vm, args, io, ctx, result) => { openFileEditor(vm, args, io, ctx, result, 'vim'); },
  nano: (vm, args, io, ctx, result) => { openFileEditor(vm, args, io, ctx, result, 'nano'); },
  vi: (vm, args, io, ctx, result) => { openFileEditor(vm, args, io, ctx, result, 'vim'); },

  // ---------- misc ----------
  man: (_vm, args, io) => {
    const page = MAN_PAGES[args[0]];
    if (!page) { io.err(`No manual entry for ${args[0]}`); io.code(1); return; }
    io.out(`${page.name.toUpperCase()}(1)`, '', ...page.synopsis.map(s => s), '', ...page.body.flatMap(s => [`  ${s.heading}`, ...s.lines.map(l => '    ' + l), '']));
  },
  sed: (vm, args, io, ctx) => {
    const inplace = args.includes('-i');
    const scriptTok = args.find(a => !a.startsWith('-'));
    if (!scriptTok) { io.err('sed: no script given'); io.code(1); return; }
    // delete command: /pattern/d — alternate delimiters supported: \cREc, |pat|d, ,pat,d
    const delMatch = scriptTok.match(/^\\?([/.|,])([\s\S]*)\1d$/);
    if (delMatch) {
      const re = new RegExp(delMatch[2]);
      const files = args.filter(a => !a.startsWith('-') && a !== scriptTok);
      for (const f of files) {
        const p = resolvePath(vm, f, ctx.cwd);
        const file = getFile(vm, p);
        if (!file) { io.err(`sed: can't read ${f}`); io.code(2); continue; }
        if (inplace) file.content = (file.content ?? '').split('\n').filter(l => !re.test(l)).join('\n');
        else io.out(...(file.content ?? '').split('\n').filter(l => !re.test(l)));
      }
      return;
    }
    const delim = scriptTok[1];
    const parts = scriptTok.slice(2).split(delim);
    if (!/^s/.test(scriptTok) || parts.length < 2) { io.err(`sed: unterminated 's' command`); io.code(1); return; }
    const [, pattern, repl] = ['', parts[0], parts[1]]; void repl; void pattern;
    const flags = (parts[2] ?? '').replace(/[^gi]/g, '');
    const files = args.filter(a => !a.startsWith('-') && a !== scriptTok);
    for (const f of files) {
      const p = resolvePath(vm, f, ctx.cwd);
      const file = getFile(vm, p);
      if (!file) { io.err(`sed: can't read ${f}: No such file or directory`); io.code(2); continue; }
      const re = new RegExp(parts[0], flags);
      const outLines = (file.content ?? '').split('\n').map(l => l.replace(re, parts[1].replace(/\\n/g, '\n')));
      if (inplace) { file.content = outLines.join('\n'); }
      else io.out(...outLines);
    }
  },
  info: (_vm, args, io) => { void args; io.out('(use `man <cmd>` in the simulator — info nodes available in the real exam)'); },
  whatis: (_vm, args, io) => { const p = MAN_PAGES[args[0]]; p ? io.out(`${args[0]} (1) - ${p.synopsis[0]}`) : (io.err(`${args[0]}: nothing appropriate.`), io.code(1)); },
  'man -k': (_vm, args, io) => { const q = args[0]; io.out(...Object.values(MAN_PAGES).filter(p => p.name.includes(q)).map(p => `${p.name} (1) - ${p.synopsis[0]}`)); },
  apropos: (_vm, args, io) => { const q = args[0] ?? ''; io.out(...Object.values(MAN_PAGES).filter(p => p.name.includes(q) || p.synopsis.join(' ').includes(q)).map(p => `${p.name} (1) - ${p.synopsis[0]}`)); },
  find: (vm, args, io, ctx) => findHandler(vm, args, io, ctx),
  stat: (vm, args, io, ctx) => {
    const p = resolvePath(vm, args[0], ctx.cwd);
    const f = getFile(vm, p);
    if (!f) { io.err(`stat: cannot statx '${args[0]}': No such file or directory`); io.code(1); return; }
    io.out(`  File: ${p}`, `  Size: 1024        Blocks: 8          IO Block: 4096   ${f.type}`, `Device: fd0h      Inode: ${(f.hardlinks ?? 1) * 131}       Links: ${f.hardlinks ?? 1}`, `Access: (0${(f.mode ?? 0o644).toString(8)}/${modeString(f.mode, f.type)})  Uid: ${(vm.users[f.owner ?? 'root']?.uid ?? 0)}/(${f.owner})   Gid: ${(Object.values(vm.groups).find(g => g.name === f.group)?.gid ?? 0)}/(${f.group})`, `Context: ${f.selinux ?? 'unlabeled_t:s0'}`);
  },
  df: (vm, _a, io) => {
    io.out('Filesystem              1K-blocks     Used Available Use% Mounted on');
    io.out('/dev/vda3                17811456  2048120  15763336  12% /');
    for (const [t, m] of Object.entries(vm.activeMounts)) { const blk = findBlockByMount(vm, t); io.out(`${m.source.padEnd(23)} ${String((blk?.sizeMiB ?? 1024) * 1024).padStart(9)} ${String((blk?.sizeMiB ?? 1024) * 102 / 10 | 0).padStart(9)} ${String((blk?.sizeMiB ?? 1024) * 921 / 10 | 0).padStart(9)}  ${Math.round((blk?.sizeMiB ?? 1024) * 0.11)}% ${t}`); }
  },
  du: (vm, args, io, ctx) => { const p = resolvePath(vm, args.find(a => !a.startsWith('-')) ?? '.', ctx.cwd); io.out(`1024\t${p}`); },
  showmount: (vm, args, io) => { io.out(`Export list for ${args[0] ?? 'server'}:`, `/${'shares'} *`); void vm; },
  sshd: (_vm, args, io) => { void args; io.out('(sshd test-mode: config validated)'); },
};

// alias for `man -k`
HANDLERS['man'] = ((vm, args, io) => {
  if (args[0] === '-k' || args[0] === 'apropos') { HANDLERS.apropos(vm, args.slice(1), io, emptyCtx(), { stdout: [], stderr: [], code: 0 }); return; }
  const page = MAN_PAGES[args[0]];
  if (!page) { io.err(`No manual entry for ${args[0]}`); io.code(1); return; }
  io.out(`${page.name.toUpperCase()}(1)`, '', ...page.synopsis, '', ...page.body.flatMap(s => [`  ${s.heading}`, ...s.lines.map(l => '    ' + l), '']));
}) as Handler;

// ============================================================
// supporting functions
// ============================================================
interface NMConnLite { id: string; iface: string; type: 'ethernet'; ipv4: { method: 'manual' | 'auto' | 'disabled'; addr?: string; prefix?: number; gw?: string; dns: string[] }; ipv6: { method: 'manual' | 'auto' | 'disabled'; addr?: string; prefix?: number; gw?: string; dns: string[] }; autoconnect: boolean; keyfileWritten?: string; active: boolean; }

function emptyConn(id: string, iface: string): NMConnLite {
  return { id, iface, type: 'ethernet', ipv4: { method: 'auto', dns: [] }, ipv6: { method: 'auto', dns: [] }, autoconnect: true, active: false };
}
let uuidCounter = 100;
function uuidStr(): string { return `${(uuidCounter++).toString(16)}a${uuidCounter.toString(16)}b-c1d2-e3f4-a5b6-c7d8e9f0a1b2`; }
function writeKeyfile(vm: RhelVM, c: NMConnLite): void {
  const path = `/etc/NetworkManager/system-connections/${c.id}.nmconnection`;
  const lines = [`[connection]`, `id=${c.id}`, `type=ethernet`, `interface-name=${c.iface}`, `autoconnect=${c.autoconnect ? 'yes' : 'no'}`, ``, `[ipv4]`, `method=${c.ipv4.method}`, ...(c.ipv4.addr ? [`addresses=${c.ipv4.addr}/${c.ipv4.prefix}`, ...(c.ipv4.gw ? [`gateway=${c.ipv4.gw}`] : []), ...(c.ipv4.dns.length ? [`dns=${c.ipv4.dns.join(';')}`] : [])] : []), ``, `[ipv6]`, `method=${c.ipv6.method}`, ...(c.ipv6.addr ? [`addresses=${c.ipv6.addr}/${c.ipv6.prefix}`] : [])];
  writeFile(vm, path, lines.join('\n') + '\n', { mode: 0o600, selinux: 'NetworkManager_t:s0' });
  c.keyfileWritten = path;
}
function openFileEditor(vm: RhelVM, args: string[], io: IO, ctx: ExecCtx, result: ExecResult, _tool: string): void {
  const path = resolvePath(vm, args[0] ?? '', ctx.cwd);
  const existing = getFile(vm, path);
  if (existing?.type === 'dir') { io.err(`vim: ${args[0]}: Is a directory`); io.code(1); return; }
  result.editor = path;
  io.out(`(opened ${path} in editor — Ctrl+S to save, Esc to close)`);
  void existing;
}
HANDLERS.visudo = ((vm, args, io, ctx, result) => {
  // support combined flags: -c, -f FILE, -cf FILE
  let check = false, file = '/etc/sudoers';
  const remaining: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-c' || /^-[a-z]*c[a-z]*$/.test(a) && a.length > 1 && !a.startsWith('--')) check = true;
    if (a === '-f' || /^-[a-z]*f[a-z]*$/.test(a) && a.length > 1 && !a.startsWith('--')) { file = args[++i] ?? file; continue; }
    if (!a.startsWith('-')) remaining.push(a);
  }
  if (check) {
    const content = file === '/etc/sudoers' ? vm.files['/etc/sudoers']?.content ?? '' : vm.sudoersD[basename(file)] ?? getFile(vm, resolvePath(vm, file, ctx.cwd))?.content ?? '';
    if (!content.trim()) { io.err(`${file}: no content`); io.code(1); return; }
    for (const line of content.split('\n').filter(l => l.trim() && !l.trim().startsWith('#'))) {
      if (!/^[%!~]?[\w.\-]+\s+(ALL|[\w.\-]+)=\(?[\w,\s]*\)?\s*(NOPASSWD:\s*)?[\w/]+/.test(line)) { io.err(`${file}: syntax error near line '${line.slice(0, 40)}'`); io.code(1); return; }
    }
    io.out(`${file}: parsed OK`);
    return;
  }
  result.editor = file;
  if (file === '/etc/sudoers') { vm.files['/etc/sudoers'] = vm.files['/etc/sudoers'] ?? { type: 'file', owner: 'root', group: 'root', mode: 0o440, content: '## /etc/sudoers\n%wheel\tALL=(ALL) ALL\n' }; }
  else { ensureParents(vm, file); vm.sudoersD[basename(file)] = vm.sudoersD[basename(file)] ?? ''; vm.files[file] = vm.files[file] ?? { type: 'file', owner: 'root', group: 'root', mode: 0o440, content: '' }; }
  io.out(`(opened ${file} — save writes the file; run visudo -c${file !== '/etc/sudoers' ? ' -f ' + file : ''} to verify)`);
}) as Handler;

function groupOfUser(vm: RhelVM, user: string): string {
  const u = vm.users[user]; if (!u) return 'root';
  return Object.values(vm.groups).find(g => g.gid === u.gid)?.name ?? 'root';
}
function nextUid(vm: RhelVM): number { return Math.max(1000, ...Object.values(vm.users).map(u => u.uid)) + 1; }
function nextGid(vm: RhelVM): number { return Math.max(1000, ...Object.values(vm.groups).map(g => g.gid)) + 1; }
function nextAtId(vm: RhelVM): number { return Math.max(0, ...vm.atQueue.map(j => j.id)) + 1; }
function ver(pkg: string): string { return pkg.length % 3 === 0 ? '2.4.6' : pkg.length % 3 === 1 ? '1.21.1' : '3.0.2'; }
function modeTri(mode: number, r: number, w: number, b: number): string {
  return `${mode & r ? 'r' : '-'}${mode & w ? 'w' : '-'}${mode & b ? (b === 0o100 ? 'x' : b === 0o10 ? 'x' : 'x') : '-'}`;
}
function computeMask(file: VFile): string {
  const group = file.mode ? modeTri(file.mode, 0o40, 0o20, 0o10) : 'rwx';
  const acls = Object.entries(file.acl ?? {}).filter(([k]) => k.startsWith('user:') || k.startsWith('group:'));
  let mask = group;
  for (const [, v] of acls) if (v > mask) mask = v;
  return mask;
}
function collectPaths(vm: RhelVM, p: string, recursive: boolean): string[] {
  const f = getFile(vm, p);
  if (!f) return [];
  if (!recursive || f.type !== 'dir') return [p];
  return Object.keys(vm.files).filter(k => k === p || k.startsWith(p + '/'));
}
function lsLine(vm: RhelVM, f: VFile, path: string, withCtx: boolean, human = false): string {
  const owner = f.owner ?? 'root';
  const grp = f.group ?? 'root';
  const size = f.type === 'dir' ? 4096 : (f.content?.length ?? 0);
  const sizeStr = human
    ? (size >= 1048576 ? (size / 1048576).toFixed(1) + 'M' : size >= 1024 ? (size / 1024).toFixed(size % 1024 ? 1 : 0) + 'K' : String(size))
    : String(size);
  const links = String(f.hardlinks ?? 1);
  const base = `${modeString(f.mode, f.type)} ${'.'.repeat(1)}${links.padStart(2)} ${owner.padEnd(8)} ${grp.padEnd(8)} ${sizeStr.padStart(7)} Nov 30 09:00 ${basename(path)}`;
  return withCtx ? `${(f.selinux ?? 'unlabeled_t:s0').padEnd(28)} ${base}` : base;
}
function applySym(mode: number, who: 'u' | 'g' | 'o', op: string, bits: number, clause: string): number {
  const shift = who === 'u' ? 6 : who === 'g' ? 3 : 0;
  const specialShift = who === 'u' ? 10 : who === 'g' ? 9 : 8;
  const cur = mode;
  const mask = 0o7 << shift;
  let cls = (cur >> shift) & 0o7;
  let want = 0;
  for (const c of clause) { if (c === 'r') want |= 4; else if (c === 'w') want |= 2; else if (c === 'x') want |= 1; else if (c === 'X') want |= (cls & 1); }
  if (op === '+') cls |= want;
  else if (op === '=') cls = want;
  else cls &= ~want;
  let out = (cur & ~mask) | (cls << shift);
  // special bits
  if (clause.includes('s')) { if (who === 'u') out |= 0o4000; if (who === 'g') out |= 0o2000; }
  if (clause.includes('t') && who === 'o') out |= 0o1000;
  if (op === '=' && who === 'o' && !clause.includes('t')) out &= ~0o1000;
  if (op === '-' ) { if (who === 'u') out &= ~0o4000; if (who === 'g') out &= ~0o2000; if (who === 'o') out &= ~0o1000; }
  void bits;
  return out;
}
function parseSize(s: string): number { const m = s.match(/^(\d+)(M|m|G|g)?$/); if (!m) return 4; const v = parseInt(m[1]); return m[2]?.toLowerCase() === 'g' ? v * 1024 : v; }
const findBlock = findBlockDev;
function lvOf(vm: RhelVM, blk: Partition | LogicalVolume): LogicalVolume | undefined { void vm; return (blk as any).vg ? blk as LogicalVolume : undefined; }
function resolveLv(vm: RhelVM, ref: string): LogicalVolume | undefined { const b = findBlockDev(vm, ref); return b && 'vg' in b ? b as LogicalVolume : undefined; }
function mkfsHandler(vm: RhelVM, args: string[], io: IO, fs: string): void {
  const fIdx = args.indexOf('-L'); const label = fIdx >= 0 ? args[fIdx + 1] : undefined;
  const dev = args.find(a => a.startsWith('/dev/')) ?? args.find(a => /vdb\d|mapper/.test(a));
  const blk = findBlock(vm, dev ?? '');
  if (!blk) { io.err(`mkfs.${fs}: No such file or directory while trying to determine filesystem size`); io.code(1); return; }
  if ((blk as any).mountedAt && fs !== 'xfs') { /* allow */ }
  blk.fs = fs; blk.label = label;
  if (lvOf(vm, blk)) { (blk as any).fs = fs; }
  io.out(`meta-data: ${dev ?? ''}  blocks=${((blk.sizeMiB ?? 0) * 256)}`, fs === 'xfs' ? `Creating XFS filesystem with ${label ? 'label ' + label : 'no label'}` : `Creating ${fs} filesystem with ${label ? 'label ' + label : 'no label'}, 256 blocks/node`);
}
function entryResolvesPub(vm: RhelVM, e: { source: string; target: string; fstype: string }): boolean {
  if (e.fstype === 'nfs' || e.source.includes(':')) return true;
  const blk = findBlock(vm, e.source);
  return !!blk;
}
function compressHandler(vm: RhelVM, args: string[], io: IO, ctx: ExecCtx, ext: string): void {
  const { pos } = parseFlags(args, { k: {}, d: {} });
  for (const a of pos) {
    const p = resolvePath(vm, a, ctx.cwd);
    const file = getFile(vm, p);
    if (!file) { io.err(`${ext === 'gz' ? 'gzip' : ext === 'bz2' ? 'bzip2' : 'xz'}: ${a}: No such file or directory`); io.code(1); continue; }
    if (args.includes('-d')) {
      const src = p.replace(/\.(gz|bz2|xz)$/, '');
      writeFile(vm, src, file.content ?? '');
      delete vm.files[p];
      continue;
    }
    writeFile(vm, p + '.' + ext, file.content ?? '', { selinux: defaultCtxFor(vm, p + '.' + ext) });
    if (!args.includes('-k')) delete vm.files[p];
  }
}
function dnfHandler(vm: RhelVM, args: string[], io: IO, ctx: ExecCtx): void {
  const sub = args[0];
  const pkgs = args.slice(1).filter(a => !a.startsWith('-'));
  switch (sub) {
    case 'install':
      for (const p of pkgs) {
        if (vm.installed.includes(p)) { io.err(`Package ${p}-${ver(p)}-1.el10.x86_64 is already installed.`); continue; }
        const avail = DNF_AVAILABLE[p];
        if (!avail && !vm.repos.length) { io.err(`Error: Unable to find a match: ${p}`); io.code(1); continue; }
        if (!avail) { io.err(`Error: Unable to find a match: ${p}`); io.code(1); continue; }
        vm.installed.push(p);
        (avail.services ?? []).forEach(s => { vm.services[s] = { enabled: false, active: false, masked: false }; });
        if (p === 'httpd' && !vm.files['/etc/httpd/conf/httpd.conf']) {
          ensureParents(vm, '/etc/httpd/conf/httpd.conf');
          vm.files['/etc/httpd/conf/httpd.conf'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'ServerRoot "/etc/httpd"\nListen 80\nDocumentRoot "/var/www/html"\n<Directory "/var/www/html">\n    AllowOverride None\n    Require all granted\n</Directory>\n', selinux: 'httpd_config_t:s0' };
        }
        io.out(`Dependencies resolved.`, `===============================================================================`, ` Package        Architecture  Version            Repository          Size`, `===============================================================================`, `Installing:`, ` ${p.padEnd(14)} x86_64        ${ver(p)}-1.el10         ${avail.repo ?? 'appstream'}       1.2 M`, `===============================================================================`, `Installing Packages:`, ...avail.services?.map(s => `warning: ${s} is not enabled — run systemctl enable --now ${s}`) ?? [], `Complete!`);
      }
      break;
    case 'remove':
      for (const p of pkgs) {
        if (!vm.installed.includes(p)) { io.err(`Error: Problem: package ${p} is not installed`); io.code(1); continue; }
        vm.installed = vm.installed.filter(x => x !== p);
        io.out(`Dependencies resolved.`, `Removing: ${p}  x86_64  ${ver(p)}-1.el10`, `Complete!`);
      }
      break;
    case 'update': case 'upgrade': io.out(`Nothing to do.`, `Complete!`); break;
    case 'search': io.out(...pkgs.flatMap(p => Object.entries(DNF_AVAILABLE).filter(([k, v]) => k.includes(p) || (v.summary ?? '').includes(p)).map(([k, v]) => `${k} : ${v.summary ?? ''}`))); break;
    case 'provides': { const q = pkgs[0]; io.out(...Object.entries(DNF_AVAILABLE).filter(([, v]) => (v.provides ?? []).some(pr => q.includes(pr.replace(/\*/g, '')))).map(([k, v]) => `${k}-${ver(k)}-1.el10.x86_64 : ${v.summary ?? ''}`)); break; }
    case 'repolist': io.out('repo id        repo name', ...Object.entries(vm.repos).map(([id, r]) => `${id.padEnd(14)} ${r.baseurl.slice(0, 40)}`)); if (!Object.keys(vm.repos).length) io.err('(no repositories configured — see Day 5)'); break;
    case 'list': if (args.includes('installed')) io.out(...vm.installed.map(p => `${p}.${'x86_64'.padEnd(6)} ${ver(p)}-1.el10`)); else io.out(...Object.entries(DNF_AVAILABLE).map(([k, v]) => `${k}.${'x86_64'.padEnd(6)} ${ver(k)}-1.el10  ${v.repo ?? 'appstream'}`)); break;
    case 'group': if (args.includes('install')) { pkgs.filter(p => p !== 'install').forEach(p => { vm.installed.push(p); io.out(`Group installed: ${p}`); }); } else io.out('Available Groups: Development Tools, System Tools'); break;
    case 'module': io.out('Hint: modules exist on AppStream; simulator tracks plain packages'); break;
    case 'clean': io.out('14 files removed'); break;
    default: io.err(`dnf: Unknown command: ${sub}`); io.code(1);
  }
  void ctx;
}
const DNF_AVAILABLE: Record<string, { repo?: string; summary?: string; services?: string[]; provides?: string[] }> = {
  'httpd': { repo: 'appstream', summary: 'Apache HTTP Server', services: ['httpd'], provides: ['/etc/httpd', 'httpd.service'] },
  'mod_ssl': { repo: 'appstream', summary: 'SSL/TLS module for the Apache HTTP Server' },
  'vsftpd': { repo: 'appstream', summary: 'Very Secure Ftp Daemon', services: ['vsftpd'] },
  'nfs-utils': { repo: 'baseos', summary: 'NFS utilities and supporting clients and daemons', services: ['nfs-server'], provides: ['mount.nfs'] },
  'autofs': { repo: 'appstream', summary: 'A tool for automatically mounting and unmounting filesystems', services: ['autofs'], provides: ['automount'] },
  'cifs-utils': { repo: 'baseos', summary: 'Utilities for mounting and working with CIFS' },
  'samba': { repo: 'baseos', summary: 'Server and Client software to interoperate with Windows' },
  'cockpit': { repo: 'appstream', summary: 'Web console for Linux servers', services: ['cockpit.socket'] },
  'mariadb-server': { repo: 'appstream', summary: 'MariaDB server and related tools', services: ['mariadb'] },
  'dnf-utils': { repo: 'appstream', summary: 'Yum-utils compatibility layer' },
  'policycoreutils-python-utils': { repo: 'appstream', summary: 'SELinux policy core python utilities (semanage, audit2allow)' },
  'setroubleshoot-server': { repo: 'appstream', summary: 'SELinux troubleshooting (sealert)' },
  'tuned': { repo: 'baseos', summary: 'A dynamic adaptive system tuning daemon', services: ['tuned'] },
  'chrony': { repo: 'baseos', summary: 'An NTP client/server' },
  'rsync': { repo: 'baseos', summary: 'A program for synchronizing files over a network' },
  'tar': { repo: 'baseos', summary: 'GNU file archiving program' },
  'bzip2': { repo: 'baseos', summary: 'File compression using Burrows-Wheeler transform' },
  'xz': { repo: 'baseos', summary: 'XZ-format compression utilities' },
  'lvm2': { repo: 'baseos', summary: 'Userland logical volume management tools', provides: ['lvcreate', 'pvcreate'] },
  'gfs2-utils': { repo: 'appstream', summary: 'GFS2 filesystem utilities' },
};
const KNOWN_UNITS: Record<string, true> = { sshd: true, firewalld: true, chronyd: true, tuned: true, 'systemd-journald': true, crond: true, atd: true, NetworkManager: true, autofs: true, 'nfs-server': true, httpd: true, vsftpd: true, mariadb: true, cockpit: true };
const KNOWN_FW_SERVICES = ['ssh', 'http', 'https', 'ftp', 'dns', 'ntp', 'samba', 'nfs', 'mountd', 'rpc-bind', 'cockpit', 'dhcpv6-client', 'mdns', 'smtp', 'imap', 'pop3', 'telnet', 'mysql', 'nfs3'];
const KNOWN_PORTS = ['http_port_t  tcp  80, 81, 443, 488, 8008, 8009, 8443, 9000', 'ssh_port_t    tcp  22', 'ntp_port_t    udp  123'];
const DEFAULT_BOOLS: Record<string, 'on' | 'off'> = {
  'httpd_can_network_connect': 'off', 'httpd_enable_homedirs': 'off', 'httpd_can_network_relay': 'off',
  'ftpd_full_access': 'off', 'nfs_export_all_ro': 'on', 'nfs_export_all_rw': 'on',
  'selinuxuser_execstat': 'on', 'selinuxuser_execmod': 'on',
};

function findHandler(vm: RhelVM, args: string[], io: IO, ctx: ExecCtx): void {
  const rootIdx = args.findIndex(a => !a.startsWith('-') && (a.startsWith('/') || a.startsWith('.') || a === '~'));
  const root = rootIdx >= 0 ? resolvePath(vm, args[rootIdx] === '~' ? (ctx.user === 'root' ? '/root' : ctx.env.HOME) : args[rootIdx], ctx.cwd) : ctx.cwd;
  const rest = args.slice(rootIdx + 1);
  const get = (flag: string) => { const i = rest.indexOf(flag); return i >= 0 ? rest[i + 1] : undefined; };
  const name = get('-name');
  const type = get('-type');
  const user = get('-user');
  const group = get('-group');
  const size = get('-size');
  const perm = get('-perm');
  const newer = get('-newer');
  const execIdx = rest.indexOf('-exec');
  let results: string[] = [];
  const entries = Object.keys(vm.files).filter(k => k === root || k.startsWith(root === '/' ? '/' : root + '/'));
  for (const k of entries.length ? entries : [root]) {
    const f = vm.files[k]; if (!f) continue;
    if (name) {
      const rx = new RegExp('^' + name.replace(/\./g, '\\.').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
      if (!rx.test(basename(k))) continue;
    }
    if (type && !(type === 'f' ? f.type === 'file' : type === 'd' ? f.type === 'dir' : type === 'l' ? f.type === 'link' : true)) continue;
    if (user && f.owner !== user) continue;
    if (group && f.group !== group) continue;
    if (perm) { const want = perm.startsWith('-') ? parseInt(perm.slice(1), 8) : parseInt(perm, 8); if (perm.startsWith('-')) { if (((f.mode ?? 0) & want) !== want) continue; } else if ((f.mode ?? 0) !== want) continue; }
    if (size) { const m = size.match(/([+-]?)(\d+)(c|k|M)?/); const sz = f.content?.length ?? 4096; const want = parseInt(m![2]) * (m![3] === 'M' ? 1048576 : m![3] === 'k' || !m![3] ? 1024 : 1); if (m![1] === '+' && !(sz > want)) continue; if (m![1] === '-' && !(sz < want)) continue; }
    if (newer) { /* mocked: passes */ }
    results.push(k);
  }
  if (execIdx >= 0) {
    const cmdParts = rest.slice(execIdx + 1);
    const semi = cmdParts.findIndex(p => p === ';' || p === '\\;');
    const cmdToks = cmdParts.slice(0, semi < 0 ? cmdParts.length : semi);
    for (const r of [...results]) {
      const toks = cmdToks.map(t => t === '{}' ? r : t);
      const subIo = makeIO([]);
      const sub = toks.filter(t => t !== '-exec');
      const handler = HANDLERS[sub[0]];
      if (handler) handler(vm, sub.slice(1), subIo, ctx, DUMMY_RESULT);
    }
  }
  io.out(...(results.length ? results : []));
}

