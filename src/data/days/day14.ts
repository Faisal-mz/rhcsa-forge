// Day 14 — Local Storage II: LVM Creation & Local File Systems
import type { Day, Module, Slide, WorkedExample, LabExercise, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import type { RhelVM } from '../../engine/virtualSystem';
import { addFstabEntry } from '../../engine/virtualSystem';
import {
  ok, fail, partially, partitionExists, lvExists, lvSizeAtLeast, lvHasFs,
  lvMountedPersistently, vgHasPv, fstabEntryOk, fstabHas,
} from '../../engine/grading';

// ---------------- shared local helpers ----------------
function stagePartition(vm: RhelVM, disk: string, name: string, sizeMiB: number, uuid: string, type: 'part' | 'lvm' = 'part'): void {
  const d = vm.disks.find(x => x.name === disk);
  if (!d) return;
  const start = d.parts.length ? d.parts[d.parts.length - 1].endMiB + 1 : 1;
  d.parts.push({ disk, name, startMiB: start, endMiB: start + sizeMiB, sizeMiB, uuid, type });
}

interface StagedLvOpts {
  vg: string; lv: string; pvDev: string; pvSizeMiB: number;
  lvSizeMiB?: number; peSizeMiB?: number;
  fs?: 'xfs' | 'ext4' | 'vfat'; label?: string; uuid?: string;
  target?: string; fstab?: boolean;
}
/** Programmatically stage a PV→VG→LV stack (as if the student had built it). */
function stageVgLv(vm: RhelVM, o: StagedLvOpts): void {
  const pe = o.peSizeMiB ?? 4;
  const partName = o.pvDev.replace('/dev/', '');
  const diskName = partName.replace(/\d+$/, '');
  const lvSize = o.lvSizeMiB ?? Math.floor(o.pvSizeMiB / 2 / pe) * pe;
  const uuid = o.uuid ?? `d14-${o.vg}-${o.lv}`;
  stagePartition(vm, diskName, partName, o.pvSizeMiB, uuid + '-pv', 'lvm');
  const part = vm.disks.flatMap(d => d.parts).find(p => p.name === partName);
  if (part) part.pvUsedBy = o.vg;
  vm.vgs[o.vg] = {
    name: o.vg, pvs: [o.pvDev], peSizeMiB: pe,
    freeMiB: Math.floor(o.pvSizeMiB / pe) * pe - lvSize,
    lvs: [{ name: o.lv, vg: o.vg, sizeMiB: lvSize, uuid, fs: o.fs, label: o.label, mountedAt: o.target, swapOn: false }],
  };
  if (o.target) {
    vm.activeMounts[o.target] = { source: `/dev/mapper/${o.vg}-${o.lv}`, fstype: o.fs ?? 'xfs', opts: 'defaults' };
    if (o.fstab) addFstabEntry(vm, `UUID=${uuid} ${o.target} ${o.fs ?? 'xfs'} defaults 0 0`);
  }
}

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'Building the LVM Stack: PV → VG → LV',
  blocks: [
    { kind: 'title', text: 'Three commands, in order' },
    { kind: 'syntax', segments: [
      { text: 'pvcreate', role: 'cmd' }, { text: ' /dev/vdb1', role: 'arg' },
      { text: '     # stamp LVM label on the partition (or whole disk)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'vgcreate', role: 'cmd' }, { text: ' -s ', role: 'flag' }, { text: '8', role: 'arg' },
      { text: ' ', role: 'plain' }, { text: 'vgname', role: 'arg' }, { text: ' /dev/vdb1', role: 'arg' },
      { text: '  # pool the PVs; -s PE size (MiB)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'lvcreate', role: 'cmd' }, { text: ' -L ', role: 'flag' }, { text: '512M', role: 'arg' },
      { text: ' -n ', role: 'flag' }, { text: 'lvname', role: 'arg' }, { text: ' vgname', role: 'arg' },
      { text: '   # fixed size (M|G)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'lvcreate', role: 'cmd' }, { text: ' -l ', role: 'flag' }, { text: '100%FREE', role: 'arg' },
      { text: ' -n ', role: 'flag' }, { text: 'lvname', role: 'arg' }, { text: ' vgname', role: 'arg' },
      { text: ' # consume ALL remaining VG space', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'persist', text: '-L is lowercase-l for percentages: `-l 100%FREE` uses every remaining extent. `-s 8` sets a PE of 8 MiB — sizes given via -L round UP to a whole PE. Exam tasks that say "use all remaining space" want -l 100%FREE.' },
  ],
};
const s1b: Slide = {
  title: 'Format, Mount & Persist an LV',
  blocks: [
    { kind: 'title', text: 'An LV is a disk to the rest of the system' },
    { kind: 'syntax', segments: [
      { text: 'mkfs.xfs', role: 'cmd' }, { text: ' /dev/vgname/lvname', role: 'arg' },
      { text: '   # format the LV (XFS default on RHEL 10)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'mkdir', role: 'cmd' }, { text: ' -p', role: 'flag' }, { text: ' /mnt/data', role: 'arg' },
      { text: ' && ', role: 'op' }, { text: 'mount', role: 'cmd' }, { text: ' /dev/vgname/lvname /mnt/data', role: 'arg' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'echo', role: 'cmd' }, { text: ' "UUID=', role: 'arg' }, { text: '<from-blkid>', role: 'plain' },
      { text: ' /mnt/data xfs defaults 0 0"', role: 'arg' }, { text: ' >> ', role: 'op' }, { text: '/etc/fstab', role: 'arg' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'blkid', role: 'cmd' }, { text: ' /dev/vgname/lvname', role: 'arg' },
      { text: '   # grab the UUID for fstab', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: a mount made without an /etc/fstab entry VANISHES on reboot. Copy the LV UUID from blkid into fstab and test with mount -a before submitting.' },
  ],
};

const s2a: Slide = {
  title: 'Filesystem Types & Labels on LVs',
  blocks: [
    { kind: 'title', text: 'Same mkfs, same labels — on /dev/vg/lv' },
    { kind: 'syntax', segments: [
      { text: 'mkfs.ext4', role: 'cmd' }, { text: ' -L ', role: 'flag' }, { text: 'backup', role: 'arg' },
      { text: ' /dev/vgname/lvname', role: 'arg' }, { text: '  # ext4 + label', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'mkfs.vfat', role: 'cmd' }, { text: ' -L ', role: 'flag' }, { text: 'exchange', role: 'arg' },
      { text: ' /dev/vgname/lvname', role: 'arg' }, { text: '  # FAT + label', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'blkid', role: 'cmd' }, { text: ' /dev/mapper/vgname-lvname', role: 'arg' },
      { text: '   # UUID=, TYPE=, LABEL= all here', role: 'comment' },
    ] },
    { kind: 'text', text: 'LV device names work two ways: /dev/vgname/lvname and /dev/mapper/vgname-lvname (both appear in lsblk/blkid output). Labels are stamped at mkfs time only — you cannot relabel without reformatting (or fs-specific tools).' },
    { kind: 'callout', variant: 'persist', text: 'Verify with `lvs` (LV names/sizes), `vgs` (VG free space), `pvs` (which PVs back which VG). Graders read these the same way you should.' },
  ],
};
const s2b: Slide = {
  title: 'Tearing It Down: lvremove → vgremove → pvremove',
  blocks: [
    { kind: 'title', text: 'Reverse the build order, umount FIRST' },
    { kind: 'syntax', segments: [
      { text: 'umount', role: 'cmd' }, { text: ' /mnt/data', role: 'arg' },
      { text: '   # 1. nothing may be using the LV', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'lvremove', role: 'cmd' }, { text: ' /dev/vgname/lvname', role: 'arg' },
      { text: '  # 2. remove the LV (confirm with y)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'vgremove', role: 'cmd' }, { text: ' vgname', role: 'arg' },
      { text: '              # 3. only when the VG has NO LVs', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'pvremove', role: 'cmd' }, { text: ' /dev/vdb1', role: 'arg' },
      { text: '           # 4. wipe the PV label last', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'The order is enforced by the tools: vgremove refuses while LVs exist; pvremove refuses while the PV is still in a VG; lvremove refuses on a mounted LV. Also remove any /etc/fstab line for the LV — a stale fstab entry means EMERGENCY MODE at next boot.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Build an LVM volume end to end',
  steps: [
    { cmd: 'pvcreate /dev/vdb1', output: 'Physical volume "/dev/vdb1" successfully created.', note: 'The partition must exist first (parted) — PVs can also be whole disks.' },
    { cmd: 'vgcreate -s 8 vgdata /dev/vdb1', output: 'Volume group "vgdata" successfully created', note: '-s 8 → 8 MiB physical extents; -L sizes round up to whole PEs.' },
    { cmd: 'lvcreate -L 512M -n lvdata vgdata', output: 'Logical volume "lvdata" created.', note: '512 MiB taken from the VG free space.' },
    { cmd: 'mkfs.xfs /dev/vgdata/lvdata', output: 'meta-data=/dev/vgdata/lvdata ... Creating XFS filesystem', note: 'Format through either /dev/vgdata/lvname or /dev/mapper/vgdata-lvdata.' },
    { cmd: 'blkid /dev/mapper/vgdata-lvdata', output: '/dev/mapper/vgdata-lvdata: UUID="..." TYPE="xfs"', note: 'Use this UUID in fstab — NEVER /dev/vdb1 (that is the PV!).' },
  ],
  configTab: {
    label: '/etc/fstab', path: '/etc/fstab',
    content: '# /etc/fstab\nUUID=3f2a1b0c-9d8e-7f6a-5b4c-3d2e1f0a9b8c /mnt/data xfs defaults 0 0\n',
  },
};
const e2: WorkedExample = {
  title: 'Safe teardown in reverse order',
  steps: [
    { cmd: 'umount /mnt/data', output: '(no output)', note: 'Mounted LVs cannot be removed — umount first.' },
    { cmd: 'lvremove /dev/vgdata/lvdata', output: 'Do you really want to remove ...? [y/n]: y\nLogical volume "lvdata" successfully removed.', note: 'Interactive confirm — answer y. In scripts: lvremove -f.' },
    { cmd: 'vgremove vgdata', output: 'Volume group "vgdata" successfully removed', note: 'Fails if any LV still exists — that failure is your order reminder.' },
    { cmd: 'pvremove /dev/vdb1', output: 'Labels on physical volume "/dev/vdb1" successfully wiped.', note: 'Only works once the PV is no longer part of any VG.' },
    { cmd: 'vim /etc/fstab', output: '(delete the stale UUID line)', note: 'A leftover fstab line for a deleted LV = emergency mode at next boot.' },
  ],
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd14l1',
  prompt: 'Build the full stack: make /dev/vdb1 (already partitioned) a PV, create volume group "vgapp" on it with 8MiB extents, create a 512M logical volume "lvapp", format it XFS, mount it at /mnt/app, and make the mount persistent via /etc/fstab.',
  hint1: 'pvcreate /dev/vdb1 → vgcreate -s 8 vgapp /dev/vdb1 → lvcreate -L 512M -n lvapp vgapp.',
  hint2: 'mkfs.xfs /dev/vgapp/lvapp && mkdir -p /mnt/app && mount, then copy the blkid UUID into fstab.',
  hint3: 'pvcreate /dev/vdb1 && vgcreate -s 8 vgapp /dev/vdb1 && lvcreate -L 512M -n lvapp vgapp && mkfs.xfs /dev/vgapp/lvapp && mkdir -p /mnt/app && echo "UUID=$(blkid -s UUID -o value /dev/vgapp/lvapp) /mnt/app xfs defaults 0 0" >> /etc/fstab && mount -a',
  solution: 'pvcreate /dev/vdb1 && vgcreate -s 8 vgapp /dev/vdb1 && lvcreate -L 512M -n lvapp vgapp && mkfs.xfs /dev/vgapp/lvapp && mkdir -p /mnt/app && echo "UUID=$(blkid -s UUID -o value /dev/vgapp/lvapp) /mnt/app xfs defaults 0 0" >> /etc/fstab && mount -a',
  setup: vm => stagePartition(vm, 'vdb', 'vdb1', 2047, 'd14-l1-pv'),
  check: vm => {
    const msgs: string[] = [];
    if (!vgHasPv(vm, 'vgapp', '/dev/vdb1')) return fail(['No VG "vgapp" backed by /dev/vdb1 — pvcreate /dev/vdb1, then vgcreate -s 8 vgapp /dev/vdb1.']);
    if (!lvExists(vm, 'vgapp', 'lvapp')) return fail(['LV lvapp missing — lvcreate -L 512M -n lvapp vgapp']);
    if (!lvHasFs(vm, 'vgapp', 'lvapp', 'xfs')) msgs.push('lvapp has no XFS filesystem — mkfs.xfs /dev/vgapp/lvapp.');
    if (lvExists(vm, 'vgapp', 'lvapp')?.mountedAt !== '/mnt/app') msgs.push('lvapp is not mounted at /mnt/app — mkdir then mount.');
    const fstabOk = fstabEntryOk(vm, '/mnt/app', { fstype: 'xfs', srcRe: /^UUID=/ });
    if (!fstabOk) msgs.push('No UUID= fstab entry for /mnt/app — the mount will vanish on reboot.');
    if (msgs.length) return { functionOk: lvExists(vm, 'vgapp', 'lvapp')?.mountedAt === '/mnt/app', persistOk: fstabOk, messages: msgs };
    return ok(['VG/LV created, XFS formatted, mounted, and fstab-persistent.']);
  },
};
const lab2: LabExercise = {
  id: 'd14l2',
  prompt: 'Create volume group "vgbulk" from /dev/vdb2 (already partitioned) with default (4MiB) extents, then consume ALL remaining VG free space in a logical volume named "lvbulk" and format it XFS.',
  hint1: 'The trick flag for "use everything left": lvcreate -l 100%FREE -n lvbulk vgbulk.',
  hint2: 'pvcreate /dev/vdb2 && vgcreate vgbulk /dev/vdb2 && lvcreate -l 100%FREE -n lvbulk vgbulk',
  hint3: 'pvcreate /dev/vdb2 && vgcreate vgbulk /dev/vdb2 && lvcreate -l 100%FREE -n lvbulk vgbulk && mkfs.xfs /dev/vgbulk/lvbulk',
  solution: 'pvcreate /dev/vdb2 && vgcreate vgbulk /dev/vdb2 && lvcreate -l 100%FREE -n lvbulk vgbulk && mkfs.xfs /dev/vgbulk/lvbulk',
  setup: vm => stagePartition(vm, 'vdb', 'vdb2', 2047, 'd14-l2-pv'),
  check: vm => {
    if (!vgHasPv(vm, 'vgbulk', '/dev/vdb2')) return fail(['VG vgbulk with PV /dev/vdb2 not found — pvcreate /dev/vdb2 && vgcreate vgbulk /dev/vdb2.']);
    const lv = lvExists(vm, 'vgbulk', 'lvbulk');
    if (!lv) return fail(['lvbulk missing — lvcreate -l 100%FREE -n lvbulk vgbulk']);
    if (lv.sizeMiB < 2000) return partially([`lvbulk is only ${lv.sizeMiB}MiB but the VG has ~2GiB — use -l 100%FREE (not -L) to consume all free space.`]);
    if (!lvHasFs(vm, 'vgbulk', 'lvbulk', 'xfs')) return fail(['lvbulk has no filesystem — mkfs.xfs /dev/vgbulk/lvbulk']);
    return ok(['lvbulk consumed 100% of the VG and is XFS-formatted.']);
  },
};
const lab3: LabExercise = {
  id: 'd14l3',
  prompt: 'An LV is already built and mounted at /srv/backup — but someone skipped the /etc/fstab step. Add the correct UUID= line so the mount survives reboot (the LV is /dev/vgweb/lvweb, xfs).',
  hint1: 'blkid /dev/mapper/vgweb-lvweb prints the UUID you need.',
  hint2: 'echo "UUID=<value> /srv/backup xfs defaults 0 0" >> /etc/fstab, then mount -a to verify.',
  hint3: 'echo "UUID=$(blkid -s UUID -o value /dev/vgweb/lvweb) /srv/backup xfs defaults 0 0" >> /etc/fstab && mount -a',
  solution: 'echo "UUID=$(blkid -s UUID -o value /dev/vgweb/lvweb) /srv/backup xfs defaults 0 0" >> /etc/fstab && mount -a',
  setup: vm => stageVgLv(vm, { vg: 'vgweb', lv: 'lvweb', pvDev: '/dev/vdb1', pvSizeMiB: 2047, fs: 'xfs', target: '/srv/backup', fstab: false }),
  check: vm => {
    if (!fstabEntryOk(vm, '/srv/backup', { fstype: 'xfs', srcRe: /^UUID=/ })) return fail(['No UUID= fstab entry for /srv/backup — copy the UUID from blkid, never the device path.']);
    if (!lvMountedPersistently(vm, 'vgweb', 'lvweb', '/srv/backup')) return fail(['Entry exists but /srv/backup is not currently mounted — run mount -a.']);
    return ok(['lvweb mount is now fstab-persistent.']);
  },
};
const lab4: LabExercise = {
  id: 'd14l4',
  prompt: 'Create an LV "lvbackup" (512M, in new VG "vgbackup" from /dev/vdb3 — already partitioned), format it ext4 with the filesystem label BACKUPS, and verify with blkid.',
  hint1: 'Same as XFS but mkfs.ext4, and -L stamps the label at format time.',
  hint2: 'mkfs.ext4 -L BACKUPS /dev/vgbackup/lvbackup — blkid must show LABEL="BACKUPS".',
  hint3: 'pvcreate /dev/vdb3 && vgcreate vgbackup /dev/vdb3 && lvcreate -L 512M -n lvbackup vgbackup && mkfs.ext4 -L BACKUPS /dev/vgbackup/lvbackup && blkid',
  solution: 'pvcreate /dev/vdb3 && vgcreate vgbackup /dev/vdb3 && lvcreate -L 512M -n lvbackup vgbackup && mkfs.ext4 -L BACKUPS /dev/vgbackup/lvbackup && blkid',
  setup: vm => stagePartition(vm, 'vdb', 'vdb3', 1023, 'd14-l4-pv'),
  check: vm => {
    if (!lvExists(vm, 'vgbackup', 'lvbackup')) return fail(['lvbackup missing — pvcreate, vgcreate vgbackup /dev/vdb3, lvcreate -L 512M -n lvbackup vgbackup.']);
    if (!lvHasFs(vm, 'vgbackup', 'lvbackup', 'ext4')) return fail(['lvbackup is not ext4 — mkfs.ext4 /dev/vgbackup/lvbackup']);
    const lv = lvExists(vm, 'vgbackup', 'lvbackup');
    if (lv?.label !== 'BACKUPS') return fail([`Label is "${lv?.label ?? ''}" — recreate with mkfs.ext4 -L BACKUPS (labels are stamped at format time).`]);
    return ok(['lvbackup is ext4 labeled BACKUPS — blkid-verifiable.']);
  },
};
const lab5: LabExercise = {
  id: 'd14l5',
  prompt: 'Create LV "lvshare" (256M) in VG "vgshare" (PV /dev/vdb4, already partitioned), format it vfat with label EXCHANGE, then mount it at /mnt/exchange.',
  hint1: 'vfat works on LVs exactly like on partitions.',
  hint2: 'mkfs.vfat -L EXCHANGE /dev/vgshare/lvshare && mkdir -p /mnt/exchange && mount /dev/vgshare/lvshare /mnt/exchange',
  hint3: 'pvcreate /dev/vdb4 && vgcreate vgshare /dev/vdb4 && lvcreate -L 256M -n lvshare vgshare && mkfs.vfat -L EXCHANGE /dev/vgshare/lvshare && mkdir -p /mnt/exchange && mount /dev/vgshare/lvshare /mnt/exchange',
  solution: 'pvcreate /dev/vdb4 && vgcreate vgshare /dev/vdb4 && lvcreate -L 256M -n lvshare vgshare && mkfs.vfat -L EXCHANGE /dev/vgshare/lvshare && mkdir -p /mnt/exchange && mount /dev/vgshare/lvshare /mnt/exchange',
  setup: vm => stagePartition(vm, 'vdb', 'vdb4', 511, 'd14-l5-pv'),
  check: vm => {
    const lv = lvExists(vm, 'vgshare', 'lvshare');
    if (!lv) return fail(['lvshare missing — build vgshare first.']);
    if (lv.fs !== 'vfat') return fail(['lvshare is not vfat — mkfs.vfat /dev/vgshare/lvshare']);
    if (lv.label !== 'EXCHANGE') return fail([`Label is "${lv.label ?? ''}" — recreate with mkfs.vfat -L EXCHANGE.`]);
    if (lv.mountedAt !== '/mnt/exchange') return fail(['Not mounted at /mnt/exchange — mkdir -p then mount /dev/vgshare/lvshare /mnt/exchange.']);
    return ok(['vfat LV with label EXCHANGE mounted at /mnt/exchange.']);
  },
};
const lab6: LabExercise = {
  id: 'd14l6',
  prompt: 'Fully remove the LVM stack from lab1 (vgapp/lvapp on /dev/vdb1, currently mounted at /mnt/app with an fstab entry): unmount it, remove the LV, VG and PV in the SAFE ORDER, and delete the stale fstab line.',
  hint1: 'Order: umount → lvremove → vgremove → pvremove. fstab edits: delete the UUID line for /mnt/app.',
  hint2: 'umount /mnt/app && lvremove /dev/vgapp/lvapp && vgremove vgapp && pvremove /dev/vdb1',
  hint3: 'umount /mnt/app && lvremove /dev/vgapp/lvapp && vgremove vgapp && pvremove /dev/vdb1  →  vim /etc/fstab to delete the stale line',
  solution: 'umount /mnt/app && lvremove /dev/vgapp/lvapp && vgremove vgapp && pvremove /dev/vdb1',
  setup: vm => {
    stageVgLv(vm, { vg: 'vgapp', lv: 'lvapp', pvDev: '/dev/vdb1', pvSizeMiB: 2047, fs: 'xfs', target: '/mnt/app', fstab: true });
  },
  check: vm => {
    if (lvExists(vm, 'vgapp', 'lvapp')) return fail(['lvapp still exists — umount /mnt/app, then lvremove /dev/vgapp/lvapp (answer y).']);
    if (vm.vgs['vgapp']) return fail(['vgapp still exists — vgremove vgapp (only works after the LV is gone).']);
    if (partitionExists(vm, '/dev/vdb1')?.pvUsedBy) return fail(['PV label still on /dev/vdb1 — finish with pvremove /dev/vdb1.']);
    if (fstabHas(vm, '/mnt/app')) return partially(['LVM is gone but a stale fstab line for /mnt/app remains — that means EMERGENCY MODE at next boot. Delete it.']);
    return ok(['Stack removed in the safe order, no stale fstab entry.']);
  },
};

// ---------------- Quiz builders ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const vg = rng.vgName();
  const pe = rng.pick([4, 8]);
  return {
    id: 'd14q-pvvg',
    title: `Create PV + VG "${vg}"`,
    prompt: `/dev/vdb1 is already a partition. Make it a physical volume and create volume group "${vg}" on it${pe === 8 ? ' with 8MiB physical extents (-s 8)' : ''}.`,
    points: 10, domain: 'Storage',
    hints: ['pvcreate stamps the LVM label; vgcreate pools PVs into a group.', `pvcreate /dev/vdb1 && vgcreate ${pe === 8 ? '-s 8 ' : ''}${vg} /dev/vdb1`],
    solution: `pvcreate /dev/vdb1 && vgcreate ${pe === 8 ? '-s 8 ' : ''}${vg} /dev/vdb1`,
    setup: vm => stagePartition(vm, 'vdb', 'vdb1', 2047, 'd14q1-pv'),
    check: (pre, post) => {
      const fn = vgHasPv(pre, vg, '/dev/vdb1');
      const persist = vgHasPv(post, vg, '/dev/vdb1');
      const peOk = pe === 4 || pre.vgs[vg]?.peSizeMiB === 8;
      if (fn && persist && peOk) return ok([`VG ${vg} created and backed by /dev/vdb1.`]);
      if (fn && persist) return partially([`VG ${vg} exists but the PE size must be 8MiB — vgcreate -s 8 ${vg} /dev/vdb1 (remove and recreate).`]);
      return fail([`No VG ${vg} on /dev/vdb1. Run: pvcreate /dev/vdb1 && vgcreate -s 8 ${vg} /dev/vdb1`]);
    },
  };
};

const b2: TaskBuilder = (rng: RNG) => {
  const vg = rng.vgName();
  const lv = rng.lvName();
  const size = rng.sizeMiB();
  const target = rng.mountPath();
  return {
    id: 'd14q-lv',
    title: `LV ${lv}: create, format, persistent mount`,
    prompt: `On the existing VG "${vg}" create a ${size}M logical volume "${lv}", format it XFS, mount it at ${target}, and add the UUID= fstab entry so the mount survives reboot.`,
    points: 10, domain: 'Storage',
    hints: [`lvcreate -L ${size}M -n ${lv} ${vg}`, `mkfs.xfs /dev/${vg}/${lv}; mkdir -p ${target}; fstab: UUID=<blkid> ${target} xfs defaults 0 0; mount -a`],
    solution: `lvcreate -L ${size}M -n ${lv} ${vg} && mkfs.xfs /dev/${vg}/${lv} && mkdir -p ${target} && echo "UUID=$(blkid -s UUID -o value /dev/${vg}/${lv}) ${target} xfs defaults 0 0" >> /etc/fstab && mount -a`,
    setup: vm => stageVgLv(vm, { vg, lv: 'seedlv', pvDev: '/dev/vdb1', pvSizeMiB: 4095, peSizeMiB: 8 }),
    check: (pre, post) => {
      const fn = lvExists(pre, vg, lv) !== undefined && lvSizeAtLeast(pre, vg, lv, size - 8) && lvExists(pre, vg, lv)?.mountedAt === target;
      const persist = lvMountedPersistently(post, vg, lv, target) && lvHasFs(post, vg, lv, 'xfs');
      if (fn && persist) return ok([`${lv} is XFS-formatted at ${target} and reboot-safe via fstab.`]);
      if (!fn) return fail([`LV ${lv} (${size}M, XFS, mounted at ${target}) not found. lvcreate -L ${size}M -n ${lv} ${vg} first.`]);
      return partially(['Works now but the fstab UUID entry is missing/wrong — copy it from blkid and run mount -a.']);
    },
  };
};

const b3: TaskBuilder = (rng: RNG) => {
  const vg = rng.vgName();
  const lv = rng.lvName();
  const target = rng.mountPath();
  return {
    id: 'd14q-free',
    title: 'Consume 100%FREE VG space',
    prompt: `Create a logical volume "${lv}" that uses ALL remaining free space in VG "${vg}" (extents, not a fixed size!), format it XFS and mount it at ${target}. The VG has about 2 GiB free.`,
    points: 10, domain: 'Storage',
    hints: ['-l (lowercase) = extents: lvcreate -l 100%FREE -n ' + lv + ' ' + vg, `Then mkfs.xfs /dev/${vg}/${lv} && mkdir -p ${target} && mount /dev/${vg}/${lv} ${target}`],
    solution: `lvcreate -l 100%FREE -n ${lv} ${vg} && mkfs.xfs /dev/${vg}/${lv} && mkdir -p ${target} && mount /dev/${vg}/${lv} ${target}`,
    setup: vm => stageVgLv(vm, { vg, lv: 'keptlv', pvDev: '/dev/vdb1', pvSizeMiB: 2047, lvSizeMiB: 512 }),
    check: (pre, post) => {
      const fn = lvSizeAtLeast(pre, vg, lv, 1500) && lvExists(pre, vg, lv)?.mountedAt === target;
      const persist = lvSizeAtLeast(post, vg, lv, 1500) && lvHasFs(post, vg, lv, 'xfs');
      if (fn && persist) return ok([`${lv} consumed all free extents and is mounted.`]);
      if (lvSizeAtLeast(post, vg, lv, 1) && lvSizeAtLeast(pre, vg, lv, 1)) return fail([`${lv} exists but did NOT take all free space — use -l 100%FREE (not -L).`]);
      return fail([`No full-size LV ${lv}. Run: lvcreate -l 100%FREE -n ${lv} ${vg}`]);
    },
  };
};

const b4: TaskBuilder = (rng: RNG) => {
  const vg = rng.vgName();
  const lv = rng.lvName();
  const target = rng.mountPath();
  return {
    id: 'd14q-fstab',
    title: 'Make the LV mount survive reboot',
    prompt: `The logical volume /dev/${vg}/${lv} (xfs) is mounted at ${target} but there is NO /etc/fstab entry — the next reboot would drop it. Add the correct UUID= entry and verify with mount -a.`,
    points: 10, domain: 'Storage',
    hints: ['blkid /dev/mapper/' + vg + '-' + lv + ' gives the UUID.', `echo "UUID=<value> ${target} xfs defaults 0 0" >> /etc/fstab && mount -a`],
    solution: `echo "UUID=$(blkid -s UUID -o value /dev/${vg}/${lv}) ${target} xfs defaults 0 0" >> /etc/fstab && mount -a`,
    setup: vm => stageVgLv(vm, { vg, lv, pvDev: '/dev/vdb1', pvSizeMiB: 2047, fs: 'xfs', target, fstab: false }),
    check: (pre, post) => {
      const fn = fstabEntryOk(pre, target, { fstype: 'xfs', srcRe: /^UUID=/ });
      const persist = lvMountedPersistently(post, vg, lv, target);
      if (fn && persist) return ok([`${target} is now fstab-persistent on ${lv}.`]);
      if (!fn) return fail([`No UUID= fstab entry for ${target}. Copy the UUID from blkid — the mount currently dies at reboot.`]);
      return partially(['Fstab entry exists but the source is not the LV — point it at the LV UUID from blkid.']);
    },
  };
};

const b5: TaskBuilder = (rng: RNG) => {
  const vg = rng.vgName();
  const lv = rng.lvName();
  const label = rng.pick(['BACKUPS', 'MEDIA', 'ARCHIVE']);
  return {
    id: 'd14q-ext4label',
    title: `ext4 LV labeled "${label}"`,
    prompt: `Format the existing LV /dev/${vg}/${lv} as ext4 with the filesystem label "${label}", then prove both with blkid.`,
    points: 10, domain: 'Storage',
    hints: ['mkfs.ext4 -L stamps the label in one step.', `mkfs.ext4 -L ${label} /dev/${vg}/${lv} && blkid /dev/${vg}/${lv}`],
    solution: `mkfs.ext4 -L ${label} /dev/${vg}/${lv} && blkid /dev/${vg}/${lv}`,
    setup: vm => stageVgLv(vm, { vg, lv, pvDev: '/dev/vdb1', pvSizeMiB: 2047, lvSizeMiB: 512 }),
    check: (pre, post) => {
      const fn = lvHasFs(pre, vg, lv, 'ext4') && lvExists(pre, vg, lv)?.label === label;
      const persist = lvHasFs(post, vg, lv, 'ext4') && lvExists(post, vg, lv)?.label === label;
      if (fn && persist) return ok([`${lv} is ext4 with label "${label}".`]);
      return fail([`/dev/${vg}/${lv} must be ext4 with label "${label}": mkfs.ext4 -L ${label} /dev/${vg}/${lv}`]);
    },
  };
};

const b6: TaskBuilder = (rng: RNG) => {
  const vg = rng.vgName();
  const lv = rng.lvName();
  const target = rng.mountPath();
  return {
    id: 'd14q-remove',
    title: 'Tear down the LVM stack safely',
    prompt: `Remove the whole LVM stack for VG "${vg}" (LV "${lv}" is mounted at ${target} and has an fstab entry): unmount first, then lvremove, vgremove, pvremove — in that order.`,
    points: 10, domain: 'Storage',
    hints: ['Mounted LVs refuse removal — umount ' + target + ' first.', `umount ${target} && lvremove /dev/${vg}/${lv} && vgremove ${vg} && pvremove /dev/vdb1`],
    solution: `umount ${target} && lvremove /dev/${vg}/${lv} && vgremove ${vg} && pvremove /dev/vdb1 && sed -i "\\|${target}|d" /etc/fstab`,
    setup: vm => stageVgLv(vm, { vg, lv, pvDev: '/dev/vdb1', pvSizeMiB: 2047, fs: 'xfs', target, fstab: true }),
    check: (pre, post) => {
      const fn = !lvExists(pre, vg, lv) && !pre.vgs[vg] && !partitionExists(pre, '/dev/vdb1')?.pvUsedBy;
      const persist = !lvExists(post, vg, lv) && !post.vgs[vg] && !partitionExists(post, '/dev/vdb1')?.pvUsedBy
        && !fstabEntryOk(post, target, {});
      if (fn && persist) return ok(['LV, VG and PV removed in the safe order; no stale fstab entry.']);
      if (lvExists(pre, vg, lv) && lvExists(pre, vg, lv)?.mountedAt === target) return fail([`lvremove refused — the LV is still mounted. umount ${target} first.`]);
      if (post.vgs[vg]) return fail([`VG ${vg} still exists — lvremove must complete before vgremove ${vg}.`]);
      return fail([`Removal incomplete. Order: umount ${target} → lvremove /dev/${vg}/${lv} → vgremove ${vg} → pvremove /dev/vdb1`]);
    },
  };
};

const modules: Module[] = [
  { id: 'd14m1', title: 'LVM create', slides: [s1a, s1b], examples: [e1], labs: [lab1, lab2, lab3],
    warmups: [
      {
        id: 'd14m1w1', kind: 'build',
        prompt: 'Build the command that creates a 512M logical volume named lvapp inside the volume group vgapp.',
        tiles: ['lvcreate', '-L', '512M', '-n', 'lvapp', 'vgapp'],
        answer: ['lvcreate', '-L', '512M', '-n', 'lvapp', 'vgapp'],
        distractors: ['-l', '-s 8', '-n 512M', '/dev/vdb1'],
        explain: '`-L 512M` = fixed size, `-n lvapp` = name, the VG goes last. Lowercase `-l` is for extents/percentages like 100%FREE — the classic exam confusion.',
      },
      {
        id: 'd14m1w2', kind: 'chain',
        prompt: 'In ONE line: make /dev/vdb1 an LVM physical volume, then create volume group vgapp on it with 8MiB extents.',
        tiles: ['pvcreate', '/dev/vdb1', '&&', 'vgcreate', '-s', '8', 'vgapp', '/dev/vdb1'],
        answer: ['pvcreate', '/dev/vdb1', '&&', 'vgcreate', '-s', '8', 'vgapp', '/dev/vdb1'],
        distractors: ['lvcreate', 'vgextend', '-L', '-s 8 vgapp'],
        explain: 'vgcreate refuses a raw partition — `pvcreate` stamps the LVM label first. `-s 8` sets 8MiB physical extents; sizes given with -L round UP to whole PEs.',
      },
      {
        id: 'd14m1w3', kind: 'missing',
        prompt: 'The task says lvbulk must use ALL remaining space in vgbulk. Complete the lvcreate command.',
        broken: 'lvcreate [ ___ ] -n lvbulk vgbulk',
        options: ['-l 100%FREE', '-L 100%FREE', '-l 100%VG', '-L 2G', '-l 100%PVS'],
        explain: 'Lowercase `-l` takes extents/percentages: `-l 100%FREE` consumes every free extent in the VG. Uppercase `-L` is a fixed size — "-L 100%FREE" is not even valid syntax.',
      },
      {
        id: 'd14m1w4', kind: 'mistake',
        prompt: 'Task: format the new logical volume /dev/vgapp/lvapp as XFS. Both lines ran in order — tap the one that wiped out the whole LVM stack.',
        badCmd: 'mkfs.xfs /dev/vgapp/lvapp\nmkfs.xfs /dev/vdb1',
        answerLine: 'mkfs.xfs /dev/vdb1',
        explain: '/dev/vdb1 is the PV backing the VG — formatting it destroys the LVM metadata and every LV built on it. Always format the LV device: /dev/vgapp/lvapp (or /dev/mapper/vgapp-lvapp).',
      },
    ] },
  { id: 'd14m2', title: 'FS types & removal', slides: [s2a, s2b], examples: [e2], labs: [lab4, lab5, lab6],
    warmups: [
      {
        id: 'd14m2w1', kind: 'mistake',
        prompt: 'Task: tear down the vgapp stack (lvapp mounted at /mnt/app). The lines ran in this order — tap the one that FAILED (a tool refused).',
        badCmd: 'umount /mnt/app\nvgremove vgapp\nlvremove /dev/vgapp/lvapp',
        answerLine: 'vgremove vgapp',
        explain: 'vgremove refuses while the VG still contains LVs — the safe order is umount → lvremove → vgremove → pvremove. The tools enforce the order to stop you deleting storage that is still in use.',
      },
      {
        id: 'd14m2w2', kind: 'missing',
        prompt: 'Complete the command that formats the logical volume /dev/vgbackup/lvbackup as ext4 with the label BACKUPS.',
        broken: 'mkfs.ext4 -L BACKUPS [ ___ ]',
        options: ['/dev/vgbackup/lvbackup', '/dev/vdb1', '/dev/mapper', 'vgbackup/lvbackup', '/dev/vgbackup'],
        explain: 'An LV is addressed as /dev/vgbackup/lvbackup or /dev/mapper/vgbackup-lvbackup. /dev/vdb1 is the physical volume — formatting it would destroy the VG — and "/dev/vgbackup" alone is not a device node.',
      },
      {
        id: 'd14m2w3', kind: 'chain',
        prompt: 'In ONE line: format the LV /dev/vgbackup/lvbackup as ext4 with label BACKUPS, then prove UUID, type and label with blkid.',
        tiles: ['mkfs.ext4', '-L', 'BACKUPS', '/dev/vgbackup/lvbackup', '&&', 'blkid', '/dev/vgbackup/lvbackup'],
        answer: ['mkfs.ext4', '-L', 'BACKUPS', '/dev/vgbackup/lvbackup', '&&', 'blkid', '/dev/vgbackup/lvbackup'],
        distractors: ['mkfs.xfs', 'vfat', '/dev/vdb1', '-t ext4'],
        explain: 'Labels are stamped AT FORMAT TIME with `-L`; blkid afterwards prints UUID=, TYPE="ext4" and LABEL="BACKUPS" — exactly what a grader checks and what fstab can reference.',
      },
      {
        id: 'd14m2w4', kind: 'build',
        prompt: 'Build the command that mounts the logical volume /dev/vgapp/lvapp at /mnt/app (the directory already exists).',
        tiles: ['mount', '/dev/vgapp/lvapp', '/mnt/app'],
        answer: ['mount', '/dev/vgapp/lvapp', '/mnt/app'],
        distractors: ['/dev/vdb1', '/dev/mapper/vgapp', 'lvapp', '-a'],
        explain: 'Mount the LV device — /dev/vgapp/lvapp or /dev/mapper/vgapp-lvapp — onto the target directory. Mounting /dev/vdb1 would expose the PV, not your filesystem.',
      },
    ] },
];

export const day14: Day = {
  day: 14,
  title: 'Local Storage II: LVM Creation & Local File Systems',
  domains: ['Storage'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6],
  quizCount: 8,
};
