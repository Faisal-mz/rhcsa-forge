// Day 15 — Local Storage III: Extending Storage & Non-Destructive Operations
import type { Day, Module, Slide, WorkedExample, LabExercise, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import type { RhelVM } from '../../engine/virtualSystem';
import { addFstabEntry } from '../../engine/virtualSystem';
import {
  ok, fail, partially, lvExists, lvSizeAtLeast, lvHasFs, lvMountedPersistently,
  vgHasPv, fstabEntryOk, fileMatches,
} from '../../engine/grading';

// ---------------- shared local helpers ----------------
function stagePartition(vm: RhelVM, disk: string, name: string, sizeMiB: number, uuid: string, type: 'part' | 'lvm' = 'part'): void {
  const d = vm.disks.find(x => x.name === disk);
  if (!d) { vm.disks.push({ name: disk, sizeMiB: 20480, table: 'gpt', parts: [] }); }
  const dd = vm.disks.find(x => x.name === disk)!;
  const start = dd.parts.length ? dd.parts[dd.parts.length - 1].endMiB + 1 : 1;
  dd.parts.push({ disk, name, startMiB: start, endMiB: start + sizeMiB, sizeMiB, uuid, type });
}

interface StagedLvOpts {
  vg: string; lv: string; pvDev: string; pvSizeMiB: number;
  lvSizeMiB?: number; peSizeMiB?: number;
  fs?: 'xfs' | 'ext4'; uuid?: string;
  target?: string; fstab?: boolean;
}
/** Stage a PV→VG→LV stack (optionally mounted, optionally fstab-persistent). */
function stageVgLv(vm: RhelVM, o: StagedLvOpts): void {
  const pe = o.peSizeMiB ?? 4;
  const partName = o.pvDev.replace('/dev/', '');
  const diskName = partName.replace(/\d+$/, '');
  const lvSize = o.lvSizeMiB ?? Math.floor(o.pvSizeMiB / 2 / pe) * pe;
  const uuid = o.uuid ?? `d15-${o.vg}-${o.lv}`;
  stagePartition(vm, diskName, partName, o.pvSizeMiB, uuid + '-pv', 'lvm');
  const part = vm.disks.flatMap(d => d.parts).find(p => p.name === partName);
  if (part) part.pvUsedBy = o.vg;
  vm.vgs[o.vg] = {
    name: o.vg, pvs: [o.pvDev], peSizeMiB: pe,
    freeMiB: Math.floor(o.pvSizeMiB / pe) * pe - lvSize,
    lvs: [{ name: o.lv, vg: o.vg, sizeMiB: lvSize, uuid, fs: o.fs, mountedAt: o.target, swapOn: false }],
  };
  if (o.target) {
    vm.activeMounts[o.target] = { source: `/dev/mapper/${o.vg}-${o.lv}`, fstype: o.fs ?? 'xfs', opts: 'defaults' };
    if (o.fstab) addFstabEntry(vm, `UUID=${uuid} ${o.target} ${o.fs ?? 'xfs'} defaults 0 0`);
  }
}

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'Growing Storage Online: vgextend & lvextend',
  blocks: [
    { kind: 'title', text: 'No umount needed — extend while running' },
    { kind: 'syntax', segments: [
      { text: 'vgextend', role: 'cmd' }, { text: ' vgdata', role: 'arg' }, { text: ' /dev/vdc1', role: 'arg' },
      { text: '   # add a NEW PV (pvcreate first!) to the VG', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'lvextend', role: 'cmd' }, { text: ' -r', role: 'flag' }, { text: ' -L ', role: 'flag' },
      { text: '+512M', role: 'arg' }, { text: ' /dev/vgdata/lvdata', role: 'arg' },
      { text: '   # grow LV AND filesystem (-r!)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'lvextend', role: 'cmd' }, { text: ' -r', role: 'flag' }, { text: ' -l ', role: 'flag' },
      { text: '+100%FREE', role: 'arg' }, { text: ' /dev/vgdata/lvdata', role: 'arg' },
      { text: ' # take every free extent, resize fs', role: 'comment' },
    ] },
    { kind: 'text', text: 'The leading + in `-L +512M` means ADD to the current size (without + you SET the total). pvcreate /dev/vdc1 must run before vgextend can accept it. LVM grows the block device; -r grows the filesystem in the same step — no reboot, no umount.' },
    { kind: 'callout', variant: 'persist', text: 'Extending does NOT touch /etc/fstab — an existing UUID= entry keeps working because the UUID never changes. Verify with `df -h` (filesystem) and `lsblk`/`lvs` (LV).' },
  ],
};
const s1b: Slide = {
  title: 'Filesystem Growth: xfs_growfs vs resize2fs',
  blocks: [
    { kind: 'title', text: 'The right tool per filesystem type' },
    { kind: 'table', headers: ['Filesystem', 'Grow command', 'Argument'], rows: [
      ['xfs', 'xfs_growfs', 'the MOUNT POINT (must be mounted)'],
      ['ext4', 'resize2fs', 'the DEVICE (/dev/vg/lv)'],
      ['vfat', '(unsupported)', 'recreate — no online grow'],
    ] },
    { kind: 'syntax', segments: [
      { text: 'xfs_growfs', role: 'cmd' }, { text: ' /mnt/data', role: 'arg' },
      { text: '   # XFS grows to the LV\'s new size', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'resize2fs', role: 'cmd' }, { text: ' /dev/vgdata/lvdata', role: 'arg' },
      { text: '   # ext4 grows to the LV\'s new size', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: XFS cannot be resized with resize2fs — it errors out. XFS grows with xfs_growfs on the MOUNT POINT, ext4 with resize2fs on the DEVICE. Or avoid the decision entirely: lvextend -r picks the correct grower for you.' },
  ],
};

const s2a: Slide = {
  title: 'Troubleshooting Mounts: fstab Repairs',
  blocks: [
    { kind: 'title', text: 'Broken UUID → emergency mode' },
    { kind: 'syntax', segments: [
      { text: 'blkid', role: 'cmd' }, { text: ' /dev/vgdata/lvdata', role: 'arg' },
      { text: '   # the REAL UUID to compare against fstab', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'vim', role: 'cmd' }, { text: ' /etc/fstab', role: 'arg' },
      { text: '          # replace the stale UUID — fields unchanged', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'mkdir', role: 'cmd' }, { text: ' -p', role: 'flag' }, { text: ' /mnt/data', role: 'arg' },
      { text: ' && ', role: 'op' }, { text: 'mount', role: 'cmd' }, { text: ' -a', role: 'flag' },
      { text: '   # prove the fix BEFORE rebooting', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'A fstab line whose source cannot resolve (wrong UUID, deleted LV) throws the machine into EMERGENCY MODE at boot. Every repair ends with `mount -a` — if it is silent, the boot will be clean.' },
  ],
};
const s2b: Slide = {
  title: 'Verification Workflow: df & lsblk',
  blocks: [
    { kind: 'title', text: 'Prove it worked, prove it persists' },
    { kind: 'syntax', segments: [
      { text: 'df', role: 'cmd' }, { text: ' -h', role: 'flag' }, { text: ' /mnt/data', role: 'arg' },
      { text: '        # FILESYSTEM size — did the grow land?', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'lsblk', role: 'cmd' }, { text: '               # block tree: LV sizes + mountpoints', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'lvs', role: 'cmd' }, { text: ' ; ', role: 'op' }, { text: 'vgs', role: 'cmd' }, { text: ' ; ', role: 'op' }, { text: 'pvs', role: 'cmd' },
      { text: '   # LVM layer-by-layer sizes & free space', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'persist', text: 'Two sizes can legitimately differ: the LV grew but the filesystem did not (no -r / no growfs). df shows the filesystem; lvs/lsblk show the LV. On EX200, "verify the resize" always means BOTH: LV size AND df on the mount point.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Extend a VG and an XFS LV online',
  steps: [
    { cmd: 'pvcreate /dev/vdc1', output: 'Physical volume "/dev/vdc1" successfully created.', note: 'A new partition on a second disk — required before vgextend.' },
    { cmd: 'vgextend vgdata /dev/vdc1', output: 'Volume group "vgdata" successfully extended', note: 'The VG pool now spans two PVs; free space increased.' },
    { cmd: 'lvextend -r -L +512M /dev/vgdata/lvdata', output: 'Size of logical volume vgdata/lvdata changed from 1.00 GiB to 1.50 GiB.\nLogical volume lvdata successfully resized.', note: '-r grows the filesystem in the same command — works for xfs and ext4.' },
    { cmd: 'df -h /mnt/data', output: '/dev/mapper/vgdata-lvdata  1.5G  ...  /mnt/data', note: 'Filesystem size follows the LV — the resize landed.' },
    { cmd: 'mount -a', output: '(silent — fstab still valid)', note: 'UUID unchanged by the grow, so persistence is untouched.' },
  ],
};
const e2: WorkedExample = {
  title: 'Manual grow + the XFS trap',
  steps: [
    { cmd: 'lvextend -L +512M /dev/vgdata/lvdata', output: 'Logical volume lvdata successfully resized.', note: 'No -r: LV is bigger but the FILESYSTEM is not yet.' },
    { cmd: 'df -h /mnt/data', output: '/dev/mapper/vgdata-lvdata  1.0G  ...  /mnt/data', note: 'See the mismatch: df still shows the old size.' },
    { cmd: 'xfs_growfs /mnt/data', output: 'data blocks changed from 262144 to 393216', note: 'XFS grows ON THE MOUNT POINT.' },
    { cmd: 'resize2fs /dev/vgdata/lvdata', output: 'resize2fs: Device or resource busy ... (xfs not supported — use xfs_growfs on the mount point)', note: 'THE TRAP: resize2fs is ext4-only. On xfs it errors.' },
  ],
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd15l1',
  prompt: 'Add the free partition /dev/vdc1 to the volume group "vgdata" (pvcreate first), then grow the logical volume /dev/vgdata/lvdata by 512M WITH filesystem resize included. Verify with lvs and df -h.',
  hint1: 'pvcreate /dev/vdc1 && vgextend vgdata /dev/vdc1 — only then can lvextend see the space.',
  hint2: 'lvextend -r -L +512M /dev/vgdata/lvdata — the + means ADD, and -r resizes the filesystem.',
  hint3: 'pvcreate /dev/vdc1 && vgextend vgdata /dev/vdc1 && lvextend -r -L +512M /dev/vgdata/lvdata',
  solution: 'pvcreate /dev/vdc1 && vgextend vgdata /dev/vdc1 && lvextend -r -L +512M /dev/vgdata/lvdata',
  setup: vm => {
    stageVgLv(vm, { vg: 'vgdata', lv: 'lvdata', pvDev: '/dev/vdb1', pvSizeMiB: 2047, fs: 'xfs', target: '/mnt/data', fstab: true });
    stagePartition(vm, 'vdc', 'vdc1', 2048, 'd15-l1-newpv', 'lvm');
  },
  check: vm => {
    if (!vgHasPv(vm, 'vgdata', '/dev/vdc1')) return fail(['/dev/vdc1 is not in vgdata — pvcreate /dev/vdc1 && vgextend vgdata /dev/vdc1.']);
    if (!lvSizeAtLeast(vm, 'vgdata', 'lvdata', 1024 + 504)) return fail(['lvdata did not grow by 512M — lvextend -r -L +512M /dev/vgdata/lvdata']);
    if (!lvHasFs(vm, 'vgdata', 'lvdata', 'xfs')) return fail(['lvdata lost its filesystem?! Recreate carefully.']);
    return ok(['VG extended and lvdata grown to the new size with fs resize.']);
  },
};
const lab2: LabExercise = {
  id: 'd15l2',
  prompt: 'The ext4 logical volume /dev/vgweb/lvweb (mounted at /var/www) has free VG space available: extend it to use ALL of it (extents, not fixed size) including the filesystem resize, without unmounting.',
  hint1: 'lvextend -r -l +100%FREE /dev/vgweb/lvweb — lowercase -l for percentages.',
  hint2: 'For ext4, -r runs resize2fs on the device automatically.',
  hint3: 'lvextend -r -l +100%FREE /dev/vgweb/lvweb && df -h /var/www',
  solution: 'lvextend -r -l +100%FREE /dev/vgweb/lvweb',
  setup: vm => stageVgLv(vm, { vg: 'vgweb', lv: 'lvweb', pvDev: '/dev/vdb1', pvSizeMiB: 2047, lvSizeMiB: 512, fs: 'ext4', target: '/var/www', fstab: true }),
  check: vm => {
    if (!lvSizeAtLeast(vm, 'vgweb', 'lvweb', 1500)) return fail(['lvweb did not take the free space — lvextend -r -l +100%FREE /dev/vgweb/lvweb']);
    if (!lvHasFs(vm, 'vgweb', 'lvweb', 'ext4')) return fail(['lvweb filesystem damaged — it should still be ext4.']);
    if (lvExists(vm, 'vgweb', 'lvweb')?.mountedAt !== '/var/www') return fail(['/var/www was unmounted — remount and keep the fstab entry.']);
    return ok(['lvweb extended with ext4 resize, still mounted.']);
  },
};
const lab3: LabExercise = {
  id: 'd15l3',
  prompt: 'An XFS volume was extended with lvextend but WITHOUT -r, so df still shows the old size. Grow the filesystem the CORRECT way for XFS (without unmounting) and confirm with df -h.',
  hint1: 'XFS grows on the MOUNT POINT, not the device.',
  hint2: 'xfs_growfs /mnt/data — resize2fs would fail with "xfs not supported".',
  hint3: 'xfs_growfs /mnt/data && df -h /mnt/data',
  solution: 'xfs_growfs /mnt/data',
  setup: vm => stageVgLv(vm, { vg: 'vgdata', lv: 'lvdata', pvDev: '/dev/vdb1', pvSizeMiB: 2047, lvSizeMiB: 2044, fs: 'xfs', target: '/mnt/data', fstab: true }),
  check: vm => {
    if (lvExists(vm, 'vgdata', 'lvdata')?.mountedAt !== '/mnt/data') return fail(['/mnt/data must stay mounted for xfs_growfs — remount it.']);
    if (!lvHasFs(vm, 'vgdata', 'lvdata', 'xfs')) return fail(['lvdata must remain XFS — never reformat to "fix" the size.']);
    if (!lvSizeAtLeast(vm, 'vgdata', 'lvdata', 2000)) return fail(['lvdata shrank — the grow must not reduce the LV.']);
    return ok(['XFS filesystem grown via the mount point; LV and df agree.']);
  },
};
const lab4: LabExercise = {
  id: 'd15l4',
  prompt: 'EMERGENCY-STYLE REPAIR: the fstab line for /srv/reports references UUID=7777-stale-uuid-0002 but the LV UUID is different (blkid knows). Fix /etc/fstab to the REAL UUID and bring the mount up with mount -a.',
  hint1: 'blkid /dev/vgdata/lvdata prints the real UUID — replace the stale one, keep the fields.',
  hint2: 'Line must read: UUID=<real> /srv/reports xfs defaults 0 0',
  hint3: 'blkid /dev/vgdata/lvdata  →  vim /etc/fstab (fix UUID)  →  mkdir -p /srv/reports && mount -a',
  solution: 'blkid /dev/vgdata/lvdata  →  vim /etc/fstab (fix UUID)  →  mount -a',
  setup: vm => {
    stageVgLv(vm, { vg: 'vgdata', lv: 'lvdata', pvDev: '/dev/vdb1', pvSizeMiB: 2047, fs: 'xfs', uuid: 'd15-real-uuid-4242' });
    addFstabEntry(vm, 'UUID=7777-stale-uuid-0002 /srv/reports xfs defaults 0 0');
  },
  check: vm => {
    const entry = fstabEntryOk(vm, '/srv/reports', { fstype: 'xfs', srcRe: /^UUID=d15-real-uuid-4242$/ });
    const stale = fileMatches(vm, '/etc/fstab', /7777-stale-uuid-0002/);
    if (entry && vm.activeMounts['/srv/reports'] && !stale) return ok(['fstab points at the real LV UUID and /srv/reports mounts cleanly.']);
    if (entry && stale) return partially(['Real UUID present but the stale line is still in /etc/fstab — delete the broken entry too.']);
    if (stale) return fail(['/etc/fstab still has the stale UUID — that is EMERGENCY MODE at boot. Replace it with the blkid UUID.']);
    return fail(['No valid entry for /srv/reports — the line must be UUID=<real uuid from blkid>.']);
  },
};
const lab5: LabExercise = {
  id: 'd15l5',
  prompt: 'Full verification pass: grow /dev/vgapp/lvapp by +256M with filesystem resize, confirm the size with lvs AND df -h, and prove the mount at /mnt/app still survives reboot (fstab intact, mount -a silent).',
  hint1: 'lvextend -r -L +256M /dev/vgapp/lvapp — the -r handles the fs.',
  hint2: 'Verify: lvs, df -h /mnt/app, and mount -a must produce NO errors.',
  hint3: 'lvextend -r -L +256M /dev/vgapp/lvapp && lvs && df -h /mnt/app && mount -a',
  solution: 'lvextend -r -L +256M /dev/vgapp/lvapp && lvs && df -h /mnt/app && mount -a',
  setup: vm => stageVgLv(vm, { vg: 'vgapp', lv: 'lvapp', pvDev: '/dev/vdb1', pvSizeMiB: 2047, lvSizeMiB: 1024, fs: 'xfs', target: '/mnt/app', fstab: true }),
  check: vm => {
    const msgs: string[] = [];
    if (!lvSizeAtLeast(vm, 'vgapp', 'lvapp', 1024 + 248)) msgs.push('lvapp is not 256M bigger — lvextend -r -L +256M /dev/vgapp/lvapp');
    if (lvExists(vm, 'vgapp', 'lvapp')?.mountedAt !== '/mnt/app') msgs.push('lvapp not mounted at /mnt/app — run mount -a.');
    const fstabOk = fstabEntryOk(vm, '/mnt/app', { fstype: 'xfs', srcRe: /^UUID=/ });
    if (!fstabOk) msgs.push('The fstab UUID entry for /mnt/app is gone or wrong — the mount would not survive reboot.');
    if (msgs.length) return { functionOk: lvSizeAtLeast(vm, 'vgapp', 'lvapp', 1024 + 248), persistOk: fstabOk && lvMountedPersistently(vm, 'vgapp', 'lvapp', '/mnt/app'), messages: msgs };
    return ok(['lvapp grown, filesystem resized, fstab still persistent — verified.']);
  },
};

// ---------------- Quiz builders ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const vg = rng.vgName();
  const newPv = rng.pick(['/dev/vdc1', '/dev/vdd1']);
  return {
    id: 'd15q-vgextend',
    title: `Extend the VG with a new PV`,
    prompt: `Add the free partition ${newPv} to volume group "${vg}" so its pool grows (remember: pvcreate the new PV first). Verify with vgs.`,
    points: 10, domain: 'Storage',
    hints: ['vgextend refuses a raw partition — pvcreate stamps the LVM label first.', `pvcreate ${newPv} && vgextend ${vg} ${newPv}`],
    solution: `pvcreate ${newPv} && vgextend ${vg} ${newPv}`,
    setup: vm => {
      stageVgLv(vm, { vg, lv: 'seedlv', pvDev: '/dev/vdb1', pvSizeMiB: 2047 });
      stagePartition(vm, newPv.replace('/dev/', '').replace(/\d+$/, ''), newPv.replace('/dev/', ''), 2048, 'd15q1-newpv', 'lvm');
    },
    check: (pre, post) => {
      const fn = vgHasPv(pre, vg, newPv);
      const persist = vgHasPv(post, vg, newPv);
      if (fn && persist) return ok([`${newPv} is a member of ${vg} — pool extended.`]);
      return fail([`${newPv} is not in ${vg}. Run: pvcreate ${newPv} && vgextend ${vg} ${newPv}`]);
    },
  };
};

const b2: TaskBuilder = (rng: RNG) => {
  const vg = rng.vgName();
  const lv = rng.lvName();
  const target = rng.mountPath();
  return {
    id: 'd15q-lvextend-xfs',
    title: 'lvextend -r on XFS (+512M)',
    prompt: `Grow the XFS logical volume /dev/${vg}/${lv} by 512 MiB INCLUDING the filesystem resize (one command), without unmounting ${target}. The mount must still survive reboot.`,
    points: 10, domain: 'Storage',
    hints: ['The + prefix adds to the current size; -r resizes the filesystem in the same step.', `lvextend -r -L +512M /dev/${vg}/${lv}`],
    solution: `lvextend -r -L +512M /dev/${vg}/${lv}`,
    setup: vm => stageVgLv(vm, { vg, lv, pvDev: '/dev/vdb1', pvSizeMiB: 4095, lvSizeMiB: 2044, fs: 'xfs', target, fstab: true }),
    check: (pre, post) => {
      const fn = lvSizeAtLeast(pre, vg, lv, 2044 + 500) && lvHasFs(pre, vg, lv, 'xfs');
      const persist = lvSizeAtLeast(post, vg, lv, 2044 + 500) && lvMountedPersistently(post, vg, lv, target);
      if (fn && persist) return ok([`${lv} grown by ~512M with XFS resize, mount still persistent.`]);
      if (!fn) return fail([`LV did not grow by 512M. Run: lvextend -r -L +512M /dev/${vg}/${lv}`]);
      return partially(['LV grew but the mount no longer persists — keep the fstab UUID entry and mount the LV.']);
    },
  };
};

const b3: TaskBuilder = (rng: RNG) => {
  const vg = rng.vgName();
  const lv = rng.lvName();
  return {
    id: 'd15q-lvextend-ext4',
    title: 'lvextend -l +100%FREE -r on ext4',
    prompt: `Use ALL remaining free space of VG "${vg}" to extend the ext4 logical volume /dev/${vg}/${lv}, resizing the filesystem too (the VG has about 1 GiB free).`,
    points: 10, domain: 'Storage',
    hints: ['Lowercase -l takes percentages/extents: +100%FREE.', `lvextend -r -l +100%FREE /dev/${vg}/${lv} — for ext4, -r runs resize2fs on the device.`],
    solution: `lvextend -r -l +100%FREE /dev/${vg}/${lv}`,
    setup: vm => stageVgLv(vm, { vg, lv, pvDev: '/dev/vdb1', pvSizeMiB: 2047, lvSizeMiB: 1024, fs: 'ext4' }),
    check: (pre, post) => {
      const fn = lvSizeAtLeast(pre, vg, lv, 2000) && lvHasFs(pre, vg, lv, 'ext4');
      const persist = lvSizeAtLeast(post, vg, lv, 2000) && lvHasFs(post, vg, lv, 'ext4');
      if (fn && persist) return ok([`${lv} consumed the free extents and the ext4 was resized.`]);
      if (lvSizeAtLeast(post, vg, lv, 1)) return fail([`${lv} exists but did not take all free space — use -l +100%FREE, not -L.`]);
      return fail([`No grown LV ${lv}. Run: lvextend -r -l +100%FREE /dev/${vg}/${lv}`]);
    },
  };
};

const b4: TaskBuilder = (rng: RNG) => {
  const vg = rng.vgName();
  const lv = rng.lvName();
  const target = rng.mountPath();
  return {
    id: 'd15q-growfs',
    title: 'Grow XFS manually on the mount point',
    prompt: `The LV /dev/${vg}/${lv} (XFS, mounted at ${target}) was extended with lvextend but WITHOUT -r — df still shows the old size. Grow the FILESYSTEM the correct way for XFS without unmounting.`,
    points: 10, domain: 'Storage',
    hints: ['XFS grows on the MOUNT POINT, not the device — resize2fs is ext4-only.', `xfs_growfs ${target} && df -h ${target}`],
    solution: `xfs_growfs ${target}`,
    setup: vm => stageVgLv(vm, { vg, lv, pvDev: '/dev/vdb1', pvSizeMiB: 4095, lvSizeMiB: 4092, fs: 'xfs', target, fstab: true }),
    check: (pre, post) => {
      const fn = lvExists(pre, vg, lv)?.mountedAt === target && lvHasFs(pre, vg, lv, 'xfs') && lvSizeAtLeast(pre, vg, lv, 4000);
      const persist = lvSizeAtLeast(post, vg, lv, 4000) && lvHasFs(post, vg, lv, 'xfs') && lvMountedPersistently(post, vg, lv, target);
      if (fn && persist) return ok([`XFS filesystem grown on ${target}; LV, df and fstab agree.`]);
      if (!fn) return fail([`State is off — ${lv} must still be XFS and mounted at ${target} (lvextend already grew it).`]);
      return partially(['LV intact but the filesystem was not grown — xfs_growfs on the MOUNT POINT.']);
    },
  };
};

const b5: TaskBuilder = (rng: RNG) => {
  const vg = rng.vgName();
  const lv = rng.lvName();
  const target = rng.mountPath();
  const realUuid = `d15q5-${rng.int(1000, 9999)}`;
  return {
    id: 'd15q-fixuuid',
    title: 'Repair a broken LV fstab UUID',
    prompt: `Boots end in EMERGENCY MODE: the fstab line for ${target} holds UUID=5555-stale-0009 but the LV /dev/${vg}/${lv} has a different UUID (blkid prints it). Correct the fstab line and mount -a successfully.`,
    points: 10, domain: 'Storage',
    hints: ['blkid /dev/' + vg + '/' + lv + ' shows the real UUID.', `Replace the stale UUID; keep: UUID=<real> ${target} xfs defaults 0 0`],
    solution: `sed -i "s|5555-stale-0009|$(blkid -s UUID -o value /dev/${vg}/${lv})|" /etc/fstab && mkdir -p ${target} && mount -a`,
    setup: vm => {
      stageVgLv(vm, { vg, lv, pvDev: '/dev/vdb1', pvSizeMiB: 2047, fs: 'xfs', uuid: realUuid });
      addFstabEntry(vm, `UUID=5555-stale-0009 ${target} xfs defaults 0 0`);
    },
    check: (pre, post) => {
      const entry = fstabEntryOk(post, target, { fstype: 'xfs', srcRe: new RegExp(`^UUID=${realUuid}$`) });
      const stale = fileMatches(post, '/etc/fstab', /5555-stale-0009/);
      const mounted = !!post.activeMounts[target] || lvExists(post, vg, lv)?.mountedAt === target;
      if (entry && !stale && mounted) return ok(['Stale UUID replaced; the LV mounts cleanly from fstab.']);
      if (entry && !stale) return partially(['fstab is correct now — finish with mkdir -p ' + target + ' && mount -a.']);
      if (stale) return fail(['The stale UUID 5555-stale-0009 is still in /etc/fstab — replace it with the blkid UUID of the LV.']);
      return fail([`No valid fstab entry for ${target} — UUID=<real from blkid> ${target} xfs defaults 0 0`]);
    },
  };
};

const b6: TaskBuilder = (rng: RNG) => {
  const vg = rng.vgName();
  const lv = rng.lvName();
  const target = rng.mountPath();
  return {
    id: 'd15q-verify',
    title: 'Exam combo: extend + keep persistence',
    prompt: `Grow /dev/${vg}/${lv} by 512M with filesystem resize (XFS), then verify the mount at ${target} still survives a reboot (fstab UUID entry untouched, mount -a clean). The grader reboots.`,
    points: 10, domain: 'Storage',
    hints: ['lvextend -r -L +512M — growing does NOT change the UUID, so fstab stays valid.', `Then verify: df -h ${target} && mount -a`],
    solution: `lvextend -r -L +512M /dev/${vg}/${lv} && mkdir -p ${target} && echo "UUID=$(blkid -s UUID -o value /dev/${vg}/${lv}) ${target} xfs defaults 0 0" >> /etc/fstab && mount -a`,
    setup: vm => stageVgLv(vm, { vg, lv, pvDev: '/dev/vdb1', pvSizeMiB: 4095, lvSizeMiB: 2044, fs: 'xfs', target, fstab: false }),
    check: (pre, post) => {
      const fn = lvSizeAtLeast(pre, vg, lv, 2044 + 500) && lvExists(pre, vg, lv)?.mountedAt === target;
      const persist = lvMountedPersistently(post, vg, lv, target) && lvSizeAtLeast(post, vg, lv, 2044 + 500);
      if (fn && persist) return ok([`${lv} grown and ${target} persists across the reboot.`]);
      if (!fn) return fail([`LV not grown by 512M — lvextend -r -L +512M /dev/${vg}/${lv}`]);
      return fail([`Grew OK but ${target} will not survive reboot — add UUID=<blkid value> to /etc/fstab and run mount -a.`]);
    },
  };
};

const modules: Module[] = [
  { id: 'd15m1', title: 'Extending VG & LV online', slides: [s1a, s1b], examples: [e1], labs: [lab1, lab2, lab3],
    warmups: [
      {
        id: 'd15m1w1', kind: 'build',
        prompt: 'Build the ONE command that grows /dev/vgdata/lvdata by 512M AND resizes the filesystem inside it in the same step.',
        tiles: ['lvextend', '-r', '-L', '+512M', '/dev/vgdata/lvdata'],
        answer: ['lvextend', '-r', '-L', '+512M', '/dev/vgdata/lvdata'],
        distractors: ['-l', '512M', 'xfs_growfs', '/dev/vdb1'],
        explain: 'The `+` prefix ADDS to the current size (without + you would SET the total to 512M). `-r` grows the filesystem too — it picks xfs_growfs or resize2fs automatically from the fs type.',
      },
      {
        id: 'd15m1w2', kind: 'chain',
        prompt: 'In ONE line: grow /dev/vgdata/lvdata by 512M WITHOUT resizing the filesystem, then grow the mounted XFS filesystem by hand.',
        tiles: ['lvextend', '-L', '+512M', '/dev/vgdata/lvdata', '&&', 'xfs_growfs', '/mnt/data'],
        answer: ['lvextend', '-L', '+512M', '/dev/vgdata/lvdata', '&&', 'xfs_growfs', '/mnt/data'],
        distractors: ['resize2fs', '/dev/vgdata/lvdata', '/mnt/data', '-r'],
        explain: 'Two-phase grow: lvextend enlarges the block device, then xfs_growfs grows XFS on the MOUNT POINT (it must stay mounted). resize2fs would fail — it is ext4-only.',
      },
      {
        id: 'd15m1w3', kind: 'missing',
        prompt: 'Grow /dev/vgdata/lvdata by 512M (adding to its current size) and resize the filesystem in the same command. Complete it.',
        broken: 'lvextend -r [ ___ ] /dev/vgdata/lvdata',
        options: ['-L +512M', '-L 512M', '-l +512M', '-L 512MiB+', '-l +512'],
        explain: '`-L +512M` adds 512 MiB to the current LV size; `-L 512M` would SET the total to 512M (a shrink here!). Lowercase `-l` counts extents/percentages, not MiB.',
      },
      {
        id: 'd15m1w4', kind: 'mistake',
        prompt: 'Task: add the free partition /dev/vdc1 to volume group vgdata. Both lines ran in order — tap the one that FAILED.',
        badCmd: 'vgextend vgdata /dev/vdc1\npvcreate /dev/vdc1',
        answerLine: 'vgextend vgdata /dev/vdc1',
        explain: 'vgextend only accepts devices that already carry an LVM label, so it refuses a raw partition. `pvcreate /dev/vdc1` must come FIRST; only then can vgextend add it to the pool.',
      },
    ] },
  { id: 'd15m2', title: 'Troubleshooting mounts', slides: [s2a, s2b], examples: [e2], labs: [lab4, lab5],
    warmups: [
      {
        id: 'd15m2w1', kind: 'chain',
        prompt: 'Boots land in emergency mode because a fstab UUID is stale. In ONE line: print the LV\'s real UUID, then (after fixing the line in the editor) test the mount table.',
        tiles: ['blkid', '/dev/vgdata/lvdata', '&&', 'vim', '/etc/fstab', '&&', 'mount', '-a'],
        answer: ['blkid', '/dev/vgdata/lvdata', '&&', 'vim', '/etc/fstab', '&&', 'mount', '-a'],
        distractors: ['reboot', 'umount', 'lsblk', ';'],
        explain: 'Repair recipe: `blkid` shows the REAL UUID, the editor replaces the stale one (fields unchanged), and a silent `mount -a` proves the next boot will be clean — never reboot to "test" fstab.',
      },
      {
        id: 'd15m2w2', kind: 'mistake',
        prompt: 'The XFS LV was extended with lvextend but df still shows the old size. The lines ran in order — tap the one that FAILED to grow the filesystem.',
        badCmd: 'lvextend -L +512M /dev/vgdata/lvdata\nresize2fs /dev/vgdata/lvdata',
        answerLine: 'resize2fs /dev/vgdata/lvdata',
        explain: 'resize2fs is for ext4 only — on XFS it errors out. XFS grows with `xfs_growfs /mnt/data` (the mount point), or avoid the choice entirely with `lvextend -r`.',
      },
      {
        id: 'd15m2w3', kind: 'missing',
        prompt: 'Complete the command that grows the mounted XFS filesystem on /mnt/data to fill its (already larger) LV.',
        broken: 'xfs_growfs [ ___ ]',
        options: ['/mnt/data', '/dev/vgdata/lvdata', '/dev/mapper/vgdata-lvdata', '/etc/fstab', '-L /mnt/data'],
        explain: 'xfs_growfs takes the MOUNT POINT and grows the XFS filesystem into the LV\'s new size — while mounted. resize2fs takes the DEVICE instead, and only works on ext4.',
      },
      {
        id: 'd15m2w4', kind: 'build',
        prompt: 'Build the command that shows the FILESYSTEM size of /mnt/data in human-readable units — the check that proves a resize actually landed.',
        tiles: ['df', '-h', '/mnt/data'],
        answer: ['df', '-h', '/mnt/data'],
        distractors: ['du', 'lvs', 'lsblk', '-i'],
        explain: '`df -h` reports the filesystem size on the mount point — the number that must grow. `lvs`/`lsblk` show the LV size, which can legitimately be bigger than the filesystem after a no--r extend.',
      },
    ] },
];

export const day15: Day = {
  day: 15,
  title: 'Local Storage III: Extending Storage & Non-Destructive Operations',
  domains: ['Storage'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6],
  quizCount: 8,
};
