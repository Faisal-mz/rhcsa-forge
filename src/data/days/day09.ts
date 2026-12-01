// Day 9 — Interrupting Boot & Root Password Recovery
import type { Day, Module, Slide, WorkedExample, LabExercise, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  ok, fail, fstabEntryOk, fileHasContent,
} from '../../engine/grading';
import { cloneVM, simulateReboot, getFile } from '../../engine/virtualSystem';

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'rd.break: The Root Password Recovery Flow',
  blocks: [
    { kind: 'title', text: 'Five moves from "locked out" to "root again"' },
    { kind: 'syntax', segments: [
      { text: 'reboot', role: 'cmd' }, { text: ' → at GRUB menu press ', role: 'plain' }, { text: 'e', role: 'op' },
      { text: '   # interrupt boot, edit the entry', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'append to linux line:', role: 'plain' }, { text: ' rd.break', role: 'arg' },
      { text: '   then Ctrl-x   # stop in initramfs BEFORE real root mounts', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'mount', role: 'cmd' }, { text: ' -o remount,rw /sysroot', role: 'arg' },
      { text: '   # real root is /sysroot, mounted READ-ONLY', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'chroot', role: 'cmd' }, { text: ' /sysroot', role: 'arg' },
      { text: '              # your / is now the real root fs', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'passwd root', role: 'cmd' },
      { text: '                      # set the new password', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'touch', role: 'cmd' }, { text: ' /.autorelabel', role: 'arg' },
      { text: '                 # MANDATORY — forces SELinux relabel on boot', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'exit', role: 'cmd' }, { text: ' twice', role: 'plain' },
      { text: '                              # exit chroot, then exit → reboot continues', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'THE killer trap: forgetting `touch /.autorelabel`. /etc/shadow was just relabeled by your edit — without the relabel flag SELinux denies reading it and NO password works on the perfectly "fixed" system. Always: passwd root + touch /.autorelabel, as a pair.' },
  ],
};
const s1b: Slide = {
  title: 'Why /sysroot & Why the Relabel',
  blocks: [
    { kind: 'title', text: 'The environment inside rd.break' },
    { kind: 'table', headers: ['Prompt', 'Where you are', 'Root fs is'], rows: [
      ['switch_root:/#', 'initramfs (rd.break shell)', 'mounted read-only at /sysroot'],
      ['sh-5.x#', 'after chroot /sysroot', 'the real / — passwd works here'],
    ] },
    { kind: 'text', text: 'The initramfs has no /etc/shadow of its own — that is why you chroot first. `mount -o remount,rw /sysroot` flips the real root from ro to rw so passwd can write. The relabel flag is just an empty file: /.autorelabel — systemd detects it on boot and relabels the whole filesystem before multi-user starts.' },
    { kind: 'syntax', segments: [
      { text: 'ls -Z /etc/shadow', role: 'cmd' },
      { text: '   # after a sloppy recovery: system_u:object_r:UNLABELED — broken!', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'persist', text: '/.autorelabel is consumed (deleted) automatically during the next boot after the full relabel finishes. It is a one-shot persistence flag: create it inside the chroot so it lands on the REAL root, not in the initramfs.' },
  ],
};

const s2a: Slide = {
  title: 'When /etc/fstab Breaks the Boot',
  blocks: [
    { kind: 'title', text: 'Bad UUID / bad device → emergency.target' },
    { kind: 'syntax', segments: [
      { text: 'UUID=deadbeef-0000', role: 'arg' }, { text: '  /data  xfs  defaults  0 0', role: 'plain' },
      { text: '   # device does not exist → boot stops in emergency mode', role: 'comment' },
    ] },
    { kind: 'text', text: 'Symptoms: boot drops to "Give root password for maintenance (or press Control-D to continue)". systemctl status shows the failed mount; systemd.unit=emergency.target was activated because a local-fs.target dependency could not be satisfied.' },
    { kind: 'table', headers: ['Cause', 'Evidence'], rows: [
      ['nonexistent UUID (typo, disk replaced)', 'blkid / lsblk -f shows no such UUID'],
      ['wrong device path (/dev/vdz1)', 'device never existed'],
      ['corrupted line (missing field)', 'mount: bad entry / wrong fs type'],
    ] },
    { kind: 'callout', variant: 'trap', text: 'In emergency mode / is read-only. Before editing /etc/fstab you MUST run `mount -o remount,rw /` — otherwise vim saves fail and nothing you "fix" sticks.' },
  ],
};
const s2b: Slide = {
  title: 'Fixing fstab & Escaping Emergency Mode',
  blocks: [
    { kind: 'title', text: 'Correct the entry, remove it, or comment it out' },
    { kind: 'syntax', segments: [
      { text: 'mount', role: 'cmd' }, { text: ' -o remount,rw /', role: 'arg' },
      { text: '      # step 1: make root writable', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'vim', role: 'cmd' }, { text: ' /etc/fstab', role: 'arg' },
      { text: '                # step 2: fix UUID / device, or prefix the line with #', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'mount', role: 'cmd' }, { text: ' -a', role: 'flag' },
      { text: '                    # step 3: verify EVERYTHING mounts without error', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' reboot', role: 'arg' },
      { text: '            # step 4: clean reboot proves the fix', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'persist', text: '`mount -a` before rebooting is the exam safety net: it reports any remaining bad entry while you can still edit. fstab is a config file — fixes written to it persist; "just unmounting the bad fs" does not, and the next boot hits emergency mode again.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Full root password recovery session (annotated)',
  steps: [
    { cmd: '(GRUB menu) press e', output: 'editor view: linux ... root=/dev/mapper/rhel-root ro crashkernel=... $kernel_args', note: 'Interrupt boot at the menu. Append ` rd.break` to the line starting with linux (/linux16). Ctrl-x to boot the edited entry.' },
    { cmd: 'mount -o remount,rw /sysroot', output: '(remounted rw)', note: 'At switch_root:/# prompt. The real root filesystem is read-only at /sysroot — passwd cannot write to a ro fs.' },
    { cmd: 'chroot /sysroot', output: 'sh-5.1#', note: 'Now / IS the real root. Any file you create here (like /.autorelabel) lands on the real filesystem.' },
    { cmd: 'passwd root', output: 'Changing password for user root.\nNew password: ********\npasswd: all authentication tokens updated successfully.', note: 'Writes /etc/shadow — this is the file whose SELinux label just changed.' },
    { cmd: 'touch /.autorelabel', output: '(no output)', note: 'MANDATORY. Schedules a full SELinux relabel on next boot so the modified shadow is labeled correctly.' },
    { cmd: 'exit', output: 'exit\nswitch_root:/#', note: 'Leave the chroot back into initramfs.' },
    { cmd: 'exit', output: 'logout\n(reboot continues normally)', note: 'Second exit resumes boot. Relabel runs (slower boot once), then log in with the new root password.' },
  ],
};
const e2: WorkedExample = {
  title: 'Recover from a broken /etc/fstab',
  steps: [
    { cmd: '(emergency shell) root password', output: 'Give root password for maintenance: ********', note: 'You are in emergency.target because a local filesystem failed to mount at boot.' },
    { cmd: 'mount -o remount,rw /', output: '(remounted rw)', note: 'Emergency mode mounts / read-only — without this, no editor can save /etc/fstab.' },
    { cmd: 'grep -v "^#" /etc/fstab', output: 'UUID=abc123... / xfs defaults 0 0\nUUID=deadbeef-... /data xfs defaults 0 0', note: 'Find the offender. Check candidate UUIDs with `lsblk -f` or `blkid`.' },
    { cmd: 'vim /etc/fstab', output: '(edit: correct UUID, or comment out the bad line with #)', note: 'If the storage is gone, removing/commenting the entry is the correct fix.' },
    { cmd: 'mount -a', output: '(no output = every entry now mounts cleanly)', note: 'MANDATORY verification. Any error message here means fstab is still broken and the next boot fails again.' },
    { cmd: 'systemctl reboot', output: '(system reboots normally into multi-user.target)', note: 'A clean boot is the proof. If it drops to emergency again, re-read fstab — you missed an entry.' },
  ],
  configTab: { label: '/etc/fstab (fixed)', path: '/etc/fstab', content: '# /etc/fstab\nUUID=abc123-real-uuid /     xfs defaults 0 0\n# UUID=deadbeef-0000-... /data xfs defaults 0 0   <- device removed\n' },
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd9l1',
  prompt: 'ROOT PASSWORD RECOVERY: You have already interrupted the boot with rd.break (this terminal IS the switch_root:/# shell). Recover access: remount /sysroot read-write, reset the root password, schedule the SELinux relabel, and clean up (exit).',
  hint1: 'The real root is mounted READ-ONLY at /sysroot — flip it to rw first.',
  hint2: 'chroot /sysroot, then `passwd root` AND `touch /.autorelabel` (skip the relabel and SELinux will reject the new password).',
  hint3: 'mount -o remount,rw /sysroot && chroot /sysroot && passwd root && touch /.autorelabel && exit && exit',
  solution: 'mount -o remount,rw /sysroot\nchroot /sysroot\npasswd root\ntouch /.autorelabel\nexit\nexit',
  setup: vm => { vm.rootPasswordSet = false; },
  check: vm => {
    const remounted = !!vm.activeMounts['/sysroot'];
    const pwSet = vm.rootPasswordSet;
    const relabel = vm.autorelabel || !!getFile(vm, '/.autorelabel') || !!getFile(vm, '/sysroot/.autorelabel');
    const msgs: string[] = [];
    if (!remounted) msgs.push('/sysroot was never remounted rw — passwd would have failed on the read-only fs. Run: mount -o remount,rw /sysroot');
    if (!pwSet) msgs.push('Root password was never reset — run: passwd root (inside the chroot).');
    if (!relabel) msgs.push('MISSING /.autorelabel — without the SELinux relabel the new password will NOT work at login. Run: touch /.autorelabel');
    if (remounted && pwSet && relabel) return ok(['Full recovery flow complete: /sysroot remounted rw, root password reset, SELinux relabel scheduled.']);
    return { functionOk: remounted && pwSet, persistOk: pwSet && relabel, messages: msgs };
  },
};
const lab2: LabExercise = {
  id: 'd9l2',
  prompt: 'RELABEL ONLY: A careless admin renamed files under /webdata with a broken context and refuses to boot until SELinux labels are sane. You are in the rd.break chroot. Schedule a one-shot full SELinux relabel for the next boot (do not change any passwords).',
  hint1: 'The relabel flag is a single empty file at the root of the REAL filesystem.',
  hint2: 'You are already chrooted into /sysroot — `touch /.autorelabel` creates it in the right place.',
  hint3: 'touch /.autorelabel',
  solution: 'touch /.autorelabel   # then: exit && exit to resume boot',
  check: vm => (vm.autorelabel || !!getFile(vm, '/.autorelabel') || !!getFile(vm, '/sysroot/.autorelabel'))
    ? ok(['/.autorelabel created — full relabel runs on the next boot, then the flag is consumed.'])
    : fail(['No relabel scheduled. Create the flag file: touch /.autorelabel']),
};
const lab3: LabExercise = {
  id: 'd9l3',
  prompt: 'EMERGENCY MODE: This system boots straight into emergency mode because /etc/fstab references a device that does not exist. Fix /etc/fstab (comment out or remove the bogus entry) so the next boot succeeds cleanly.',
  hint1: 'Open the editor tab (vim /etc/fstab) and prefix the bad line with # (or delete it).',
  hint2: 'The bad entry references a UUID that no device carries — verify with lsblk -f / blkid if unsure.',
  hint3: 'vim /etc/fstab   # comment the line containing UUID=f4ke0000-0000-0000-0000-000000000000',
  solution: 'vim /etc/fstab   # comment out or delete the entry with the nonexistent UUID, then mount -a to verify',
  setup: vm => {
    const f = getFile(vm, '/etc/fstab');
    if (f) f.content = (f.content ?? '') + 'UUID=f4ke0000-0000-0000-0000-000000000000 /data xfs defaults 0 0\n';
  },
  check: vm => {
    if (fileHasContent(vm, '/etc/fstab', 'f4ke0000-0000-0000-0000-000000000000')) {
      return { functionOk: false, persistOk: false, messages: ['The bogus UUID entry is still active in /etc/fstab — comment it out (#) or delete the line, then run mount -a.'] };
    }
    const clone = cloneVM(vm);
    const rep = simulateReboot(clone);
    if (clone.emergencyMode) {
      return { functionOk: true, persistOk: false, messages: ['fstab edited, but a simulated boot still fails: ' + rep.reset.join('; ')] };
    }
    return ok(['Bogus entry removed — simulated reboot completes without emergency mode.']);
  },
};
const lab4: LabExercise = {
  id: 'd9l4',
  prompt: 'WRONG DEVICE PATH: /etc/fstab mounts /dev/vdz1 (typo) on /mnt/extra. A real xfs data partition exists as /dev/vdb1. Correct the entry so the filesystem mounts at boot, and verify with mount -a.',
  hint1: 'List real devices with lsblk (or trust the task: /dev/vdb1 is the one).',
  hint2: 'Fix the SOURCE field of the fstab line — device path, not the mount point.',
  hint3: 'vim /etc/fstab   # change /dev/vdz1 to /dev/vdb1 on the /mnt/extra line',
  solution: 'vim /etc/fstab   # /dev/vdz1 → /dev/vdb1\nmount -a',
  setup: vm => {
    vm.disks[1].parts.push({ disk: 'vdb', name: 'vdb1', startMiB: 1, endMiB: 10240, sizeMiB: 10239, fs: 'xfs', uuid: '7e2c91a4-6b1d-4c05-9f33-a8d2e4b70c11', type: 'part' });
    const f = getFile(vm, '/etc/fstab');
    if (f) f.content = (f.content ?? '') + '/dev/vdz1 /mnt/extra xfs defaults 0 0\n';
  },
  check: vm => {
    if (!fstabEntryOk(vm, '/mnt/extra', { srcRe: /vdb1/ })) {
      return fail(['/mnt/extra is not backed by /dev/vdb1 in /etc/fstab. Fix the device path on that line.']);
    }
    if (fileHasContent(vm, '/etc/fstab', 'vdz1')) {
      return { functionOk: true, persistOk: false, messages: ['Corrected, but the broken /dev/vdz1 line is still present — remove it or it fails at boot.'] };
    }
    const clone = cloneVM(vm);
    simulateReboot(clone);
    if (clone.emergencyMode) return { functionOk: true, persistOk: false, messages: ['Entry corrected, but a simulated boot still enters emergency mode — check for other bad lines.'] };
    return ok(['/dev/vdb1 is now the source for /mnt/extra — clean boot verified.']);
  },
};
const lab5: LabExercise = {
  id: 'd9l5',
  prompt: 'You are in the emergency shell after a fstab failure. The standard four steps: remount / rw, fix /etc/fstab (the entry for /srv/backup points at a nonexistent UUID), verify with mount -a. Perform them.',
  hint1: 'Emergency mode mounts / read-only: mount -o remount,rw / comes first.',
  hint2: 'Edit /etc/fstab and comment out the line containing UUID=bad0bad0-0000-0000-0000-000000000000.',
  hint3: 'mount -o remount,rw / && vim /etc/fstab && mount -a',
  solution: 'mount -o remount,rw /\nvim /etc/fstab   # comment out the bad UUID line\nmount -a',
  setup: vm => {
    const f = getFile(vm, '/etc/fstab');
    if (f) f.content = (f.content ?? '') + 'UUID=bad0bad0-0000-0000-0000-000000000000 /srv/backup xfs defaults 0 0\n';
    vm.emergencyMode = true;
  },
  check: vm => {
    const rwRoot = (vm.activeMounts['/']?.opts ?? '').includes('rw');
    const fixed = !fileHasContent(vm, '/etc/fstab', 'bad0bad0-0000-0000-0000-000000000000');
    const clone = cloneVM(vm);
    simulateReboot(clone);
    const bootOk = !clone.emergencyMode;
    if (fixed && rwRoot && bootOk) return ok(['Root remounted rw, bad entry removed, verified boot succeeds.']);
    if (fixed && bootOk) return { functionOk: true, persistOk: true, messages: ['fstab fixed and boot verified (remount step not tracked, but the fix is complete).'] };
    if (!fixed) return fail(['/etc/fstab still contains the nonexistent UUID=bad0bad0... entry — comment it out or delete it.']);
    return { functionOk: fixed, persistOk: false, messages: ['fstab fixed but simulated boot still fails — run mount -a and re-check every line.'] };
  },
};

// ---------------- Quiz builders (procedural) ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const host = rng.hostname();
  return {
    id: 'd9q-recover-root',
    title: `Recover root access on ${host}`,
    prompt: `The root password of ${host} was lost. Boot interruption is permitted. Recover root login ability AND guarantee SELinux will not block the new password at the next boot.`,
    points: 10, domain: 'Operate running systems',
    hints: ['Interrupt GRUB with `e`, append rd.break, Ctrl-x.', 'In initramfs: remount /sysroot rw → chroot → passwd root → touch /.autorelabel → exit ×2.'],
    solution: 'mount -o remount,rw /sysroot && chroot /sysroot && passwd root && touch /.autorelabel && exit && exit',
    setup: vm => { vm.rootPasswordSet = false; },
    check: (pre, post) => {
      const fnOk = pre.rootPasswordSet;
      const relabelEvidence = (v: typeof pre) => v.autorelabel || !!getFile(v, '/.autorelabel') || !!getFile(v, '/sysroot/.autorelabel');
      const pOk = post.rootPasswordSet && relabelEvidence(post);
      if (fnOk && pOk) return ok(['Root password reset and /.autorelabel scheduled — recovery complete.']);
      return { functionOk: fnOk, persistOk: pOk, messages: pOk ? [] : ['Recovery incomplete: you need BOTH the password reset (passwd root) AND the relabel flag (touch /.autorelabel) — without it SELinux rejects the new password.'] };
    },
  };
};
const b2: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  return {
    id: 'd9q-relock-root',
    title: 'Recover after a botched sudoers edit locked everyone out',
    prompt: `During a security drill on ${rng.hostname()}, root's password was wiped and ${user}'s sudo access was removed. You are in the rd.break environment. Restore the ability to log in as root, and protect the modified /etc/shadow from SELinux labeling problems.`,
    points: 10, domain: 'Operate running systems',
    hints: ['The modified /etc/shadow is exactly what trips SELinux after a recovery edit.', 'remount /sysroot rw → chroot /sysroot → passwd root → touch /.autorelabel → exit ×2'],
    solution: 'mount -o remount,rw /sysroot && chroot /sysroot && passwd root && touch /.autorelabel && exit && exit',
    setup: vm => { vm.rootPasswordSet = false; vm.users[user] = { name: user, uid: 2001, gid: 2001, home: `/home/${user}`, shell: '/bin/bash' }; },
    check: (pre, post) => {
      const fnOk = pre.rootPasswordSet;
      const relabelEvidence = (v: typeof pre) => v.autorelabel || !!getFile(v, '/.autorelabel') || !!getFile(v, '/sysroot/.autorelabel');
      const pOk = post.rootPasswordSet && relabelEvidence(post);
      if (fnOk && pOk) return ok(['Root login restored with relabel protection.']);
      return { functionOk: fnOk, persistOk: pOk, messages: ['Both parts required: password reset via passwd root, plus touch /.autorelabel inside the chroot.'] };
    },
  };
};
const b3: TaskBuilder = (rng: RNG) => {
  return {
    id: 'd9q-relabel',
    title: 'Schedule a one-shot SELinux relabel',
    prompt: 'Mass file relabeling is required after a restore from backup. From the rd.break environment, schedule a full SELinux filesystem relabel to happen automatically on the next boot. Nothing else should change.',
    points: 10, domain: 'Operate running systems',
    hints: ['It is an empty flag file at the filesystem root — systemd deletes it after relabeling.', 'touch /.autorelabel (from inside the chroot)'],
    solution: 'touch /.autorelabel',
    check: (pre, post) => {
      const ev = (v: typeof pre) => v.autorelabel || !!getFile(v, '/.autorelabel') || !!getFile(v, '/sysroot/.autorelabel');
      const fnOk = ev(pre);
      const pOk = ev(post);
      if (fnOk && pOk) return ok(['Relabel flag present — it will be consumed by the next boot after relabeling.']);
      return { functionOk: fnOk, persistOk: pOk, messages: ['No relabel scheduled. Run: touch /.autorelabel'] };
    },
  };
};
const b4: TaskBuilder = (rng: RNG) => {
  const target = rng.pick(['/data', '/mnt/app', '/srv/project', '/opt/archive']);
  const uuid = rng.uuid();
  return {
    id: 'd9q-fstab-bad-uuid',
    title: 'Remove a bogus fstab entry',
    prompt: `The system falls into emergency mode at every boot. /etc/fstab contains an entry with UUID=${uuid} for ${target}, but no device carries that UUID. Make the next boot succeed by fixing /etc/fstab.`,
    points: 10, domain: 'Operate running systems',
    hints: ['A nonexistent UUID cannot be "created" — the entry must be corrected or removed.', 'Comment the line with # (keeps history) or delete it; verify with mount -a.'],
    solution: `sed -i '/UUID=${uuid}/d' /etc/fstab\nmount -a`,
    setup: vm => {
      const f = getFile(vm, '/etc/fstab');
      if (f) f.content = (f.content ?? '') + `UUID=${uuid} ${target} xfs defaults 0 0\n`;
    },
    check: (pre, post) => {
      const fnOk = !fileHasContent(pre, '/etc/fstab', uuid);
      const pOk = !fileHasContent(post, '/etc/fstab', uuid) && !post.emergencyMode;
      if (fnOk && pOk) return ok([`Bad ${target} entry removed — boot verified clean.`]);
      return { functionOk: fnOk, persistOk: pOk, messages: [`The entry with UUID=${uuid} must be removed/commented in /etc/fstab (then mount -a to verify).`] };
    },
  };
};
const b5: TaskBuilder = (rng: RNG) => {
  const target = rng.mountPath();
  return {
    id: 'd9q-fstab-wrong-dev',
    title: 'Correct a wrong device path in fstab',
    prompt: `A fat-fingered edit left /etc/fstab mounting ${target} from /dev/vdz1, which does not exist. The real xfs partition is /dev/vdb1 (already present on the disk). Repair the entry so the boot completes.`,
    points: 10, domain: 'Operate running systems',
    hints: ['Only the SOURCE field is wrong — the mount point is fine.', `Change /dev/vdz1 to /dev/vdb1 on the ${target} line, then mount -a.`],
    solution: `sed -i 's|/dev/vdz1|/dev/vdb1|' /etc/fstab\nmount -a`,
    setup: vm => {
      vm.disks[1].parts.push({ disk: 'vdb', name: 'vdb1', startMiB: 1, endMiB: 10240, sizeMiB: 10239, fs: 'xfs', uuid: rng.uuid(), type: 'part' });
      const f = getFile(vm, '/etc/fstab');
      if (f) f.content = (f.content ?? '') + `/dev/vdz1 ${target} xfs defaults 0 0\n`;
    },
    check: (pre, post) => {
      const fnOk = fstabEntryOk(pre, target, { srcRe: /vdb1/ });
      const pOk = fstabEntryOk(post, target, { srcRe: /vdb1/ }) && !post.emergencyMode;
      if (fnOk && pOk) return ok([`${target} now mounts from /dev/vdb1 — boot verified clean.`]);
      return { functionOk: fnOk, persistOk: pOk, messages: [`${target} must be sourced from /dev/vdb1 in /etc/fstab, with the broken /dev/vdz1 line gone.`] };
    },
  };
};
const b6: TaskBuilder = (rng: RNG) => {
  return {
    id: 'd9q-rescue-target',
    title: 'Boot into rescue target for maintenance',
    prompt: `Perform a maintenance window on ${rng.hostname()}: switch the running system into rescue.target and keep it there for the next boot as well.`,
    points: 10, domain: 'Operate running systems',
    hints: ['Two systemctl verbs: one for NOW, one for persistence.', 'systemctl isolate rescue.target && systemctl set-default rescue.target'],
    solution: 'systemctl isolate rescue.target && systemctl set-default rescue.target',
    check: (pre, post) => {
      const fnOk = pre.defaultTarget === 'rescue.target';
      const pOk = post.defaultTarget === 'rescue.target';
      if (fnOk && pOk) return ok(['System is in rescue.target now and boots into it by default.']);
      return { functionOk: fnOk, persistOk: pOk, messages: ['Use systemctl isolate rescue.target (now) AND systemctl set-default rescue.target (persistent).'] };
    },
  };
};
const b7: TaskBuilder = (rng: RNG) => {
  const target = rng.pick(['/mnt/logs', '/srv/dbdump', '/data/raw']);
  const uuid = rng.uuid();
  return {
    id: 'd9q-fstab-comment',
    title: 'Comment out a dead mount instead of deleting it',
    prompt: `${target} was on a removable disk that was decommissioned, but the fstab entry (UUID=${uuid}) was left behind and now breaks every boot. Keep the entry for the auditors (prefix it with #) but make the boot succeed.`,
    points: 10, domain: 'Operate running systems',
    hints: ['Comments start with # in /etc/fstab — a commented line is ignored by mount.', 'Open the editor and prefix the offending line with #'],
    solution: `sed -i 's|^UUID=${uuid}|# UUID=${uuid}|' /etc/fstab\nmount -a`,
    setup: vm => {
      const f = getFile(vm, '/etc/fstab');
      if (f) f.content = (f.content ?? '') + `UUID=${uuid} ${target} xfs defaults 0 0\n`;
    },
    check: (pre, post) => {
      const content = (getFile(pre, '/etc/fstab')?.content ?? '');
      const commented = content.split('\n').some(l => l.trim().startsWith('#') && l.includes(uuid));
      const fnOk = commented;
      const pOk = !fileHasContent(post, '/etc/fstab', uuid) || commented;
      const bootClean = !post.emergencyMode;
      if (fnOk && pOk && bootClean) return ok([`${target} entry preserved as a comment; boot verified clean.`]);
      return { functionOk: fnOk, persistOk: pOk && bootClean, messages: [`The UUID=${uuid} line must be COMMENTED (starts with #) so auditors keep the record but mount ignores it.`] };
    },
  };
};
const b8: TaskBuilder = (rng: RNG) => {
  const target = rng.pick(['/mnt/shared', '/srv/files']);
  return {
    id: 'd9q-fstab-correct-uuid',
    title: 'Point a fstab entry at the real device UUID',
    prompt: `The ${target} entry in /etc/fstab uses a stale UUID. The correct xfs partition is /dev/vdb1. Replace the bogus UUID with the real device so the mount works at boot.`,
    points: 10, domain: 'Operate running systems',
    hints: ['Find the real UUID with lsblk -f or blkid (or use the device path directly).', 'Replace the UUID=<stale> source with UUID=<real> (or /dev/vdb1) on that line.'],
    solution: `sed -i "s|^UUID=00000000-aaaa-bbbb-cccc-dddddddddddd|UUID=$(blkid -s UUID -o value /dev/vdb1)|" /etc/fstab\nmount -a`,
    setup: vm => {
      const realUuid = 'c9d41f7a-2b3e-4a88-9e11-5f6a7b8c9d01';
      vm.disks[1].parts.push({ disk: 'vdb', name: 'vdb1', startMiB: 1, endMiB: 10240, sizeMiB: 10239, fs: 'xfs', uuid: realUuid, type: 'part' });
      const f = getFile(vm, '/etc/fstab');
      if (f) f.content = (f.content ?? '') + `UUID=00000000-aaaa-bbbb-cccc-dddddddddddd ${target} xfs defaults 0 0\n`;
    },
    check: (pre, post) => {
      const fnOk = fstabEntryOk(pre, target, { srcRe: /vdb1|c9d41f7a-2b3e-4a88-9e11-5f6a7b8c9d01/ });
      const pOk = fstabEntryOk(post, target, { srcRe: /vdb1|c9d41f7a-2b3e-4a88-9e11-5f6a7b8c9d01/ }) && !post.emergencyMode;
      if (fnOk && pOk) return ok([`${target} resolves to the real /dev/vdb1 — boot verified clean.`]);
      return { functionOk: fnOk, persistOk: pOk, messages: [`The ${target} line must reference the real device (UUID of /dev/vdb1 or /dev/vdb1 itself), not the stale UUID.`] };
    },
  };
};

const modules: Module[] = [
  {
    id: 'd9m1', title: 'rd.break Recovery Flow',
    slides: [s1a, s1b], examples: [e1],
    labs: [lab1, lab2],
    warmups: [
      { id: 'd9m1w1', kind: 'chain',
        prompt: 'You are at the rd.break switch_root:/# prompt. Chain the four recovery steps: unlock the real root filesystem, enter it, reset the root password, and schedule the SELinux relabel.',
        tiles: ['mount -o remount,rw /sysroot', '&&', 'chroot /sysroot', '&&', 'passwd root', '&&', 'touch /.autorelabel'],
        answer: ['mount -o remount,rw /sysroot', '&&', 'chroot /sysroot', '&&', 'passwd root', '&&', 'touch /.autorelabel'],
        distractors: ['mount -o remount,rw /', 'chroot /', 'setenforce 0'],
        explain: 'Inside rd.break the real root is read-only at /sysroot, so the remount comes first; chroot makes passwd edit the REAL /etc/shadow; and /.autorelabel schedules the relabel that stops SELinux rejecting the new password at login.' },
      { id: 'd9m1w2', kind: 'mistake',
        prompt: 'This recovery session will still fail at the login screen. Tap the faulty line — the "fix" that does nothing useful here.',
        badCmd: 'mount -o remount,rw /sysroot\nchroot /sysroot\npasswd root\nsetenforce 0\nexit\nexit',
        answerLine: 'setenforce 0',
        explain: 'setenforce only toggles the runtime SELinux mode and has no effect on the next boot — the modified /etc/shadow stays mislabeled and SELinux denies reading it at login. The correct companion to passwd root is `touch /.autorelabel` inside the chroot.' },
      { id: 'd9m1w3', kind: 'missing',
        prompt: 'Complete the command that makes the real root filesystem writable inside the rd.break environment.',
        broken: 'mount -o remount,[ ___ ] /sysroot',
        options: ['rw', 'ro', 'rw,ro', 'defaults'],
        explain: 'initramfs mounts /sysroot read-only, and passwd cannot write /etc/shadow on a read-only filesystem — `mount -o remount,rw /sysroot` flips it. Leaving ro (or using defaults, which keeps the current ro state) is why the password step silently fails.' },
      { id: 'd9m1w4', kind: 'build',
        prompt: 'The chroot work is done — the relabel flag exists on the real root. Build the finish: leave the chroot and resume the interrupted boot.',
        tiles: ['exit', '&&', 'exit'],
        answer: ['exit', '&&', 'exit'],
        distractors: ['reboot -f', 'umount /sysroot', 'passwd root'],
        explain: 'The first exit returns from the chroot to the initramfs shell; the second exit resumes the boot, during which systemd runs the full relabel (a one-time slower boot) before multi-user.target starts. reboot -f skips the clean handoff.' },
    ],
  },
  {
    id: 'd9m2', title: 'Broken fstab & Emergency Mode',
    slides: [s2a, s2b], examples: [e2],
    labs: [lab3, lab4, lab5],
    warmups: [
      { id: 'd9m2w1', kind: 'chain',
        prompt: 'You are in the emergency shell with a broken /etc/fstab. Chain the safe sequence: make root writable, open the editor for the fix, then verify every entry mounts before you dare reboot.',
        tiles: ['mount -o remount,rw /', '&&', 'vim /etc/fstab', '&&', 'mount -a'],
        answer: ['mount -o remount,rw /', '&&', 'vim /etc/fstab', '&&', 'mount -a'],
        distractors: ['mount -o remount,ro /', 'systemctl reboot', 'umount -a'],
        explain: 'Emergency mode mounts / read-only, so the remount must precede the edit or vim cannot save /etc/fstab. `mount -a` then tries every fstab entry — silence means the fix is complete and the reboot will be clean.' },
      { id: 'd9m2w2', kind: 'missing',
        prompt: 'Complete the verification command that attempts to mount EVERY entry in /etc/fstab right now, so a bad line cannot surprise you at the next boot.',
        broken: '[ ___ ] -a',
        options: ['mount', 'umount', 'fsck', 'blkid'],
        explain: '`mount -a` mounts everything fstab lists that is not yet mounted and reports any bad entry immediately. umount -a would tear down your running filesystems, and fsck/blkid never process fstab entries the way mount does.' },
      { id: 'd9m2w3', kind: 'mistake',
        prompt: 'This emergency-shell session cannot save its fix. Tap the faulty line.',
        badCmd: 'mount -o remount,ro /\nvim /etc/fstab\nmount -a',
        answerLine: 'mount -o remount,ro /',
        explain: 'The emergency shell already has / read-only — remounting ro again guarantees vim cannot write /etc/fstab. The first step must be `mount -o remount,rw /`; without it every later "fix" is lost on exit.' },
      { id: 'd9m2w4', kind: 'build',
        prompt: 'The fstab entry for /mnt/extra points at /dev/vdz1, but the real xfs partition is /dev/vdb1. Build the verify-and-prove sequence: correct the file, mount everything, then clean reboot.',
        tiles: ['vim /etc/fstab', '&&', 'mount -a', '&&', 'systemctl reboot'],
        answer: ['vim /etc/fstab', '&&', 'mount -a', '&&', 'systemctl reboot'],
        distractors: ['mkfs.xfs /dev/vdb1', 'reboot -f', 'umount /mnt/extra'],
        explain: 'Fix the SOURCE field of the line first, then `mount -a` proves every entry (including the corrected one) mounts without error before the reboot. Never mkfs the real data partition — that would erase it.' },
    ],
  },
];

export const day09: Day = {
  day: 9,
  title: 'Interrupting Boot & Root Password Recovery',
  domains: ['Operate running systems', 'Deploy, configure, and maintain systems'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6, b7, b8],
  quizCount: 8,
};
