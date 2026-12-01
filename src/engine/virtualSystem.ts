// ============================================================
// RHCSA Forge — Stateful Virtual RHEL 10 Machine + Reboot Simulator
// ============================================================
import { RNG } from './rng';

export interface VFile {
  type: 'file' | 'dir' | 'link';
  content?: string;
  target?: string;          // for links
  owner?: string;
  group?: string;
  mode?: number;            // octal incl. special bits, e.g. 0o2775
  acl?: Record<string, string>;          // e.g. { 'user:andrew': 'rwx' }
  aclDefault?: Record<string, string>;
  selinux?: string;         // e.g. 'etc_t:s0' (label part)
  hardlinks?: number;
}

export interface VUser {
  name: string; uid: number; gid: number; home: string; shell: string; comment?: string;
  password?: string | null; // null = locked, '!' = locked via passwd -l
  age?: { min?: number; max?: number; warn?: number; inactive?: number; expireDays?: number; lastchg?: number };
}
export interface VGroup { name: string; gid: number; members: string[]; }

export interface Partition {
  disk: string; name: string; startMiB: number; endMiB: number; sizeMiB: number;
  fs?: string; uuid: string; label?: string; type: 'part' | 'swap' | 'lvm' | 'extended';
  mountedAt?: string; pvUsedBy?: string; swapOn?: boolean;
}
export interface Disk { name: string; sizeMiB: number; table: 'gpt'; parts: Partition[]; }
export interface LogicalVolume { name: string; vg: string; sizeMiB: number; extents?: number; fs?: string; uuid: string; label?: string; mountedAt?: string; swapOn?: boolean; pvUsedBy?: string; }
export interface VolumeGroup { name: string; pvs: string[]; peSizeMiB: number; freeMiB: number; lvs: LogicalVolume[]; }

export interface FirewallZone { services: string[]; ports: string[]; richRules: string[]; }
export interface FirewallState {
  defaultZone: string;
  activeZones: string[];
  zones: Record<string, FirewallZone>;         // permanent rules
  runtimeZones: Record<string, FirewallZone>;  // runtime rules (lost on reboot)
}

export interface NMConn {
  id: string; iface: string; type: 'ethernet';
  ipv4: { method: 'manual' | 'auto' | 'disabled'; addr?: string; prefix?: number; gw?: string; dns: string[] };
  ipv6: { method: 'manual' | 'auto' | 'disabled'; addr?: string; prefix?: number; gw?: string; dns: string[] };
  autoconnect: boolean; keyfileWritten?: string; active: boolean;
}

export interface ProcessEntry { pid: number; user: string; comm: string; cpu: number; mem: number; nice: number; state: string; }

export interface CronJob { user: string; line: string; }

export interface RhelVM {
  // identity
  hostname: string;
  hostsFile: Record<string, string[]>;        // ip -> names
  // users & groups
  users: Record<string, VUser>;
  groups: Record<string, VGroup>;
  sudoWheelEnabled: boolean;
  sudoersD: Record<string, string>;
  // filesystem: path -> file
  files: Record<string, VFile>;
  activeMounts: Record<string, { source: string; fstype: string; opts: string }>;
  // storage
  disks: Disk[];
  vgs: Record<string, VolumeGroup>;
  // services
  services: Record<string, { enabled: boolean; active: boolean; masked: boolean }>;
  defaultTarget: string;
  journalPersistent: boolean;
  timers: Record<string, { enabled: boolean; active: boolean; unitFile?: string }>;
  // network
  conns: Record<string, NMConn>;
  sshAuthorizedKeys: Record<string, string[]>;
  sshdConfig: Record<string, string>;
  // firewall
  firewall: FirewallState;
  // selinux
  selinux: {
    runtime: 'Enforcing' | 'Permissive';
    config: 'enforcing' | 'permissive' | 'disabled';
    booleans: Record<string, { runtime: boolean; permanent: boolean }>;
    fcontextRules: { pattern: string; type: string }[];
    ports: { port: number; proto: 'tcp' | 'udp'; type: string }[];
  };
  // packages
  repos: Record<string, { baseurl: string; enabled: boolean; gpgcheck: boolean; gpgkey?: string }>;
  installed: string[];
  flatpakRemotes: string[];
  flatpakInstalled: string[];
  // processes / tuning
  processes: ProcessEntry[];
  nextPid: number;
  tunedProfile: string;
  // scheduling
  crontabs: Record<string, string>;           // user -> crontab content
  cronFiles: Record<string, string>;          // /etc/cron.d/x -> content
  atQueue: { id: number; cmd: string }[];
  atAllow: boolean; atDeny: boolean; cronAllow: boolean; cronDeny: boolean;
  // boot
  kernelArgs: string[];
  autorelabel: boolean;
  rootPasswordSet: boolean;
  emergencyMode: boolean;
  chrootPrefix: string;                        // '' normally, '/sysroot' after chroot
  // misc state
  umask: number;
  logLevelNote: string;
  rng: RNG;
}

const FSTAB_HEADER = '# /etc/fstab\n# Created by RHCSA Forge\n';

export function freshVM(rng: RNG): RhelVM {
  const files: Record<string, VFile> = {};
  const mk = (path: string, f: Partial<VFile>) => { files[path] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, ...f }; };
  const mkdir = (path: string) => { files[path] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 }; };
  ['', 'etc', 'etc/systemd', 'etc/systemd/system', 'etc/systemd/system/multi-user.target.wants', 'etc/selinux', 'etc/NetworkManager', 'etc/NetworkManager/system-connections',
    'etc/yum.repos.d', 'etc/sudoers.d', 'etc/auto.master.d', 'etc/cron.d', 'var', 'var/log', 'home', 'root',
    'tmp', 'usr', 'usr/share', 'dev', 'mnt', 'srv', 'opt', 'etc/ssh', 'etc/chrony.conf'].forEach(p => {
    if (p.endsWith('.conf')) return;
    mkdir('/' + p);
  });
  mk('/etc/fstab', { content: FSTAB_HEADER, selinux: 'etc_runtime_t:s0' });
  mk('/etc/hostname', { content: 'node1.example.com\n' });
  mk('/etc/hosts', { content: '127.0.0.1   localhost localhost.localdomain\n::1         localhost localhost.localdomain\n' });
  mk('/etc/selinux/config', { content: 'SELINUX=enforcing\nSELINUXTYPE=targeted\n' });
  mk('/etc/chrony.conf', { content: '# Use public servers from the pool.ntp.org project.\npool 2.rhel.pool.ntp.org iburst\n' });
  mk('/etc/ssh/sshd_config', { content: '# $OpenBSD: sshd_config\nPasswordAuthentication yes\nPubkeyAuthentication yes\nPermitRootLogin yes\n' });
  mk('/etc/default/grub', { content: 'GRUB_TIMEOUT=1\nGRUB_DISTRIBUTOR="$(sed \'s, release .*$,,g\' /etc/system-release)"\nGRUB_CMDLINE_LINUX="crashkernel=1G-4G:256M,4G-64G:320M,64G-:512M resume=/dev/mapper/rhel-swap rd.lvm.lv=rhel/root rd.lvm.lv=rhel/swap"\n' });
  mk('/etc/systemd/journald.conf', { content: '[Journal]\n#Storage=auto\n' });
  mk('/etc/login.defs', { content: 'PASS_MAX_DAYS\t99999\nPASS_MIN_DAYS\t0\nPASS_MIN_LEN\t6\n' });
  mk('/etc/auto.master', { content: '#\n# Sample auto.master file\n#\n+dir:/etc/auto.master.d\n' });
  mk('/etc/hosts.allow', { content: '' });
  mk('/etc/motd', { content: 'Welcome to RHEL 10 (RHCSA Forge simulator)\n' });
  mk('/var/log/messages', { content: 'Nov 30 09:12:01 node1 systemd[1]: Started System Logging Service.\n' });
  mk('/var/log/secure', { content: 'Nov 30 09:12:01 node1 sshd[1024]: Server listening on 0.0.0.0 port 22.\n' });
  mk('/var/log/audit/audit.log', { content: '' });
  files['/etc/chrony.conf'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'pool 2.rhel.pool.ntp.org iburst\n' };

  const users: Record<string, VUser> = {
    root: { name: 'root', uid: 0, gid: 0, home: '/root', shell: '/bin/bash', password: 'forged' },
  };
  const groups: Record<string, VGroup> = {
    root: { name: 'root', gid: 0, members: [] },
    wheel: { name: 'wheel', gid: 10, members: [] },
  };

  return {
    hostname: 'node1.example.com',
    hostsFile: {},
    users, groups,
    sudoWheelEnabled: false,
    sudoersD: {},
    files,
    activeMounts: {},
    disks: [
      { name: 'vda', sizeMiB: 20480, table: 'gpt', parts: [] },
      { name: 'vdb', sizeMiB: 10240, table: 'gpt', parts: [] },
    ],
    vgs: {},
    services: { sshd: { enabled: true, active: true, masked: false } },
    defaultTarget: 'graphical.target',
    journalPersistent: false,
    timers: {},
    conns: {},
    sshAuthorizedKeys: {},
    sshdConfig: { PasswordAuthentication: 'yes', PubkeyAuthentication: 'yes', PermitRootLogin: 'yes' },
    firewall: mkFirewall(),
    selinux: {
      runtime: 'Enforcing', config: 'enforcing', booleans: {}, fcontextRules: [], ports: [],
    },
    repos: {},
    installed: ['kernel', 'systemd', 'dnf', 'NetworkManager', 'firewalld', 'sudo', 'openssh-server', 'chrony', 'bash', 'vim-enhanced', 'selinux-policy-targeted', 'policycoreutils', 'policycoreutils-python-utils'],
    flatpakRemotes: [], flatpakInstalled: [],
    processes: [
      { pid: 1, user: 'root', comm: 'systemd', cpu: 0.1, mem: 1.2, nice: 0, state: 'S' },
      { pid: 812, user: 'root', comm: 'systemd-journald', cpu: 0.3, mem: 0.8, nice: 0, state: 'S' },
      { pid: 1024, user: 'root', comm: 'sshd', cpu: 0.0, mem: 0.4, nice: 0, state: 'S' },
      { pid: 1180, user: 'root', comm: 'firewalld', cpu: 0.2, mem: 1.9, nice: 0, state: 'S' },
      { pid: 1333, user: 'root', comm: 'tuned', cpu: 0.4, mem: 2.4, nice: 0, state: 'S' },
      { pid: 1402, user: 'root', comm: 'chronyd', cpu: 0.1, mem: 0.3, nice: 0, state: 'S' },
      { pid: 2210, user: 'root', comm: 'cpuhog', cpu: 91.7, mem: 6.2, nice: 0, state: 'R' },
      { pid: 2544, user: 'root', comm: 'memleak', cpu: 12.0, mem: 41.9, nice: 0, state: 'S' },
    ],
    nextPid: 3000,
    tunedProfile: 'balanced',
    crontabs: {}, cronFiles: {}, atQueue: [],
    atAllow: false, atDeny: false, cronAllow: false, cronDeny: false,
    kernelArgs: ['crashkernel=1G-4G:256M,4G-64G:320M,64G-:512M', 'resume=/dev/mapper/rhel-swap', 'rd.lvm.lv=rhel/root', 'rd.lvm.lv=rhel/swap'],
    autorelabel: false,
    rootPasswordSet: true,
    emergencyMode: false,
    chrootPrefix: '',
    umask: 0o022,
    logLevelNote: '',
    rng,
  };
}

function mkFirewall(): FirewallState {
  const zones: Record<string, FirewallZone> = {
    public: { services: ['ssh'], ports: [], richRules: [] },
    block: { services: [], ports: [], richRules: [] },
    trusted: { services: [], ports: [], richRules: [] },
    home: { services: ['ssh', 'mdns', 'samba-client', 'dhcpv6-client'], ports: [], richRules: [] },
    work: { services: ['ssh', 'dhcpv6-client'], ports: [], richRules: [] },
    internal: { services: ['ssh', 'mdns', 'samba-client', 'dhcpv6-client'], ports: [], richRules: [] },
    dmz: { services: ['ssh'], ports: [], richRules: [] },
    external: { services: ['ssh'], ports: [], richRules: [] },
  };
  return { defaultZone: 'public', activeZones: ['public'], zones: JSON.parse(JSON.stringify(zones)), runtimeZones: JSON.parse(JSON.stringify(zones)) };
}

export function cloneVM(vm: RhelVM): RhelVM {
  return JSON.parse(JSON.stringify({ ...vm, rng: undefined, files: { ...vm.files } }));
}

// ---------- path helpers ----------
export function resolvePath(vm: RhelVM, p: string, cwd = '/'): string {
  if (!p) return cwd;
  let base = p.startsWith('/') ? [] : cwd.replace(/^\//, '').split('/').filter(Boolean);
  if (vm.chrootPrefix) p = p === '/' ? vm.chrootPrefix : vm.chrootPrefix + p;
  else if (p.startsWith('/')) base = [];
  const parts = [...base, ...p.replace(/^\//, '').split('/')].filter(Boolean);
  const out: string[] = [];
  for (const seg of parts) {
    if (seg === '.') continue;
    else if (seg === '..') out.pop();
    else out.push(seg);
  }
  return '/' + out.join('/');
}

export function parentOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i <= 0 ? '/' : path.slice(0, i);
}

export function basename(path: string): string { return path.split('/').filter(Boolean).pop() ?? '/'; }

export function getFile(vm: RhelVM, path: string): VFile | undefined { return vm.files[path]; }

export function writeFile(vm: RhelVM, path: string, content: string, opts: Partial<VFile> = {}): void {
  const existing = vm.files[path];
  vm.files[path] = { ...(existing ?? {}), type: 'file', owner: existing?.owner ?? 'root', group: existing?.group ?? 'root', mode: existing?.mode ?? 0o644, content, ...opts } as VFile;
  // auto-create parents as needed (like a real fs)
  ensureParents(vm, path);
}

export function ensureParents(vm: RhelVM, path: string): void {
  const parts = path.split('/').filter(Boolean);
  let cur = '';
  for (let i = 0; i < parts.length - 1; i++) {
    cur += '/' + parts[i];
    if (!vm.files[cur]) vm.files[cur] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
  }
}

export function modeString(mode: number | undefined, type: string): string {
  const m = mode ?? (type === 'dir' ? 0o755 : 0o644);
  const bit = (n: number, c: string) => (m & n ? c : '-');
  let s = type === 'dir' ? 'd' : type === 'link' ? 'l' : '-';
  s += bit(0o400, 'r') + bit(0o200, 'w') + bit(0o100, 'x');
  s += bit(0o40, 'r') + bit(0o20, 'w') + bit(0o10, 'x');
  s += bit(0o4, 'r') + bit(0o2, 'w') + bit(0o1, 'x');
  if (m & 0o4000) s = s.replace(/^.(.)/, 's$1');
  if (m & 0o2000) { const i = 4; s = s.slice(0, i) + 's' + s.slice(i + 1); }
  if (m & 0o1000) { const i = 8; s = s.slice(0, i) + 't' + s.slice(i + 1); }
  return s;
}

// ---------- /etc/fstab parsing & semantics ----------
export interface FstabEntry { source: string; target: string; fstype: string; opts: string; dump: string; pass: string; raw: string; line: number; }
export function parseFstab(vm: RhelVM): FstabEntry[] {
  const content = vm.files['/etc/fstab']?.content ?? '';
  const out: FstabEntry[] = [];
  content.split('\n').forEach((raw, idx) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const fields = line.split(/\s+/);
    if (fields.length < 4) return;
    out.push({ source: fields[0], target: fields[1], fstype: fields[2], opts: fields[3], dump: fields[4] ?? '0', pass: fields[5] ?? '0', raw: line, line: idx + 1 });
  });
  return out;
}

export function fstabEntryFor(vm: RhelVM, target: string): FstabEntry | undefined {
  return parseFstab(vm).find(e => e.target === target);
}

export function addFstabEntry(vm: RhelVM, entry: string): void {
  const f = vm.files['/etc/fstab'];
  let c = f?.content ?? FSTAB_HEADER;
  if (!c.endsWith('\n')) c += '\n';
  f ? (f.content = c + entry + '\n') : writeFile(vm, '/etc/fstab', c + entry + '\n');
}

// ---------- simulated reboot ----------
export interface RebootReport { reset: string[]; emergency: boolean; }
export function simulateReboot(vm: RhelVM): RebootReport {
  const reset: string[] = [];
  // 1. remount everything from /etc/fstab only
  const entries = parseFstab(vm);
  const prevMounts = { ...vm.activeMounts };
  vm.activeMounts = {};
  let fstabBad = false;
  for (const e of entries) {
    // resolve source to uuid/lv
    const known = entryResolves(vm, e);
    const opts = e.opts.split(',');
    if (opts.includes('noauto')) continue;
    if (!known) {
      if (e.fstype === 'swap') { fstabBad = false; continue; }
      fstabBad = true;
      reset.push(`/etc/fstab entry for ${e.target} FAILED to mount on reboot`);
      continue;
    }
    if (e.fstype === 'swap') {
      const lv = findLvByUuidOrPath(vm, e.source);
      if (lv) lv.swapOn = true;
      continue;
    }
    vm.activeMounts[e.target] = { source: e.source, fstype: e.fstype, opts: e.opts };
  }
  const droppedMounts = Object.keys(prevMounts).filter(k => !vm.activeMounts[k]);
  if (droppedMounts.length) reset.push(`non-fstab mounts dropped: ${droppedMounts.join(', ')}`);
  if (fstabBad) { vm.emergencyMode = true; reset.push('EMERGENCY MODE: broken /etc/fstab entry detected on boot'); }

  // 2. services: enabled ones come back active, others go inactive
  for (const [name, s] of Object.entries(vm.services)) {
    const wasActive = s.active;
    s.active = s.enabled;
    if (wasActive && !s.enabled) reset.push(`service ${name}: was running but NOT enabled → did not survive reboot`);
  }
  for (const [name, t] of Object.entries(vm.timers)) {
    const wasActive = t.active;
    t.active = t.enabled;
    if (wasActive && !t.enabled) reset.push(`timer ${name}: was running but NOT enabled → did not survive reboot`);
  }

  // 3. firewall runtime -> permanent
  const fw = vm.firewall;
  const rtSer = countRules(fw.runtimeZones, 'services'), pmSer = countRules(fw.zones, 'services');
  const rtPorts = countRules(fw.runtimeZones, 'ports'), pmPorts = countRules(fw.zones, 'ports');
  fw.runtimeZones = JSON.parse(JSON.stringify(fw.zones));
  if (rtSer !== pmSer || rtPorts !== pmPorts) reset.push('firewalld: runtime-only rules discarded on reboot (use --permanent + --reload)');

  // 4. SELinux runtime -> config; booleans runtime -> permanent
  const cfgMode = vm.selinux.config;
  const wanted: RhelVM['selinux']['runtime'] = cfgMode === 'enforcing' ? 'Enforcing' : cfgMode === 'permissive' ? 'Permissive' : 'Enforcing';
  if (vm.selinux.runtime !== wanted) reset.push(`SELinux runtime mode reverted to ${wanted} from /etc/selinux/config on reboot`);
  vm.selinux.runtime = wanted;
  for (const [b, v] of Object.entries(vm.selinux.booleans)) {
    if (v.runtime !== v.permanent) reset.push(`SELinux boolean ${b}: runtime value lost on reboot (use setsebool -P)`);
    v.runtime = v.permanent;
  }
  // fcontext rules persist (they are policy), but files keep labels set by restorecon

  // 5. network: conns with autoconnect become active
  for (const c of Object.values(vm.conns)) c.active = c.autoconnect;

  // 6. processes/nice/tuning: nice values lost
  const niced = vm.processes.filter(p => p.nice !== 0).length;
  if (niced) reset.push(`nice values of ${niced} running process(es) reset on reboot`);
  vm.processes.forEach(p => { p.nice = 0; p.pid = 500 + Math.floor(Math.random() * 3500); });
  vm.nextPid = 5000;

  // 7. journal persistence
  if (!vm.journalPersistent) reset.push('journal is volatile (journald not persistent) — logs from before reboot are gone');

  // 8. autorelabel consumed
  if (vm.autorelabel) { reset.push('/.autorelabel consumed: full SELinux relabel performed on boot'); vm.autorelabel = false; }

  // 9. emergency mode from day-9 recovery flows
  if (vm.chrootPrefix) vm.chrootPrefix = '';

  return { reset, emergency: vm.emergencyMode };
}

function countRules(zones: Record<string, FirewallZone>, key: 'services' | 'ports'): number {
  return Object.values(zones).reduce((n, z) => n + (z[key]?.length ?? 0), 0);
}

export function entryResolves(vm: RhelVM, e: FstabEntry): boolean {
  if (e.source.includes(':')) return true; // NFS: host:/path — treated as resolvable
  if (e.fstype === 'nfs' || e.fstype === 'nfs4') return true;
  return !!findBlockDev(vm, e.source);
}

export function findLvByUuidOrPath(vm: RhelVM, ref: string): LogicalVolume | undefined {
  for (const vg of Object.values(vm.vgs)) for (const lv of vg.lvs) {
    const dev1 = `/dev/mapper/${vg.name}-${lv.name}`;
    const dev2 = `/dev/${vg.name}/${lv.name}`;
    if (ref === dev1 || ref === dev2 || ref === `UUID=${lv.uuid}` || lv.uuid === ref.replace('UUID=', '')) return lv;
  }
  return undefined;
}
export function findPartitionByPath(vm: RhelVM, dev: string): Partition | undefined {
  for (const d of vm.disks) for (const p of d.parts) {
    if (dev === `/dev/${p.name}` || dev === p.name) return p;
  }
  return undefined;
}
/** Resolve any device reference (UUID=, LABEL=, /dev/vdb1, /dev/mapper/vg-lv) to a block object. */
export function findBlockDev(vm: RhelVM, ref: string): Partition | LogicalVolume | undefined {
  if (!ref) return undefined;
  if (ref.startsWith('UUID=')) {
    const u = ref.slice(5);
    for (const d of vm.disks) for (const p of d.parts) if (p.uuid === u) return p;
    for (const vg of Object.values(vm.vgs)) for (const lv of vg.lvs) if (lv.uuid === u) return lv;
    return undefined;
  }
  if (ref.startsWith('LABEL=')) {
    const l = ref.slice(6);
    for (const d of vm.disks) for (const p of d.parts) if (p.label === l) return p;
    for (const vg of Object.values(vm.vgs)) for (const lv of vg.lvs) if (lv.label === l) return lv;
    return undefined;
  }
  const p = findPartitionByPath(vm, ref);
  if (p) return p;
  return findLvByUuidOrPath(vm, ref);
}
export function allBlockList(vm: RhelVM): (Partition | LogicalVolume)[] {
  const out: (Partition | LogicalVolume)[] = [];
  vm.disks.forEach(d => d.parts.forEach(p => out.push(p)));
  Object.values(vm.vgs).forEach(v => v.lvs.forEach(l => out.push(l)));
  return out;
}
export function findBlockByMount(vm: RhelVM, target: string): Partition | LogicalVolume | undefined {
  return allBlockList(vm).find(b => b.mountedAt === target);
}
export function totalVgSize(vm: RhelVM, vg: VolumeGroup): number {
  return vg.pvs.reduce((n, pv) => n + (findBlockDev(vm, pv)?.sizeMiB ?? 0), 0);
}
