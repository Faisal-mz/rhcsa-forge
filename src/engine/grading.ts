// Grading helper predicates used by curriculum day check functions
import type { CheckResult } from '../types';
import type { RhelVM, Partition, LogicalVolume } from './virtualSystem';
import { parseFstab, modeString, findPartitionByPath, findLvByUuidOrPath } from './virtualSystem';
import { getFile } from './virtualSystem';

export const ok = (messages: string[] = []): CheckResult => ({ functionOk: true, persistOk: true, messages });
export const fail = (messages: string[]): CheckResult => ({ functionOk: false, persistOk: false, messages });
export const partially = (messages: string[]): CheckResult => ({ functionOk: true, persistOk: false, messages });
export const partialF = (messages: string[]): CheckResult => ({ functionOk: false, persistOk: true, messages });

export function check(
  functionOk: boolean, persistOk: boolean, messages: string[],
): CheckResult {
  return { functionOk, persistOk, messages };
}

// --- user/group helpers ---
export function userExists(vm: RhelVM, name: string): boolean { return !!vm.users[name]; }
export function userHasUid(vm: RhelVM, name: string, uid: number): boolean { return vm.users[name]?.uid === uid; }
export function userInSuppGroup(vm: RhelVM, name: string, group: string): boolean { return vm.groups[group]?.members.includes(name) ?? false; }
export function userPrimaryGroupIs(vm: RhelVM, name: string, group: string): boolean { const u = vm.users[name]; const g = vm.groups[group]; return !!u && !!g && u.gid === g.gid; }
export function userShellIs(vm: RhelVM, name: string, shell: string): boolean { return vm.users[name]?.shell === shell; }
export function homeDirExists(vm: RhelVM, name: string): boolean { const u = vm.users[name]; return u ? !!getFile(vm, u.home) && getFile(vm, u.home)?.type === 'dir' : false; }

// --- file helpers ---
export function fileHasContent(vm: RhelVM, path: string, substr: string): boolean {
  return (getFile(vm, path)?.content ?? '').includes(substr);
}
export function fileMatches(vm: RhelVM, path: string, re: RegExp): boolean {
  return re.test(getFile(vm, path)?.content ?? '');
}
export function fileModeIs(vm: RhelVM, path: string, mode: number): boolean {
  const f = getFile(vm, path);
  return f ? ((f.mode ?? 0o644) & 0o7777) === mode : false;
}
export function fileModeIncludes(vm: RhelVM, path: string, bits: number): boolean {
  const f = getFile(vm, path);
  return f ? ((f.mode ?? 0) & bits) === bits : false;
}
export function fileOwnerIs(vm: RhelVM, path: string, owner: string, group?: string): boolean {
  const f = getFile(vm, path);
  return f ? (owner ? f.owner === owner : true) && (group ? f.group === group : true) : false;
}
export function hasSpecialBits(vm: RhelVM, path: string, bits: number): boolean {
  return ((getFile(vm, path)?.mode ?? 0) & bits) === bits;
}
export function modeStr(vm: RhelVM, path: string): string {
  const f = getFile(vm, path);
  return f ? modeString(f.mode, f.type) : '---------';
}
export function aclHas(vm: RhelVM, path: string, key: string, perm: string): boolean {
  const f = getFile(vm, path);
  return f?.acl?.[key] === perm;
}
export function aclDefaultHas(vm: RhelVM, path: string, key: string, perm: string): boolean {
  const f = getFile(vm, path);
  return f?.aclDefault?.[key] === perm;
}

// --- fstab helpers ---
export function fstabHas(vm: RhelVM, target: string): boolean { return parseFstab(vm).some(e => e.target === target); }
export function fstabEntryOk(vm: RhelVM, target: string, opts: { fstype?: string; srcRe?: RegExp; needsOpts?: string[] }): boolean {
  const e = parseFstab(vm).find(x => x.target === target);
  if (!e) return false;
  if (e.fstype !== (opts.fstype ?? e.fstype) && opts.fstype) return false;
  if (opts.srcRe && !opts.srcRe.test(e.source)) return false;
  if (opts.needsOpts && !opts.needsOpts.every(o => e.opts.split(',').includes(o))) return false;
  return true;
}

// --- service helpers ---
export function svcEnabled(vm: RhelVM, name: string): boolean { return vm.services[name]?.enabled ?? false; }
export function svcActive(vm: RhelVM, name: string): boolean { return vm.services[name]?.active ?? false; }
export function timerEnabled(vm: RhelVM, name: string): boolean { return vm.timers[name]?.enabled ?? false; }

// --- storage helpers ---
export function partitionExists(vm: RhelVM, dev: string): Partition | undefined { return findPartitionByPath(vm, dev); }
export function lvExists(vm: RhelVM, vg: string, lv: string): LogicalVolume | undefined {
  return vm.vgs[vg]?.lvs.find(l => l.name === lv);
}
export function lvSizeAtLeast(vm: RhelVM, vg: string, lv: string, sizeMiB: number): boolean {
  const l = lvExists(vm, vg, lv);
  return !!l && l.sizeMiB >= sizeMiB;
}
export function lvHasFs(vm: RhelVM, vg: string, lv: string, fs: string): boolean { return lvExists(vm, vg, lv)?.fs === fs; }
export function lvMountedPersistently(vm: RhelVM, vg: string, lv: string, target: string): boolean {
  return lvExists(vm, vg, lv)?.mountedAt === target && fstabHas(vm, target);
}
export function vgHasPv(vm: RhelVM, vg: string, pvDev: string): boolean {
  return vm.vgs[vg]?.pvs.includes(pvDev) ?? false;
}
export function swapActivePersistently(vm: RhelVM, devRef: string): boolean {
  const parts = vm.disks.flatMap(d => d.parts);
  const swap = parts.find(p => p.fs === 'swap');
  if (!swap) return false;
  if (!fstabHas(vm, 'swap') && !parseFstab(vm).some(e => e.fstype === 'swap')) return false;
  return resolveRef(vm, devRef)?.fs === 'swap';
}
function resolveRef(vm: RhelVM, ref: string): Partition | LogicalVolume | undefined {
  if (ref.startsWith('UUID=')) return findLvByUuidOrPath(vm, ref) ?? undefined;
  const short = ref.replace(/^\/dev\//, '');
  return vm.disks.flatMap(d => d.parts).find(p => p.name === short);
}

// --- network helpers ---
export function connHasIp(vm: RhelVM, connName: string, ip: string): boolean {
  return Object.values(vm.conns).some(c => c.id === connName && (c.ipv4.addr === ip || c.ipv6.addr === ip));
}
export function connAutoconnect(vm: RhelVM, connName: string): boolean {
  const c = Object.values(vm.conns).find(c => c.id === connName);
  return c?.autoconnect ?? false;
}
export function keyfileExists(vm: RhelVM, connName: string): boolean {
  return !!getFile(vm, `/etc/NetworkManager/system-connections/${connName}.nmconnection`);
}
export function hostnameIs(vm: RhelVM, h: string): boolean { return vm.hostname === h; }

// --- firewall helpers ---
export function fwPermanent(vm: RhelVM, kind: 'service' | 'port', value: string, zone?: string): boolean {
  const z = vm.firewall.zones[zone ?? vm.firewall.defaultZone];
  if (!z) return false;
  return kind === 'service' ? z.services.includes(value) : z.ports.includes(value);
}
export function fwRuntime(vm: RhelVM, kind: 'service' | 'port', value: string, zone?: string): boolean {
  const z = vm.firewall.runtimeZones[zone ?? vm.firewall.defaultZone];
  if (!z) return false;
  return kind === 'service' ? z.services.includes(value) : z.ports.includes(value);
}

// --- SELinux helpers ---
export function seBoolPermanentOn(vm: RhelVM, name: string): boolean {
  return vm.selinux.booleans[name]?.permanent === true;
}
export function seFcontextHas(vm: RhelVM, pattern: string, type: string): boolean {
  return vm.selinux.fcontextRules.some(r => r.pattern === pattern && r.type === type);
}
export function sePortHas(vm: RhelVM, port: number, proto: string, type: string): boolean {
  return vm.selinux.ports.some(p => p.port === port && p.proto === proto && p.type === type);
}
export function fileCtxIs(vm: RhelVM, path: string, type: string): boolean {
  return (getFile(vm, path)?.selinux ?? '').startsWith(type);
}
export function selinuxConfigMode(vm: RhelVM, mode: 'enforcing' | 'permissive' | 'disabled'): boolean {
  return vm.selinux.config === mode;
}

// --- packages ---
export function pkgInstalled(vm: RhelVM, pkg: string): boolean { return vm.installed.includes(pkg); }
export function flatpakInstalled(vm: RhelVM, app: string): boolean { return vm.flatpakInstalled.includes(app); }
export function flatpakRemote(vm: RhelVM, name: string): boolean { return vm.flatpakRemotes.includes(name); }

// --- scheduling ---
export function crontabHas(vm: RhelVM, user: string, re: RegExp): boolean { return re.test(vm.crontabs[user] ?? ''); }
export function atQueueHas(vm: RhelVM, re: RegExp): boolean { return vm.atQueue.some(j => re.test(j.cmd)); }
export function timerUnitFileOk(vm: RhelVM, name: string): boolean {
  return !!getFile(vm, `/etc/systemd/system/${name}`) && /OnCalendar=/i.test(getFile(vm, `/etc/systemd/system/${name}`)?.content ?? '');
}

// --- misc ---
export function journalPersistent(vm: RhelVM): boolean { return vm.journalPersistent; }
export function tunedProfileIs(vm: RhelVM, p: string): boolean { return vm.tunedProfile === p; }
export function kernelArgsInclude(vm: RhelVM, arg: string): boolean { return vm.kernelArgs.some(k => k.split('=')[0] === arg.split('=')[0] && k.includes(arg)); }
