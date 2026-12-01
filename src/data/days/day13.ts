// Day 13 — Local Storage I: GPT Partitions, Swap & Persistent Mounts
import type { Day, Module, Slide, WorkedExample, LabExercise, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import type { RhelVM, Partition } from '../../engine/virtualSystem';
import { addFstabEntry } from '../../engine/virtualSystem';
import {
  ok, fail, partially, partitionExists, fstabEntryOk, fstabHas,
  swapActivePersistently, fileMatches,
} from '../../engine/grading';

// ---------------- shared local helpers ----------------
function stagePartition(vm: RhelVM, disk: string, name: string, sizeMiB: number, uuid: string, type: Partition['type'] = 'part'): void {
  let d = vm.disks.find(x => x.name === disk);
  if (!d) { d = { name: disk, sizeMiB: 20480, table: 'gpt', parts: [] }; vm.disks.push(d); }
  const start = d.parts.length ? d.parts[d.parts.length - 1].endMiB + 1 : 1;
  d.parts.push({ disk, name, startMiB: start, endMiB: start + sizeMiB, sizeMiB, uuid, type });
}

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'Survey & GPT Partitioning with parted',
  blocks: [
    { kind: 'title', text: 'See the disks, then partition them' },
    { kind: 'syntax', segments: [
      { text: 'lsblk', role: 'cmd' }, { text: '            # tree of block devices + mountpoints', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'blkid', role: 'cmd' }, { text: '             # UUID, TYPE (fs), LABEL of every formatted device', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'parted', role: 'cmd' }, { text: ' -l', role: 'flag' },
      { text: '        # partition tables & geometry of ALL disks', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'parted', role: 'cmd' }, { text: ' /dev/vdb', role: 'arg' }, { text: ' mklabel ', role: 'flag' }, { text: 'gpt', role: 'arg' },
      { text: '   # create GPT table on the blank disk', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'parted', role: 'cmd' }, { text: ' /dev/vdb', role: 'arg' }, { text: ' mkpart ', role: 'flag' },
      { text: 'primary ', role: 'arg' }, { text: '1MiB ', role: 'arg' }, { text: '2GiB', role: 'arg' },
      { text: '  # name, START, END (absolute offsets!)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'udevadm', role: 'cmd' }, { text: ' settle', role: 'flag' },
      { text: '     # wait for device nodes (/dev/vdb1) to appear', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'mkpart takes START and END offsets, not a size: `1MiB 2GiB` = a ~2 GiB partition (end - start). Starting at 1MiB keeps alignment. `mklabel gpt` on a disk with data DESTROYS it — GPT is what RHEL 10 uses.' },
  ],
};
const s1b: Slide = {
  title: 'Making Filesystems (mkfs.*)',
  blocks: [
    { kind: 'title', text: 'Format the new partition' },
    { kind: 'syntax', segments: [
      { text: 'mkfs.xfs', role: 'cmd' }, { text: ' /dev/vdb1', role: 'arg' },
      { text: '              # RHEL default filesystem', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'mkfs.ext4', role: 'cmd' }, { text: ' /dev/vdb1', role: 'arg' },
      { text: '            # ext family', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'mkfs.vfat', role: 'cmd' }, { text: ' /dev/vdb1', role: 'arg' },
      { text: '            # FAT — vfat, NOT fat', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'mkfs.xfs', role: 'cmd' }, { text: ' -L ', role: 'flag' }, { text: 'datalabel', role: 'arg' }, { text: ' /dev/vdb1', role: 'arg' },
      { text: '   # -L sets the filesystem LABEL', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'persist', text: 'Labels are set AT format time with -L. Verify with `blkid` — it prints UUID="...", TYPE="xfs", LABEL="...". A label/UUID is what you reference in /etc/fstab so mounts survive reboot.' },
    { kind: 'callout', variant: 'trap', text: 'Formatting is instant and unrecoverable — double-check the device with `lsblk` before mkfs. Formatting a mounted or wrong partition is the classic EX200 disaster.' },
  ],
};

const s2a: Slide = {
  title: 'Swap: mkswap & swapon',
  blocks: [
    { kind: 'title', text: 'A dedicated swap partition' },
    { kind: 'syntax', segments: [
      { text: 'mkswap', role: 'cmd' }, { text: ' /dev/vdb1', role: 'arg' },
      { text: '        # stamp a swap signature on the partition', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'swapon', role: 'cmd' }, { text: ' /dev/vdb1', role: 'arg' },
      { text: '         # activate NOW (runtime only)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'swapon', role: 'cmd' }, { text: ' -a', role: 'flag' },
      { text: '              # activate everything in /etc/fstab (fstype swap)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'free', role: 'cmd' }, { text: ' -m', role: 'flag' }, { text: '  |  ', role: 'op' }, { text: 'swapon --show', role: 'cmd' },
      { text: '   # verify swap is active', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'persist', text: 'fstab entry for swap: `/dev/vdb1 none swap defaults 0 0` — the fstype column is literally `swap` and the mountpoint column is usually `none`. Without the fstab line, swapon is runtime-only and lost at reboot.' },
  ],
};
const s2b: Slide = {
  title: 'Persistent Mounts in /etc/fstab',
  blocks: [
    { kind: 'title', text: 'The 6 fields every line needs' },
    { kind: 'table', headers: ['Field', 'Meaning', 'Example'], rows: [
      ['1 source', 'what to mount', 'UUID=abc123  (or LABEL=name, /dev/vdb1)'],
      ['2 target', 'where', '/mnt/data (dir must EXIST — mkdir first)'],
      ['3 fstype', 'filesystem', 'xfs | ext4 | vfat | swap'],
      ['4 options', 'mount options', 'defaults'],
      ['5 dump', '0', '0'],
      ['6 pass', 'fsck order', '0 (1 = root, 2 = other fs)'],
    ] },
    { kind: 'syntax', segments: [
      { text: 'echo', role: 'cmd' }, { text: ' "UUID=abc-123 /mnt/data xfs defaults 0 0"', role: 'arg' },
      { text: ' >> ', role: 'op' }, { text: '/etc/fstab', role: 'arg' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'mkdir', role: 'cmd' }, { text: ' -p', role: 'flag' }, { text: ' /mnt/data', role: 'arg' },
      { text: ' && ', role: 'op' }, { text: 'mount', role: 'cmd' }, { text: ' -a', role: 'flag' },
      { text: '   # apply fstab now & verify no errors', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: one wrong UUID in /etc/fstab = EMERGENCY MODE on the next boot. Always copy the UUID from `blkid` EXACTLY (no spaces, keep UUID= prefix), then run `mount -a` to test BEFORE rebooting.' },
    { kind: 'callout', variant: 'persist', text: 'Prefer UUID= (stable across reboots and device renames) or LABEL=. `systemctl daemon-reload` after fstab edits keeps systemd\'s mount units in sync. Active mounts WITHOUT an fstab entry vanish on reboot — that is the grader\'s persistence test.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Full flow: partition → format → persistent mount',
  steps: [
    { cmd: 'parted /dev/vdb mklabel gpt', output: '(no output — table created)', note: 'Blank the disk\'s table. GPT is required on RHEL 10.' },
    { cmd: 'parted /dev/vdb mkpart primary 1MiB 2GiB', output: 'Information: You may need to update /etc/fstab.', note: 'One ~2 GiB partition. Offsets: start 1MiB, end 2GiB.' },
    { cmd: 'udevadm settle', output: '(udev settled)', note: 'Guarantees /dev/vdb1 exists before formatting.' },
    { cmd: 'mkfs.xfs -L datalabel /dev/vdb1', output: 'meta-data=/dev/vdb1 ... Creating XFS filesystem with label datalabel', note: 'XFS + label in one step.' },
    { cmd: 'blkid /dev/vdb1', output: '/dev/vdb1: UUID="f2a1...c3d4" TYPE="xfs" LABEL="datalabel"', note: 'Copy THIS UUID into fstab — verbatim.' },
    { cmd: 'mkdir -p /mnt/data && echo "UUID=f2a19b0c-1a2b-3c4d-9e0f-a1b2c3d4e5f6 /mnt/data xfs defaults 0 0" >> /etc/fstab && mount -a', output: '(no errors — mounted)', note: 'mkdir creates the target; mount -a proves the line works BEFORE the grader reboots.' },
  ],
  configTab: {
    label: '/etc/fstab', path: '/etc/fstab',
    content: '# /etc/fstab\nUUID=f2a19b0c-1a2b-3c4d-9e0f-a1b2c3d4e5f6 /mnt/data xfs defaults 0 0\n',
  },
};

const e2: WorkedExample = {
  title: 'Swap partition, runtime + persistent',
  steps: [
    { cmd: 'parted /dev/vdb mkpart primary 1MiB 1GiB', output: 'Information: You may need to update /etc/fstab.', note: 'A ~1 GiB partition for swap.' },
    { cmd: 'mkswap /dev/vdb1', output: 'Setting up swapspace version 1, size = 1 GiB', note: 'Writes the swap signature (fstype becomes swap).' },
    { cmd: 'swapon /dev/vdb1', output: '(no output)', note: 'Active now — but runtime only.' },
    { cmd: 'echo "/dev/vdb1 none swap defaults 0 0" >> /etc/fstab', output: '(appended)', note: 'fstype = swap, target = none, options = defaults, dump/pass = 0 0.' },
    { cmd: 'swapon -a && free -m', output: '... Swap: 1024 ...', note: 'swapon -a activates everything fstab declares — proof the entry is correct BEFORE reboot.' },
  ],
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd13l1',
  prompt: 'Create a GPT partition /dev/vdb1 (2 GiB, start at 1MiB), format it XFS with the label "data1", and mount it at /mnt/data. Verify with blkid and lsblk.',
  hint1: 'parted /dev/vdb mklabel gpt, then mkpart primary 1MiB 2GiB, then udevadm settle.',
  hint2: 'mkfs.xfs -L data1 /dev/vdb1 && mkdir -p /mnt/data && mount /dev/vdb1 /mnt/data',
  hint3: 'parted /dev/vdb mklabel gpt && parted /dev/vdb mkpart primary 1MiB 2GiB && udevadm settle && mkfs.xfs -L data1 /dev/vdb1 && mkdir -p /mnt/data && mount /dev/vdb1 /mnt/data',
  solution: 'parted /dev/vdb mklabel gpt && parted /dev/vdb mkpart primary 1MiB 2GiB && udevadm settle && mkfs.xfs -L data1 /dev/vdb1 && mkdir -p /mnt/data && mount /dev/vdb1 /mnt/data',
  check: vm => {
    const p = partitionExists(vm, '/dev/vdb1');
    if (!p) return fail(['/dev/vdb1 does not exist — did you run parted mklabel gpt and mkpart (then udevadm settle)?']);
    const msgs: string[] = [];
    const fsOk = p.fs === 'xfs';
    if (!fsOk) msgs.push('Partition exists but has no XFS filesystem — run mkfs.xfs /dev/vdb1.');
    if (p.label !== 'data1') msgs.push(`Label is "${p.label ?? ''}" — required "data1" (mkfs.xfs -L data1).`);
    if (p.mountedAt !== '/mnt/data') msgs.push('Not mounted at /mnt/data — mkdir the directory and mount /dev/vdb1 /mnt/data.');
    if (fsOk && p.label === 'data1' && p.mountedAt === '/mnt/data') return ok(['Partitioned, formatted with label, and mounted.']);
    return { functionOk: !!p.fs, persistOk: fsOk && p.label === 'data1', messages: msgs };
  },
};
const lab2: LabExercise = {
  id: 'd13l2',
  prompt: 'Format a SECOND partition /dev/vdb2 (1 GiB, 2GiB–3GiB) as ext4 with the label "spare2" (create it if needed), then prove the label with blkid.',
  hint1: 'Same parted flow, different offsets: mkpart primary 2GiB 3GiB.',
  hint2: 'mkfs.ext4 -L spare2 /dev/vdb2 — then blkid shows LABEL="spare2".',
  hint3: 'parted /dev/vdb mkpart primary 2GiB 3GiB && udevadm settle && mkfs.ext4 -L spare2 /dev/vdb2 && blkid',
  solution: 'parted /dev/vdb mkpart primary 2GiB 3GiB && udevadm settle && mkfs.ext4 -L spare2 /dev/vdb2 && blkid',
  setup: vm => stagePartition(vm, 'vdb', 'vdb1', 2047, 'd13-l2-p1'),
  check: vm => {
    const p = partitionExists(vm, '/dev/vdb2');
    if (!p) return fail(['/dev/vdb2 does not exist — parted /dev/vdb mkpart primary 2GiB 3GiB, then udevadm settle.']);
    if (p.fs !== 'ext4') return fail(['/dev/vdb2 has no ext4 filesystem — mkfs.ext4 /dev/vdb2.']);
    if (p.label !== 'spare2') return fail([`Label is "${p.label ?? ''}" — recreate with mkfs.ext4 -L spare2 /dev/vdb2.`]);
    return ok(['/dev/vdb2 is ext4 with label spare2 (blkid-verifiable).']);
  },
};
const lab3: LabExercise = {
  id: 'd13l3',
  prompt: 'Prepare a FAT partition for a data-exchange disk: create /dev/vdb3 (3GiB–4GiB), format it vfat with label SHARE, and verify the type with blkid.',
  hint1: 'The FAT filesystem command is mkfs.vfat (not mkfs.fat).',
  hint2: 'parted /dev/vdb mkpart primary 3GiB 4GiB && udevadm settle && mkfs.vfat -L SHARE /dev/vdb3',
  hint3: 'parted /dev/vdb mkpart primary 3GiB 4GiB && udevadm settle && mkfs.vfat -L SHARE /dev/vdb3 && blkid',
  solution: 'parted /dev/vdb mkpart primary 3GiB 4GiB && udevadm settle && mkfs.vfat -L SHARE /dev/vdb3 && blkid',
  setup: vm => { stagePartition(vm, 'vdb', 'vdb1', 2047, 'd13-l3-p1'); stagePartition(vm, 'vdb', 'vdb2', 1023, 'd13-l3-p2'); },
  check: vm => {
    const p = partitionExists(vm, '/dev/vdb3');
    if (!p) return fail(['/dev/vdb3 missing — parted /dev/vdb mkpart primary 3GiB 4GiB.']);
    if (p.fs !== 'vfat') return fail(['/dev/vdb3 is not vfat — mkfs.vfat /dev/vdb3.']);
    if (p.label !== 'SHARE') return fail(['Label must be SHARE — mkfs.vfat -L SHARE /dev/vdb3.']);
    return ok(['/dev/vdb3 is vfat, label SHARE.']);
  },
};
const lab4: LabExercise = {
  id: 'd13l4',
  prompt: 'Add 1 GiB of swap: create /dev/vdb4 (4GiB–5GiB), make it a swap partition, activate it NOW, and add the /etc/fstab entry so it re-activates on every boot.',
  hint1: 'mkswap writes the signature; swapon activates; fstab (fstype swap) makes it permanent.',
  hint2: 'echo "/dev/vdb4 none swap defaults 0 0" >> /etc/fstab',
  hint3: 'parted /dev/vdb mkpart primary 4GiB 5GiB && udevadm settle && mkswap /dev/vdb4 && swapon /dev/vdb4 && echo "/dev/vdb4 none swap defaults 0 0" >> /etc/fstab',
  solution: 'parted /dev/vdb mkpart primary 4GiB 5GiB && udevadm settle && mkswap /dev/vdb4 && swapon /dev/vdb4 && echo "/dev/vdb4 none swap defaults 0 0" >> /etc/fstab',
  setup: vm => {
    stagePartition(vm, 'vdb', 'vdb1', 4095, 'd13-l4-p1');
  },
  check: vm => {
    const p = partitionExists(vm, '/dev/vdb4');
    if (!p) return fail(['/dev/vdb4 missing — create the partition first.']);
    const msgs: string[] = [];
    if (p.fs !== 'swap') msgs.push('No swap signature — mkswap /dev/vdb4.');
    if (!p.swapOn) msgs.push('Swap not active now — swapon /dev/vdb4.');
    const fstabOk = fstabEntryOk(vm, 'none', { fstype: 'swap' }) || fstabEntryOk(vm, 'swap', { fstype: 'swap' });
    if (!fstabOk) msgs.push('No swap line in /etc/fstab — echo "/dev/vdb4 none swap defaults 0 0" >> /etc/fstab');
    if (p.fs === 'swap' && p.swapOn && fstabOk) return ok(['Swap active now and will re-activate at boot via /etc/fstab.']);
    return { functionOk: p.fs === 'swap' && !!p.swapOn, persistOk: p.fs === 'swap' && fstabOk, messages: msgs };
  },
};
const lab5: LabExercise = {
  id: 'd13l5',
  prompt: 'A 2 GiB XFS partition /dev/vdb1 already exists (UUID known from blkid). Mount it at /mnt/appdata PERSISTENTLY: add the correct UUID= line to /etc/fstab, create the mountpoint, then mount -a and prove it survives reboot.',
  hint1: 'blkid /dev/vdb1 gives the UUID — copy it exactly into fstab.',
  hint2: 'echo "UUID=<from-blkid> /mnt/appdata xfs defaults 0 0" >> /etc/fstab, then mkdir -p /mnt/appdata && mount -a.',
  hint3: 'blkid /dev/vdb1  →  echo "UUID=$(blkid -s UUID -o value /dev/vdb1) /mnt/appdata xfs defaults 0 0" >> /etc/fstab  →  mkdir -p /mnt/appdata && mount -a',
  solution: 'echo "UUID=$(blkid -s UUID -o value /dev/vdb1) /mnt/appdata xfs defaults 0 0" >> /etc/fstab && mkdir -p /mnt/appdata && mount -a',
  setup: vm => stagePartition(vm, 'vdb', 'vdb1', 2047, 'd13-l5-uuid-xfs-1', 'part'),
  check: vm => {
    const p = partitionExists(vm, '/dev/vdb1');
    if (!p) return fail(['/dev/vdb1 not found — it was provided; do not repartition.']);
    const entry = fstabEntryOk(vm, '/mnt/appdata', { fstype: 'xfs', srcRe: /^UUID=/ });
    if (!entry) return fail(['No UUID= xfs fstab entry for /mnt/appdata. Use blkid to copy the exact UUID.']);
    if (!vm.activeMounts['/mnt/appdata']) return fail(['Fstab entry looks right but nothing is mounted — mkdir -p /mnt/appdata && mount -a.']);
    return ok(['UUID= fstab entry correct and /mnt/appdata mounted — reboot-safe.']);
  },
};
const lab6: LabExercise = {
  id: 'd13l6',
  prompt: 'EMERGENCY-STYLE REPAIR: /etc/fstab references UUID=9999-dead-beef-0001 for /mnt/legacy but blkid shows the real XFS partition UUID is the one printed by blkid /dev/vdb1. Fix the line to the REAL UUID and bring the mount up with mount -a.',
  hint1: 'Open the editor (vim /etc/fstab), replace the wrong UUID with the one from blkid /dev/vdb1.',
  hint2: 'Keep the same fields: UUID=<real> /mnt/legacy xfs defaults 0 0',
  hint3: 'blkid /dev/vdb1  →  vim /etc/fstab (fix UUID)  →  mkdir -p /mnt/legacy && mount -a',
  solution: 'vim /etc/fstab   # fix UUID to the real one from blkid, then: mount -a',
  setup: vm => {
    stagePartition(vm, 'vdb', 'vdb1', 2047, 'd13-l6-real-uuid-7777', 'part');
    (vm.disks.flatMap(d => d.parts).find(p => p.name === 'vdb1') ?? { fs: undefined }).fs = 'xfs';
    addFstabEntry(vm, 'UUID=9999-dead-beef-0001 /mnt/legacy xfs defaults 0 0');
    vm.emergencyMode = true; // simulated: last boot hit the broken entry
  },
  check: vm => {
    const entry = fstabEntryOk(vm, '/mnt/legacy', { fstype: 'xfs', srcRe: /^UUID=d13-l6-real-uuid-7777$|^UUID=.*d13-l6-real-uuid-7777.*/ });
    const stillBroken = fileMatches(vm, '/etc/fstab', /9999-dead-beef-0001/);
    if (entry && vm.activeMounts['/mnt/legacy']) return ok(['fstab now points at the real UUID and /mnt/legacy mounts cleanly.']);
    if (entry && stillBroken) return partially(['Real UUID present but the broken line is still in /etc/fstab too — delete the wrong entry.']);
    if (stillBroken) return fail(['/etc/fstab still contains the wrong UUID 9999-dead-beef-0001 — that means EMERGENCY MODE at next boot. Replace it with the blkid UUID.']);
    return fail(['No entry for /mnt/legacy found — keep the line but with the REAL UUID from blkid.']);
  },
};

// ---------------- Quiz builders ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const size = rng.sizeMiB();
  const target = rng.mountPath();
  return {
    id: 'd13q-part',
    title: `Partition, format & persistently mount ${size}MiB`,
    prompt: `On the blank disk /dev/vdb: create a GPT partition /dev/vdb1 of about ${size}MiB starting at 1MiB, format it XFS, mount it at ${target}, and add a UUID= entry to /etc/fstab so the mount survives reboot.`,
    points: 10, domain: 'Storage',
    hints: ['parted /dev/vdb mklabel gpt; mkpart primary 1MiB <1+size>MiB; udevadm settle.', `mkfs.xfs /dev/vdb1, mkdir -p ${target}, then fstab: UUID=<from blkid> ${target} xfs defaults 0 0 and mount -a.`],
    solution: `parted /dev/vdb mklabel gpt && parted /dev/vdb mkpart primary 1MiB ${1 + size}MiB && udevadm settle && mkfs.xfs /dev/vdb1 && mkdir -p ${target} && echo "UUID=$(blkid -s UUID -o value /dev/vdb1) ${target} xfs defaults 0 0" >> /etc/fstab && mount -a`,
    check: (pre, post) => {
      const p = partitionExists(pre, '/dev/vdb1');
      const pp = partitionExists(post, '/dev/vdb1');
      const fn = !!p && p.sizeMiB >= size - 2 && p.fs === 'xfs' && p.mountedAt === target;
      const persist = !!pp && fstabEntryOk(post, target, { fstype: 'xfs', srcRe: /^UUID=/ });
      if (fn && persist) return ok([`Partition created, XFS formatted, and ${target} persists via UUID fstab entry.`]);
      if (!fn) return fail([`Check the partition (lsblk) — expected ~${size}MiB XFS on /dev/vdb1 mounted at ${target}.`]);
      return partially(['Works now but will NOT survive reboot — add UUID=<blkid value> to /etc/fstab and run mount -a.']);
    },
  };
};

const b2: TaskBuilder = (rng: RNG) => {
  const which = rng.pick(['vdb1', 'vdb2']);
  return {
    id: 'd13q-swap',
    title: `Add persistent swap on /dev/${which}`,
    prompt: `Turn /dev/${which} (create a GPT partition if it does not exist: 1MiB–1GiB) into swap: signature, active NOW, and a /etc/fstab entry so it re-activates at every boot.`,
    points: 10, domain: 'Storage',
    hints: ['mkswap sets the signature, swapon activates, fstab (fstype swap) persists.', `echo "/dev/${which} none swap defaults 0 0" >> /etc/fstab`],
    solution: which === 'vdb1'
      ? `parted /dev/vdb mklabel gpt && parted /dev/vdb mkpart primary 1MiB 1GiB && udevadm settle && mkswap /dev/vdb1 && swapon /dev/vdb1 && echo "/dev/vdb1 none swap defaults 0 0" >> /etc/fstab`
      : `parted /dev/vdb mkpart primary 1GiB 2GiB && udevadm settle && mkswap /dev/vdb2 && swapon /dev/vdb2 && echo "/dev/vdb2 none swap defaults 0 0" >> /etc/fstab`,
    setup: vm => {
      if (which === 'vdb2' && !vm.disks[1].parts.some(p => p.name === 'vdb1')) {
        vm.disks[1].parts.push({ disk: 'vdb', name: 'vdb1', startMiB: 1, endMiB: 1024, sizeMiB: 1023, uuid: `pre-${rng.int(100000, 999999)}`, type: 'part' });
      }
    },
    check: (pre, post) => {
      const fn = swapActivePersistently(pre, `/dev/${which}`);
      const persist = swapActivePersistently(post, `/dev/${which}`);
      if (fn && persist) return ok([`Swap on /dev/${which} is active and fstab-backed.`]);
      if (persist) return partially([`Swap fstab entry exists but is not active right now — run swapon /dev/${which} or swapon -a.`]);
      return fail([`No persistent swap on /dev/${which}. Steps: mkswap /dev/${which} && swapon /dev/${which} && echo "/dev/${which} none swap defaults 0 0" >> /etc/fstab`]);
    },
  };
};

const b3: TaskBuilder = (rng: RNG) => {
  const target = rng.mountPath();
  const label = rng.pick(['appdata', 'webfiles', 'bulkdata']);
  return {
    id: 'd13q-ext4label',
    title: `ext4 with label "${label}" mounted by LABEL`,
    prompt: `Create partition /dev/vdb2 (2GiB–3GiB), format it ext4 with the filesystem label "${label}", and mount it at ${target} persistently using a LABEL= entry in /etc/fstab.`,
    points: 10, domain: 'Storage',
    hints: ['mkfs.ext4 -L sets the label; blkid verifies it.', `fstab line: LABEL=${label} ${target} ext4 defaults 0 0 (mkdir the target first, then mount -a).`],
    setup: vm => {
      if (!vm.disks[1].parts.some(p => p.name === 'vdb1')) {
        vm.disks[1].parts.push({ disk: 'vdb', name: 'vdb1', startMiB: 1, endMiB: 2048, sizeMiB: 2047, uuid: `pre-${rng.int(100000, 999999)}`, type: 'part' });
      }
      if (!vm.disks[1].parts.some(p => p.name === 'vdb2')) {
        vm.disks[1].parts.push({ disk: 'vdb', name: 'vdb2', startMiB: 2048, endMiB: 3072, sizeMiB: 1024, uuid: `pre-${rng.int(100000, 999999)}`, type: 'part' });
      }
    },
    solution: `parted /dev/vdb mkpart primary 2GiB 3GiB && udevadm settle && mkfs.ext4 -L ${label} /dev/vdb2 && mkdir -p ${target} && echo "LABEL=${label} ${target} ext4 defaults 0 0" >> /etc/fstab && mount -a`,
    check: (pre, post) => {
      const p = partitionExists(pre, '/dev/vdb2');
      const pp = partitionExists(post, '/dev/vdb2');
      const fn = !!p && p.fs === 'ext4' && p.label === label && p.mountedAt === target;
      const persist = !!pp && fstabEntryOk(post, target, { fstype: 'ext4', srcRe: new RegExp(`^LABEL=${label}$`) });
      if (fn && persist) return ok([`ext4 label "${label}" created and mounted via LABEL= fstab entry.`]);
      if (!fn) return fail([`/dev/vdb2 must be ext4 with label "${label}" (mkfs.ext4 -L ${label}) and mounted at ${target}.`]);
      return partially(['Runtime mount OK but the LABEL= fstab entry is wrong or missing — verify with blkid and mount -a.']);
    },
  };
};

const b4: TaskBuilder = (rng: RNG) => {
  const target = rng.mountPath();
  const label = rng.pick(['exchange', 'media', 'transfer']);
  return {
    id: 'd13q-vfat',
    title: `vfat filesystem labeled "${label}"`,
    prompt: `Create /dev/vdb3 (3GiB–4GiB), format it as vfat with the label "${label}", mount it at ${target}, and persist the mount in /etc/fstab (UUID or LABEL).`,
    points: 10, domain: 'Storage',
    setup: vm => {
      let i = 0;
      for (const nm of ['vdb1', 'vdb2']) {
        i++;
        if (!vm.disks[1].parts.some(p => p.name === nm)) {
          vm.disks[1].parts.push({ disk: 'vdb', name: nm, startMiB: (i - 1) * 1024 + 1, endMiB: i * 1024 + 1, sizeMiB: 1024, uuid: `pre-${rng.int(100000, 999999)}`, type: 'part' });
        }
      }
    },
    hints: ['vfat is the correct type name — not "fat".', `mkfs.vfat -L ${label} /dev/vdb3, then fstab LABEL=${label} ${target} vfat defaults 0 0`],
    solution: `parted /dev/vdb mkpart primary 3GiB 4GiB && udevadm settle && mkfs.vfat -L ${label} /dev/vdb3 && mkdir -p ${target} && echo "UUID=$(blkid -s UUID -o value /dev/vdb3) ${target} vfat defaults 0 0" >> /etc/fstab && mount -a`,
    check: (pre, post) => {
      const p = partitionExists(pre, '/dev/vdb3');
      const pp = partitionExists(post, '/dev/vdb3');
      const fn = !!p && p.fs === 'vfat' && p.label === label && p.mountedAt === target;
      const persist = !!pp && fstabEntryOk(post, target, { fstype: 'vfat' });
      if (fn && persist) return ok([`vfat "${label}" mounted at ${target} and persistent.`]);
      if (!fn) return fail([`/dev/vdb3 must be vfat (mkfs.vfat -L ${label}) mounted at ${target}.`]);
      return partially(['Formatted and mounted, but the vfat fstab entry is missing/wrong — check the fstype column is vfat.']);
    },
  };
};

const b5: TaskBuilder = (rng: RNG) => {
  const uuid = `d13q-${rng.int(1000, 9999)}-${rng.seedNumber()}`;
  const target = rng.mountPath();
  return {
    id: 'd13q-fixuuid',
    title: 'Fix a broken UUID in /etc/fstab',
    prompt: `The machine boots to EMERGENCY MODE: /etc/fstab points ${target} at a stale UUID. /dev/vdb1 is the real XFS partition — look up its UUID with blkid, correct the fstab line, and mount -a successfully.`,
    points: 10, domain: 'Storage',
    hints: ['blkid /dev/vdb1 prints the real UUID — copy it character for character.', 'Keep the rest of the line: UUID=<real> ' + target + ' xfs defaults 0 0'],
    solution: `sed -i "s|1111-aaaa-bbbb-cccc|$(blkid -s UUID -o value /dev/vdb1)|" /etc/fstab && mkdir -p ${target} && mount -a`,
    setup: vm => {
      stagePartition(vm, 'vdb', 'vdb1', 2047, uuid, 'part');
      const p = vm.disks.flatMap(d => d.parts).find(x => x.name === 'vdb1');
      if (p) p.fs = 'xfs';
      addFstabEntry(vm, `UUID=1111-aaaa-bbbb-cccc ${target} xfs defaults 0 0`);
      vm.emergencyMode = true;
    },
    check: (pre, post) => {
      const entry = fstabEntryOk(post, target, { fstype: 'xfs', srcRe: new RegExp(`^UUID=${uuid}$`) });
      const stale = fileMatches(post, '/etc/fstab', /1111-aaaa-bbbb-cccc/);
      const mounted = !!post.activeMounts[target] || partitionExists(post, '/dev/vdb1')?.mountedAt === target;
      if (entry && !stale && mounted) return ok(['Stale UUID replaced with the real one and the mount comes up.']);
      if (entry && !stale) return partially(['fstab is fixed but the mount is not active — run mkdir -p ' + target + ' && mount -a.']);
      if (stale) return fail(['The stale UUID 1111-aaaa-bbbb-cccc is still in /etc/fstab — replace it with the blkid UUID of /dev/vdb1.']);
      return fail(['No valid entry for ' + target + ' — the line must start with UUID=<real uuid from blkid>.']);
    },
  };
};

const b6: TaskBuilder = (rng: RNG) => {
  void rng;
  const size = 1024;
  return {
    id: 'd13q-exact',
    title: 'Exactly 1 GiB aligned partition',
    prompt: 'Create a GPT partition /dev/vdb1 that starts at 1MiB and is EXACTLY 1024MiB (1 GiB) in size using parted with MiB units. Do not format it — just create it and confirm the geometry with parted /dev/vdb print.',
    points: 10, domain: 'Storage',
    hints: ['mklabel gpt first if the disk has no table; then mkpart takes START END offsets: end = start + size = 1025MiB.', 'parted /dev/vdb mkpart primary 1MiB 1025MiB — then udevadm settle.'],
    solution: 'parted /dev/vdb mklabel gpt && parted /dev/vdb mkpart primary 1MiB 1025MiB && udevadm settle && parted /dev/vdb print',
    check: (pre, post) => {
      const p = partitionExists(pre, '/dev/vdb1');
      const pp = partitionExists(post, '/dev/vdb1');
      const fn = !!p && Math.abs(p.sizeMiB - size) <= 2 && p.startMiB <= 2;
      const persist = !!pp && Math.abs(pp.sizeMiB - size) <= 2;
      if (fn && persist) return ok(['Partition geometry is 1MiB-aligned and exactly ~1 GiB.']);
      return fail([`Expected a 1024MiB partition starting at 1MiB (parted /dev/vdb mkpart primary 1MiB 1025MiB). Got ${p ? p.sizeMiB + 'MiB @ ' + p.startMiB + 'MiB' : 'nothing'}.`]);
    },
  };
};

const modules: Module[] = [
  { id: 'd13m1', title: 'GPT partitions & filesystems', slides: [s1a, s1b], examples: [e1], labs: [lab1, lab2, lab3],
    warmups: [
      {
        id: 'd13m1w1', kind: 'build',
        prompt: 'Build the parted command that creates a primary partition on /dev/vdb starting at 1MiB and ending at 2GiB.',
        tiles: ['parted', '/dev/vdb', 'mkpart', 'primary', '1MiB', '2GiB'],
        answer: ['parted', '/dev/vdb', 'mkpart', 'primary', '1MiB', '2GiB'],
        distractors: ['mkfs.xfs', '+2GiB', 'size=2GiB', '/dev/vdb1'],
        explain: '`mkpart` takes START and END offsets, not a size: 1MiB to 2GiB makes a ~2GiB partition. Starting at 1MiB keeps alignment; the node /dev/vdb1 appears after `udevadm settle`.',
      },
      {
        id: 'd13m1w2', kind: 'missing',
        prompt: 'The partition /dev/vdb1 must carry the filesystem label "data1". Complete the format command.',
        broken: 'mkfs.xfs [ ___ ] data1 /dev/vdb1',
        options: ['-L', '-l', '--label', '-t', '-f'],
        explain: '`-L` stamps the LABEL at format time; verify with `blkid` (shows LABEL="data1"). Labels matter because /etc/fstab can reference the filesystem as LABEL=data1 or by UUID.',
      },
      {
        id: 'd13m1w3', kind: 'mistake',
        prompt: 'You need a GPT table on the BLANK disk /dev/vdb before partitioning. Both lines ran in order — tap the one that destroyed the system.',
        badCmd: 'parted /dev/vdb mklabel gpt\nparted /dev/vda mklabel gpt',
        answerLine: 'parted /dev/vda mklabel gpt',
        explain: '`mklabel gpt` wipes the partition table and everything on the disk. /dev/vda holds the running OS — mklabel there destroys the system. Always double-check the device with `lsblk` first.',
      },
      {
        id: 'd13m1w4', kind: 'chain',
        prompt: 'In ONE line: create a partition on /dev/vdb from 1MiB to 2GiB, then format it XFS.',
        tiles: ['parted', '/dev/vdb', 'mkpart', 'primary', '1MiB', '2GiB', '&&', 'mkfs.xfs', '/dev/vdb1'],
        answer: ['parted', '/dev/vdb', 'mkpart', 'primary', '1MiB', '2GiB', '&&', 'mkfs.xfs', '/dev/vdb1'],
        distractors: ['mkswap', '/dev/vdb', 'vfat', ';'],
        explain: 'Create the partition first, then format the resulting node /dev/vdb1 — formatting /dev/vdb (the whole disk) would be wrong. In a real run insert `udevadm settle` between the two so /dev/vdb1 exists.',
      },
    ] },
  { id: 'd13m2', title: 'Swap & persistent mounts', slides: [s2a, s2b], examples: [e2], labs: [lab4, lab5, lab6],
    warmups: [
      {
        id: 'd13m2w1', kind: 'missing',
        prompt: 'Complete the /etc/fstab line that makes the swap partition /dev/vdb1 activate on every boot.',
        broken: 'echo "/dev/vdb1 [ ___ ] swap defaults 0 0" >> /etc/fstab',
        options: ['none', '/swap', 'swapfile', '/dev/swap', 'auto'],
        explain: 'For swap the mountpoint column is conventionally `none` — there is no directory to mount onto — and the fstype column is literally `swap`. Then `swapon -a` activates everything fstab declares.',
      },
      {
        id: 'd13m2w2', kind: 'mistake',
        prompt: 'Both fstab lines below were tried for the same XFS partition whose real UUID is f2a19b0c-1a2b-3c4d-9e0f-a1b2c3d4e5f6. One boots clean; the other means EMERGENCY MODE. Tap it.',
        badCmd: 'UUID=f2a19b0c-1a2b-3c4d-9e0f-a1b2c3d4e5f6 /mnt/data xfs defaults 0 0\nUUID=f2a19b0c-1a2b-3c4d-9e0f-a1b2c3d4e5f66 /mnt/data xfs defaults 0 0',
        answerLine: 'UUID=f2a19b0c-1a2b-3c4d-9e0f-a1b2c3d4e5f66 /mnt/data xfs defaults 0 0',
        explain: 'One extra character means the UUID matches no device: systemd cannot resolve the source at boot and drops to emergency mode. Copy UUIDs verbatim from `blkid` and always test with `mount -a` before rebooting.',
      },
      {
        id: 'd13m2w3', kind: 'chain',
        prompt: 'In ONE line: append the fstab entry for the XFS partition (UUID f2a19b0c-1a2b-3c4d-9e0f-a1b2c3d4e5f6 mounted at /mnt/data), then apply and test the entry immediately.',
        tiles: ['echo', '"UUID=f2a19b0c-1a2b-3c4d-9e0f-a1b2c3d4e5f6 /mnt/data xfs defaults 0 0"', '>>', '/etc/fstab', '&&', 'mount', '-a'],
        answer: ['echo', '"UUID=f2a19b0c-1a2b-3c4d-9e0f-a1b2c3d4e5f6 /mnt/data xfs defaults 0 0"', '>>', '/etc/fstab', '&&', 'mount', '-a'],
        distractors: ['>', '/mnt/data', 'systemctl daemon-reload', '|'],
        explain: '`>>` appends so existing fstab lines survive; `mount -a` mounts everything fstab declares — silence proves the entry is correct BEFORE the grader reboots. (Run `mkdir -p /mnt/data` first in a real session.)',
      },
    ] },
];

export const day13: Day = {
  day: 13,
  title: 'Local Storage I: GPT Partitions, Swap & Persistent Mounts',
  domains: ['Storage'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6],
  quizCount: 8,
};
