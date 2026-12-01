// ============================================================
// Client-side SSH VM Bridge client & RhelVM snapshot hydrator
// ============================================================
import type { VmNodeConfig } from '../store';
import { freshVM, type RhelVM, type VFile, type Disk, type VolumeGroup, type NMConn } from './virtualSystem';
import { RNG } from './rng';

export interface BridgeHealth {
  ok: boolean;
  sshBin?: string;
  pid?: number;
  platform?: string;
  activeSessions?: number;
  version?: string;
  error?: string;
}

export interface VmNodeRuntime extends VmNodeConfig {
  /** Session-only passwords (kept in memory only, never persisted to localStorage) */
  password?: string;
  jumpPassword?: string;
}

export interface SetupKeyResult {
  ok: boolean;
  pubPath?: string;
  passwordless?: boolean;
  hostname?: string;
  note?: string;
  error?: string;
}

export interface VmTestResult {
  ok: boolean;
  hostname?: string;
  user?: string;
  os?: string;
  kernel?: string;
  needsPassword?: boolean;
  suggestedJumpViaExec?: boolean;
  error?: string;
}

export interface ProvisionOp {
  kind: 'group' | 'user' | 'mkdir' | 'file';
  name?: string;
  gid?: number;
  uid?: number;
  shell?: string;
  path?: string;
  content?: string;
  mode?: number;
  owner?: string;
  group?: string;
}

function baseUrl(url: string): string {
  return (url || 'http://127.0.0.1:8787').trim().replace(/\/+$/, '');
}

/** Public URL of the downloadable vm-bridge.mjs script in the deployed/dev app */
export function getBridgeScriptUrl(): string {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/rhcsa-forge/';
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://faisal-mz.github.io';
  return `${origin}${base.replace(/\/?$/, '/')}vm-bridge.mjs`;
}

export function getBridgeLaunchCommands(): { unix: string; powershell: string; scriptUrl: string } {
  const scriptUrl = getBridgeScriptUrl();
  return {
    scriptUrl,
    unix: `curl -fsSL "${scriptUrl}" -o vm-bridge.mjs && node vm-bridge.mjs`,
    powershell: `irm "${scriptUrl}" -OutFile vm-bridge.mjs; node vm-bridge.mjs`,
  };
}

function headers(token?: string): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token?.trim()) h['X-Bridge-Token'] = token.trim();
  return h;
}

async function postJson<T>(bridgeUrl: string, token: string, path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${baseUrl(bridgeUrl)}${path}`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json();
  if (!res.ok && !data?.error) throw new Error(`HTTP ${res.status}`);
  return data as T;
}

export async function checkBridgeHealth(bridgeUrl: string, token = ''): Promise<BridgeHealth> {
  try {
    const res = await fetch(`${baseUrl(bridgeUrl)}/api/health`, {
      method: 'GET',
      headers: token.trim() ? { 'X-Bridge-Token': token.trim() } : undefined,
    });
    const data = await res.json();
    return data as BridgeHealth;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Bridge unreachable' };
  }
}

export async function testVmNode(bridgeUrl: string, token: string, node: VmNodeRuntime): Promise<VmTestResult> {
  try {
    return await postJson<VmTestResult>(bridgeUrl, token, '/api/test', { node });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Bridge request failed' };
  }
}

export async function setupVmSshKey(bridgeUrl: string, token: string, node: VmNodeRuntime): Promise<SetupKeyResult> {
  try {
    return await postJson<SetupKeyResult>(bridgeUrl, token, '/api/setup-key', { node });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'SSH key setup failed' };
  }
}

export async function saveManagedSshConfig(bridgeUrl: string, token: string, nodes: VmNodeConfig[]): Promise<{ ok: boolean; path?: string; error?: string }> {
  try {
    return await postJson<{ ok: boolean; path?: string; error?: string }>(bridgeUrl, token, '/api/write-ssh-config', { nodes });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Failed writing ~/.ssh/config' };
  }
}

export interface StreamCallbacks {
  onOut: (text: string) => void;
  onErr: (text: string) => void;
  onDone: (info: { exitCode: number; user: string; host: string; cwd: string }) => void;
}

export async function execOnVmStream(
  bridgeUrl: string,
  token: string,
  sessionId: string,
  node: VmNodeConfig,
  command: string,
  cb: StreamCallbacks,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${baseUrl(bridgeUrl)}/api/exec`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({ sessionId, node, command }),
    signal,
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(errBody.error || `HTTP ${res.status}`);
  }
  if (!res.body) throw new Error('Bridge response had no stream body');

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let sawDone = false;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl = buf.indexOf('\n');
    while (nl !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) {
        const evt = JSON.parse(line);
        if (evt.type === 'out') cb.onOut(evt.text);
        else if (evt.type === 'err') cb.onErr(evt.text);
        else if (evt.type === 'done') {
          sawDone = true;
          cb.onDone({
            exitCode: Number(evt.exitCode ?? 0),
            user: String(evt.user ?? 'root'),
            host: String(evt.host ?? node.label),
            cwd: String(evt.cwd ?? '~'),
          });
        }
      }
      nl = buf.indexOf('\n');
    }
  }

  if (!sawDone) {
    cb.onDone({ exitCode: 0, user: 'root', host: node.label, cwd: '~' });
  }
}

export async function interruptVmSession(bridgeUrl: string, token: string, sessionId: string, node: VmNodeConfig): Promise<void> {
  await postJson(bridgeUrl, token, '/api/interrupt', { sessionId, node });
}

export async function resetVmSession(bridgeUrl: string, token: string, sessionId: string, node: VmNodeConfig): Promise<void> {
  await postJson(bridgeUrl, token, '/api/reset', { sessionId, node });
}

export async function readVmFile(bridgeUrl: string, token: string, node: VmNodeConfig, path: string): Promise<{ ok: boolean; exists: boolean; isDir: boolean; content: string; error?: string }> {
  return postJson(bridgeUrl, token, '/api/file/read', { node, path });
}

export async function writeVmFile(bridgeUrl: string, token: string, node: VmNodeConfig, path: string, content: string): Promise<{ ok: boolean; error?: string }> {
  return postJson(bridgeUrl, token, '/api/file/write', { node, path, content });
}

export async function inspectVm(bridgeUrl: string, token: string, node: VmNodeConfig, extraPaths: string[] = []): Promise<RhelVM> {
  const res = await postJson<{ ok: boolean; snapshot?: Record<string, unknown>; error?: string }>(
    bridgeUrl, token, '/api/inspect', { node, extraPaths },
  );
  if (!res.ok || !res.snapshot) throw new Error(res.error || 'Failed to inspect VM');
  return hydrateVmFromSnapshot(res.snapshot);
}

export async function provisionVm(bridgeUrl: string, token: string, node: VmNodeConfig, ops: ProvisionOp[]): Promise<void> {
  if (!ops.length) return;
  const res = await postJson<{ ok: boolean; error?: string }>(bridgeUrl, token, '/api/provision', { node, ops });
  if (!res.ok) throw new Error(res.error || 'Failed to stage lab prerequisites on VM');
}

export async function rebootVm(bridgeUrl: string, token: string, sessionId: string, node: VmNodeConfig): Promise<void> {
  const res = await postJson<{ ok: boolean; error?: string }>(bridgeUrl, token, '/api/reboot', { sessionId, node });
  if (!res.ok) throw new Error(res.error || 'Failed to reboot VM');
}

/** Convert a live VM JSON snapshot from /api/inspect into a full RhelVM model for the existing graders */
export function hydrateVmFromSnapshot(snap: Record<string, unknown>): RhelVM {
  const vm = freshVM(new RNG(1));

  if (typeof snap.hostname === 'string' && snap.hostname) {
    vm.hostname = snap.hostname;
  }
  if (snap.users && typeof snap.users === 'object') {
    vm.users = snap.users as RhelVM['users'];
  }
  if (snap.groups && typeof snap.groups === 'object') {
    vm.groups = snap.groups as RhelVM['groups'];
  }
  if (typeof snap.sudoWheelEnabled === 'boolean') {
    vm.sudoWheelEnabled = snap.sudoWheelEnabled;
  }
  if (snap.sudoersD && typeof snap.sudoersD === 'object') {
    vm.sudoersD = snap.sudoersD as Record<string, string>;
  }
  if (snap.files && typeof snap.files === 'object') {
    const rawFiles = snap.files as Record<string, Partial<VFile>>;
    const normalized: Record<string, VFile> = {};
    for (const [p, f] of Object.entries(rawFiles)) {
      normalized[p] = {
        type: f.type ?? 'file',
        owner: f.owner ?? 'root',
        group: f.group ?? 'root',
        mode: typeof f.mode === 'number' ? f.mode : 0o644,
        ...(f.content !== undefined ? { content: f.content } : {}),
        ...(f.target !== undefined ? { target: f.target } : {}),
        ...(f.selinux !== undefined ? { selinux: f.selinux } : {}),
        ...(f.hardlinks !== undefined ? { hardlinks: f.hardlinks } : {}),
        ...(f.acl !== undefined ? { acl: f.acl } : {}),
        ...(f.aclDefault !== undefined ? { aclDefault: f.aclDefault } : {}),
      };
    }
    vm.files = normalized;
  }
  if (snap.activeMounts && typeof snap.activeMounts === 'object') {
    vm.activeMounts = snap.activeMounts as RhelVM['activeMounts'];
  }
  if (Array.isArray(snap.disks)) {
    vm.disks = snap.disks as Disk[];
  }
  if (snap.vgs && typeof snap.vgs === 'object') {
    vm.vgs = snap.vgs as Record<string, VolumeGroup>;
  }
  if (snap.services && typeof snap.services === 'object') {
    vm.services = snap.services as RhelVM['services'];
  }
  if (snap.timers && typeof snap.timers === 'object') {
    vm.timers = snap.timers as RhelVM['timers'];
  }
  if (typeof snap.defaultTarget === 'string' && snap.defaultTarget) {
    vm.defaultTarget = snap.defaultTarget;
  }
  if (typeof snap.journalPersistent === 'boolean') {
    vm.journalPersistent = snap.journalPersistent;
  }
  if (snap.conns && typeof snap.conns === 'object') {
    vm.conns = snap.conns as Record<string, NMConn>;
  }
  if (snap.sshAuthorizedKeys && typeof snap.sshAuthorizedKeys === 'object') {
    vm.sshAuthorizedKeys = snap.sshAuthorizedKeys as Record<string, string[]>;
  }
  if (snap.firewall && typeof snap.firewall === 'object') {
    const fw = snap.firewall as Partial<RhelVM['firewall']>;
    const dz = fw.defaultZone || 'public';
    vm.firewall = {
      defaultZone: dz,
      activeZones: Array.isArray(fw.activeZones) && fw.activeZones.length ? fw.activeZones : [dz],
      zones: fw.zones && Object.keys(fw.zones).length ? fw.zones : { [dz]: { services: [], ports: [], richRules: [] } },
      runtimeZones: fw.runtimeZones && Object.keys(fw.runtimeZones).length ? fw.runtimeZones : { [dz]: { services: [], ports: [], richRules: [] } },
    };
  }
  if (snap.selinux && typeof snap.selinux === 'object') {
    const se = snap.selinux as Partial<RhelVM['selinux']>;
    vm.selinux = {
      runtime: se.runtime === 'Permissive' ? 'Permissive' : 'Enforcing',
      config: se.config === 'permissive' || se.config === 'disabled' ? se.config : 'enforcing',
      booleans: se.booleans ?? vm.selinux.booleans,
      fcontextRules: Array.isArray(se.fcontextRules) ? se.fcontextRules : [],
      ports: Array.isArray(se.ports) ? se.ports : [],
    };
  }
  if (snap.repos && typeof snap.repos === 'object') {
    vm.repos = snap.repos as RhelVM['repos'];
  }
  if (Array.isArray(snap.installed)) {
    vm.installed = snap.installed as string[];
  }
  if (typeof snap.tunedProfile === 'string') {
    vm.tunedProfile = snap.tunedProfile;
  }
  if (Array.isArray(snap.kernelArgs)) {
    vm.kernelArgs = snap.kernelArgs as string[];
  }
  if (snap.crontabs && typeof snap.crontabs === 'object') {
    vm.crontabs = snap.crontabs as Record<string, string>;
  }
  if (Array.isArray(snap.atQueue)) {
    vm.atQueue = snap.atQueue as RhelVM['atQueue'];
  }
  if (typeof snap.atAllow === 'boolean') vm.atAllow = snap.atAllow;
  if (typeof snap.atDeny === 'boolean') vm.atDeny = snap.atDeny;
  if (typeof snap.cronAllow === 'boolean') vm.cronAllow = snap.cronAllow;
  if (typeof snap.cronDeny === 'boolean') vm.cronDeny = snap.cronDeny;
  if (typeof snap.autorelabel === 'boolean') vm.autorelabel = snap.autorelabel;

  return vm;
}

/** Extract absolute Unix paths from setup + configFiles + prompt/solution strings so /api/inspect always collects them */
export function extractTaskPaths(
  setup?: (vm: RhelVM) => void,
  configFiles?: { path: string; content: string }[],
  texts: string[] = [],
): string[] {
  const paths = new Set<string>();
  const base = freshVM(new RNG(1));
  const staged = freshVM(new RNG(1));
  try {
    setup?.(staged);
    for (const p of Object.keys(staged.files)) {
      if (!base.files[p] || base.files[p].content !== staged.files[p].content) {
        paths.add(p);
      }
    }
  } catch { /* ignore setup errors during path discovery */ }

  for (const cf of configFiles ?? []) {
    if (cf.path.startsWith('/')) paths.add(cf.path);
  }

  const re = /(?:^|[\s'"`(])(\/(?:etc|root|home|srv|mnt|opt|tmp|var|usr)\/[A-Za-z0-9._\-/*]+)/g;
  for (const t of texts) {
    if (!t) continue;
    let m: RegExpExecArray | null;
    while ((m = re.exec(t)) !== null) {
      const cleaned = m[1].replace(/[.,;:!?)]+$/, '');
      if (cleaned && !cleaned.includes('*')) paths.add(cleaned);
    }
  }
  return [...paths];
}

/** Diff setup(vm) + configFiles against freshVM to produce safe provisioning operations for a real VM */
export function computeProvisionOps(
  setup?: (vm: RhelVM) => void,
  configFiles?: { path: string; content: string }[],
): ProvisionOp[] {
  const base = freshVM(new RNG(1));
  const staged = freshVM(new RNG(1));
  try {
    setup?.(staged);
  } catch {
    return [];
  }

  const ops: ProvisionOp[] = [];
  for (const [gname, g] of Object.entries(staged.groups)) {
    if (!base.groups[gname]) {
      ops.push({ kind: 'group', name: gname, gid: g.gid });
    }
  }
  for (const [uname, u] of Object.entries(staged.users)) {
    if (!base.users[uname]) {
      ops.push({ kind: 'user', name: uname, uid: u.uid, shell: u.shell });
    }
  }

  const paths = Object.keys(staged.files).sort((a, b) => a.length - b.length);
  for (const p of paths) {
    if (p === '/' || p === '/etc/fstab' || p === '/etc/hosts' || p === '/etc/hostname') continue;
    const f = staged.files[p];
    const bf = base.files[p];
    const changed = !bf || bf.type !== f.type || bf.content !== f.content || bf.mode !== f.mode || bf.owner !== f.owner || bf.group !== f.group;
    if (!changed) continue;
    if (f.type === 'dir') {
      ops.push({ kind: 'mkdir', path: p, mode: f.mode, owner: f.owner, group: f.group });
    } else if (f.type === 'file') {
      ops.push({ kind: 'file', path: p, content: f.content ?? '', mode: f.mode, owner: f.owner, group: f.group });
    }
  }

  for (const cf of configFiles ?? []) {
    ops.push({ kind: 'file', path: cf.path, content: cf.content, mode: 0o644, owner: 'root', group: 'root' });
  }
  return ops;
}
