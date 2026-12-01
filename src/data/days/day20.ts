// Day 20 — Full EX200 Capstone Exam Simulator (3-Hour Timed Mock)
// One module (briefing) + 18 performance-based builders spanning all 10 EX200 domains.
// All 18 tasks are generated onto ONE shared VM — setups are idempotent and use
// randomized names so they never collide. Real-exam rules: no hints, graded after reboot.
import type { Day, Module, Slide, WorkedExample, TaskBuilder } from '../../types';
import type { RhelVM } from '../../engine/virtualSystem';
import { RNG } from '../../engine/rng';
import { writeFile, ensureParents, findBlockDev, parseFstab } from '../../engine/virtualSystem';
import {
  ok, fail, userExists, userHasUid, userInSuppGroup, userPrimaryGroupIs,
  fileModeIs, fileModeIncludes, aclHas, hasSpecialBits, fileOwnerIs, fileMatches, fileHasContent,
  lvExists, lvSizeAtLeast, lvHasFs, fstabHas, fstabEntryOk, swapActivePersistently,
  svcEnabled, svcActive, timerEnabled, timerUnitFileOk,
  connHasIp, connAutoconnect, keyfileExists, hostnameIs,
  fwPermanent, fwRuntime, seBoolPermanentOn, fileCtxIs,
  crontabHas, pkgInstalled,
} from '../../engine/grading';

// ---------------- Slides ----------------
const s1: Slide = {
  title: 'EX200 Mock Exam Briefing — Format & Rules',
  blocks: [
    { kind: 'title', text: 'The real thing, in miniature' },
    { kind: 'text', text: 'This is the capstone: 18 performance-based tasks on a single running RHEL 10 system, exactly like the real EX200. There are NO hints and NO multiple choice — you get a prompt, a root shell, and offline documentation (man pages, /usr/share/doc). Points are only awarded for state that SURVIVES A REBOOT, and grading happens after the machine comes back up.' },
    { kind: 'table', headers: ['Parameter', 'Mock value (real EX200)'], rows: [
      ['Tasks', '18 performance-based (real: ~20)'],
      ['Total points', '300 (≈16–17 per task)'],
      ['Passing score', '210 / 300 (70%)'],
      ['Time limit', '3 hours (180 min)'],
      ['Documentation', 'OFFLINE — man pages & /usr/share/doc only'],
      ['Grading', 'Automatic, AFTER a simulated reboot'],
    ] },
    { kind: 'table', headers: ['EX200 objective domain', 'Tasks on this exam'], rows: [
      ['Essential tools (redirection, files, docs)', '2'],
      ['Manage users and groups', '2'],
      ['Manage local permissions (SGID/ACL)', '2'],
      ['Configure local storage (LVM/swap)', '2'],
      ['systemd services and timers', '2'],
      ['Networking (nmcli, hostname, hosts)', '2'],
      ['firewalld', '1'],
      ['SELinux', '2'],
      ['Scheduling (cron/timers)', '2'],
      ['Software management (dnf/repos)', '1'],
    ] },
    { kind: 'callout', variant: 'tip', text: 'Read EVERY task fully before typing. One task per screen, no order requirement — if you are stuck past ~8 minutes, move on and come back. 210 of 300 means you can drop 90 points (5–6 whole tasks) and still pass.' },
  ],
};
const s2: Slide = {
  title: 'The Reboot Rule — Persistence Is the Exam',
  blocks: [
    { kind: 'title', text: 'functionOk + persistOk: both, or zero points' },
    { kind: 'text', text: 'Every task is graded on two axes: did the change work right now (functionOk), and will it still work after the simulated reboot (persistOk). The reboot rebuilds mounts from /etc/fstab ONLY, restores firewall runtime rules from --permanent, re-reads SELinux from /etc/selinux/config, and brings back only ENABLED services.' },
    { kind: 'table', headers: ['Task type', 'What must survive the reboot'], rows: [
      ['systemd service', 'systemctl enable (symlink in multi-user.target.wants)'],
      ['Mount / new filesystem', 'a correct, resolvable /etc/fstab entry'],
      ['Swap', 'mkswap + swapon + fstab entry (fstype swap)'],
      ['firewalld', '--permanent flag + firewall-cmd --reload'],
      ['SELinux boolean', 'setsebool -P (permanent, not runtime)'],
      ['SELinux fcontext', 'semanage fcontext -a + restorecon'],
      ['Network config', 'nmcli autoconnect yes → keyfile on disk'],
      ['Users/groups/files/cron', 'already persistent — but must exist at all'],
    ] },
    { kind: 'callout', variant: 'trap', text: 'A runtime-only firewall rule or a started-but-not-enabled service earns 0/16 at grading. The single most common EX200 failure is forgetting persistence, not forgetting the command.' },
    { kind: 'callout', variant: 'persist', text: 'Budget: ~9 minutes per task. Bank the easy ones (dnf, hostname, redirect) in the first 30 minutes, then attack storage and SELinux with the time you saved.' },
  ],
};

// ---------------- Worked example ----------------
const e1: WorkedExample = {
  title: 'How reboot grading actually scores you',
  steps: [
    { cmd: 'systemctl start vsftpd', output: '(no output — service is now running)', note: 'Looks done. But "start" alone means functionOk=true, persistOk=FALSE — after reboot it is gone. 0 points.' },
    { cmd: 'systemctl enable --now vsftpd', output: 'Created symlink /etc/systemd/system/multi-user.target.wants/vsftpd.service → /usr/lib/systemd/system/vsftpd.service.', note: 'enable --now = active now AND enabled for boot. The symlink is what the grader checks after reboot.' },
    { cmd: 'firewall-cmd --add-service=https', output: 'success', note: 'Runtime-only: works right now, but the reboot wipes runtime rules back to permanent. persistOk = false.' },
    { cmd: 'firewall-cmd --permanent --add-service=https && firewall-cmd --reload', output: 'success\nsuccess', note: 'The exam-correct pattern: --permanent writes to disk, --reload makes it live NOW. Both axes green.' },
    { cmd: 'setsebool -P ftpd_full_access on', output: '(no output)', note: 'Without -P the boolean reverts on reboot (grader checks seBoolPermanentOn). With -P: functionOk and persistOk both true → full 16/17 points.' },
    { cmd: '# (exam ends — simulated reboot runs, then grading)', output: 'Grading 18 tasks against post-reboot state… earned 287/300 — PASS (≥210)', note: 'Each task returns functionOk + persistOk + messages; you see a full post-mortem with the reference solution for anything missed.' },
  ],
};

// ---------------- Shared setup helpers ----------------
/** Idempotently stage a fresh blank partition on /dev/vdb for the capstone VM. */
function stagePart(vm: RhelVM, name: string, startMiB: number, endMiB: number, uuid: string): void {
  const d1 = vm.disks[1];
  if (!d1.parts.some(p => p.name === name)) {
    d1.parts.push({ disk: 'vdb', name, startMiB, endMiB, sizeMiB: endMiB - startMiB, uuid, type: 'part' });
  }
}
/** Idempotently create a plain user (for tasks that operate on an existing user). */
function ensureUser(vm: RhelVM, name: string, uid: number): void {
  if (!vm.users[name]) vm.users[name] = { name, uid, gid: 100, home: `/home/${name}`, shell: '/bin/bash', password: null };
}
/** Idempotently create a plain group. */
function ensureGroup(vm: RhelVM, name: string, gid: number): void {
  if (!vm.groups[name]) vm.groups[name] = { name, gid, members: [] };
}

// ---------------- Builders ----------------
// d20q-1..d20q-18, points: 6 × 16 + 12 × 17 = 300 total (matches EX200 scale).

const b1: TaskBuilder = (rng: RNG) => {
  const path = `/root/${rng.pick(['exam-id', 'sys-report', 'identity'])}-${rng.int(100, 999)}.txt`;
  return {
    id: 'd20q-1',
    title: 'Redirect command output to a file',
    prompt: `Save the full output of the "id" command into ${path} (create the file), capturing any error output as well. Then set the file's mode to 644.`,
    points: 16, domain: 'Essential tools',
    hints: [],
    solution: `id &> ${path} && chmod 644 ${path}`,
    check: (pre) => {
      const msgs: string[] = [];
      const contentOk = fileMatches(pre, path, /uid=/);
      const modeOk = fileModeIs(pre, path, 0o644);
      if (!contentOk) msgs.push(`${path} does not contain the output of id — use &> (or >) to redirect.`);
      if (!modeOk) msgs.push('File mode must be 644 (chmod 644).');
      return contentOk && modeOk ? ok(['id output redirected and mode is 644.'])
        : { functionOk: contentOk, persistOk: contentOk && modeOk, messages: msgs };
    },
  };
};

const b2: TaskBuilder = (rng: RNG) => {
  const n = rng.int(100, 999);
  const src = `/var/log/exam${n}.log`;
  const dst = `/root/errors-${n}.txt`;
  return {
    id: 'd20q-2',
    title: 'Extract matching lines into a new file',
    prompt: `The log file ${src} contains a mix of INFO, WARNING and ERROR lines. Using grep, save ONLY the lines containing "ERROR" into ${dst} (the destination must not contain any INFO or WARNING lines).`,
    points: 17, domain: 'Essential tools',
    hints: [],
    solution: `grep ERROR ${src} > ${dst}`,
    setup: vm => {
      writeFile(vm, src, [
        `Nov 30 09:00:01 node1 app[101]: INFO service started on port 8443`,
        `Nov 30 09:05:00 node1 app[101]: ERROR disk write failed on /dev/vdb`,
        `Nov 30 09:07:12 node1 app[101]: WARNING retry threshold reached`,
        `Nov 30 09:11:45 node1 app[101]: INFO heartbeat ok`,
        `Nov 30 09:14:02 node1 app[101]: ERROR timeout waiting for backend worker`,
      ].join('\n') + '\n');
    },
    check: (pre) => {
      const hasErr = fileMatches(pre, dst, /ERROR/);
      const clean = !fileMatches(pre, dst, /INFO|WARNING/);
      if (!hasErr) return fail([`${dst} is missing the ERROR lines — grep ERROR ${src} > ${dst}`]);
      if (!clean) return fail([`${dst} also contains INFO/WARNING lines — you copied the whole file instead of filtering.`]);
      return ok(['Exactly the ERROR lines were extracted.']);
    },
  };
};

const b3: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  const uid = rng.uid();
  const group = rng.group();
  return {
    id: 'd20q-3',
    title: 'Create a user with a specific UID and supplementary group',
    prompt: `Create user "${user}" with UID ${uid}, with "${group}" (already exists) as a SUPPLEMENTARY group, and give the account the default home directory and bash shell.`,
    points: 17, domain: 'Manage users/groups',
    hints: [],
    solution: `useradd -u ${uid} -G ${group} ${user}`,
    setup: vm => { ensureGroup(vm, group, rng.gid()); },
    check: (pre, post) => {
      const msgs: string[] = [];
      const exists = userExists(pre, user);
      const uidOk = userHasUid(pre, user, uid);
      const grpOk = userInSuppGroup(pre, user, group);
      if (!exists) msgs.push(`User ${user} does not exist (useradd -u ${uid} -G ${group} ${user}).`);
      else if (!uidOk) msgs.push(`User ${user} exists but UID is ${pre.users[user].uid}, not ${uid}.`);
      else if (!grpOk) msgs.push(`${user} is not a member of supplementary group ${group} (use -G, not -g).`);
      const fOk = exists && uidOk && grpOk;
      const pOk = userExists(post, user) && userHasUid(post, user, uid) && userInSuppGroup(post, user, group);
      return fOk && pOk ? ok([`${user} created with UID ${uid} and supplementary group ${group}.`])
        : { functionOk: fOk, persistOk: pOk, messages: msgs };
    },
  };
};

const b4: TaskBuilder = (rng: RNG) => {
  const group = rng.group();
  const gid = rng.gid();
  const user = rng.user();
  return {
    id: 'd20q-4',
    title: 'Create a group with a specific GID, then a user in it',
    prompt: `Create a group named "${group}" with GID ${gid}. Then create user "${user}" whose PRIMARY group is ${group} (not wheel, not users).`,
    points: 16, domain: 'Manage users/groups',
    hints: [],
    solution: `groupadd -g ${gid} ${group} && useradd -g ${group} ${user}`,
    check: (pre, post) => {
      const msgs: string[] = [];
      const gidOk = pre.groups[group]?.gid === gid;
      const uOk = userExists(pre, user);
      const pOk = userPrimaryGroupIs(pre, user, group);
      if (!gidOk) msgs.push(`Group ${group} missing or its GID is not ${gid} (groupadd -g ${gid} ${group}).`);
      if (!uOk) msgs.push(`User ${user} was not created.`);
      else if (!pOk) msgs.push(`${user}'s primary group is not ${group} (useradd -g ${group} ${user}).`);
      const fOk = gidOk && uOk && pOk;
      const pOkPost = post.groups[group]?.gid === gid && userExists(post, user) && userPrimaryGroupIs(post, user, group);
      return fOk && pOkPost ? ok([`Group ${group} (GID ${gid}) created; ${user} uses it as primary group.`])
        : { functionOk: fOk, persistOk: fOk && pOkPost, messages: msgs };
    },
  };
};

const b5: TaskBuilder = (rng: RNG) => {
  const group = rng.group();
  const dir = `/srv/${rng.pick(['shared', 'collab', 'project'])}-${rng.int(10, 99)}`;
  return {
    id: 'd20q-5',
    title: 'Make a directory collaborative with SGID',
    prompt: `The directory ${dir} is shared by members of the "${group}" group. Configure it so that: every member of ${group} can create and modify files there, AND every new file inside automatically inherits the ${group} group ownership (setgid).`,
    points: 17, domain: 'Permissions/ACL',
    hints: [],
    solution: `chmod g+ws ${dir}`,
    setup: vm => {
      ensureGroup(vm, group, rng.gid());
      ensureParents(vm, dir + '/x');
      vm.files[dir] = { type: 'dir', owner: 'root', group, mode: 0o775 };
    },
    check: (pre, post) => {
      const msgs: string[] = [];
      const sgid = hasSpecialBits(pre, dir, 0o2000);
      const gw = fileModeIncludes(pre, dir, 0o020);
      const grp = fileOwnerIs(pre, dir, 'root', group);
      if (!sgid) msgs.push(`SGID bit not set on ${dir} (chmod g+s ${dir}).`);
      if (!gw) msgs.push('Group write permission missing (chmod g+w).');
      if (!grp) msgs.push(`Directory group must stay ${group}.`);
      const fOk = sgid && gw && grp;
      const pOk = hasSpecialBits(post, dir, 0o2000) && fileModeIncludes(post, dir, 0o020) && fileOwnerIs(post, dir, 'root', group);
      return fOk && pOk ? ok([`${dir} is group-writable with SGID set — new files inherit ${group}.`])
        : { functionOk: fOk, persistOk: fOk && pOk, messages: msgs };
    },
  };
};

const b6: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  const file = `/opt/report-${rng.int(100, 999)}.txt`;
  return {
    id: 'd20q-6',
    title: 'Grant a user access with an ACL',
    prompt: `Give user "${user}" read and write (rw) access to ${file} — which they otherwise cannot open — WITHOUT changing the file's owner, group or base mode. Use an access ACL.`,
    points: 16, domain: 'Permissions/ACL',
    hints: [],
    solution: `setfacl -m u:${user}:rw ${file}`,
    setup: vm => {
      ensureUser(vm, user, rng.uid());
      writeFile(vm, file, 'quarterly figures — confidential\n');
    },
    check: (pre, post) => {
      const msgs: string[] = [];
      const aclOk = aclHas(pre, file, `user:${user}`, 'rw');
      if (!aclOk) msgs.push(`No ACL entry giving ${user} rw on ${file} (setfacl -m u:${user}:rw ${file}).`);
      const baseIntact = fileOwnerIs(pre, file, 'root', 'root');
      if (!baseIntact) msgs.push('Owner/group changed — use an ACL, not chown/chgrp.');
      const fOk = aclOk && baseIntact;
      const pOk = aclHas(post, file, `user:${user}`, 'rw');
      return fOk && pOk ? ok([`ACL u:${user}:rw is in place and persists.`])
        : { functionOk: fOk, persistOk: fOk && pOk, messages: msgs };
    },
  };
};

const b7: TaskBuilder = (rng: RNG) => {
  const vg = rng.vgName();
  const lv = rng.lvName();
  const mount = rng.mountPath();
  const size = rng.sizeMiB();
  const dev = '/dev/vdb20';
  const uuid = `uuid-d20-${rng.int(10000, 99999)}`;
  return {
    id: 'd20q-7',
    title: 'Partition → LVM → filesystem → persistent mount',
    prompt: `A fresh blank partition is available at ${dev}. On it: create volume group "${vg}", then logical volume "${lv}" of at least ${size} MiB, format it with xfs, and mount it at ${mount} (create the mount point). Make the mount permanent so it comes back after reboot.`,
    points: 17, domain: 'Storage/LVM',
    hints: [],
    solution: `pvcreate ${dev} && vgcreate ${vg} ${dev} && lvcreate -L ${size} -n ${lv} ${vg} && mkfs.xfs /dev/${vg}/${lv} && mkdir -p ${mount} && mount /dev/${vg}/${lv} ${mount} && echo "/dev/${vg}/${lv} ${mount} xfs defaults 0 0" >> /etc/fstab`,
    setup: vm => { stagePart(vm, 'vdb20', 1, 4096, uuid); },
    check: (pre, post) => {
      const msgs: string[] = [];
      const l = lvExists(pre, vg, lv);
      const made = !!l && lvSizeAtLeast(pre, vg, lv, size) && lvHasFs(pre, vg, lv, 'xfs') && l.mountedAt === mount;
      if (!l) msgs.push(`LV ${vg}/${lv} was not created.`);
      else {
        if (!lvSizeAtLeast(pre, vg, lv, size)) msgs.push(`LV is smaller than ${size} MiB.`);
        if (!lvHasFs(pre, vg, lv, 'xfs')) msgs.push('LV has no xfs filesystem (mkfs.xfs).');
        if (l.mountedAt !== mount) msgs.push(`LV is not mounted at ${mount}.`);
      }
      const fstabOk = fstabHas(pre, mount) && fstabEntryOk(pre, mount, {
        fstype: 'xfs',
        srcRe: new RegExp(`^(UUID=[0-9a-fA-F-]+|/dev/mapper/${vg}-${lv}|/dev/${vg}/${lv})$`),
      });
      if (!fstabOk) msgs.push(`No correct /etc/fstab entry for ${mount} (source: /dev/${vg}/${lv} or UUID=, fstype xfs).`);
      const fOk = made;
      const pOk = fstabOk && !!lvExists(post, vg, lv) && !!post.activeMounts[mount];
      if (fOk && !pOk) msgs.push('Mount did not come back after reboot — fstab entry missing or unresolvable.');
      return fOk && pOk ? ok([`${vg}/${lv} (${size}+ MiB xfs) mounted at ${mount} and persistent.`])
        : { functionOk: fOk, persistOk: pOk, messages: msgs };
    },
  };
};

const b8: TaskBuilder = (rng: RNG) => {
  const dev = '/dev/vdb21';
  const uuid = `uuid-d20-${rng.int(10000, 99999)}`;
  return {
    id: 'd20q-8',
    title: 'Add and persist swap space',
    prompt: `A fresh blank partition is available at ${dev}. Initialize it as swap space, activate it now, and make sure it is activated automatically after every reboot.`,
    points: 16, domain: 'Storage/LVM',
    hints: [],
    solution: `mkswap ${dev} && swapon ${dev} && echo "${dev} swap swap defaults 0 0" >> /etc/fstab`,
    setup: vm => { stagePart(vm, 'vdb21', 4097, 8192, uuid); },
    check: (pre, post) => {
      const msgs: string[] = [];
      const part = pre.disks.flatMap(d => d.parts).find(p => p.name === 'vdb21');
      const active = !!part && part.fs === 'swap' && part.swapOn === true;
      if (!part || part.fs !== 'swap') msgs.push(`${dev} was not initialized as swap (mkswap ${dev}).`);
      else if (!active) msgs.push(`Swap on ${dev} is not active (swapon ${dev}).`);
      const persisted = swapActivePersistently(post, dev) && parseFstab(post).some(e =>
        e.fstype === 'swap' && (e.source === dev || (e.source.startsWith('UUID=') && findBlockDev(post, e.source)?.name === 'vdb21')));
      if (!persisted) msgs.push('Swap is not persisted — add an fstab entry: /dev/vdb21 swap swap defaults 0 0');
      return active && persisted ? ok([`${dev} is active swap and will reactivate on boot.`])
        : { functionOk: active, persistOk: active && persisted, messages: msgs };
    },
  };
};

const b9: TaskBuilder = (rng: RNG) => {
  const svc = rng.pick(['httpd', 'vsftpd', 'nfs-server', 'mariadb']);
  return {
    id: 'd20q-9',
    title: 'Install-independent service: enable AND start',
    prompt: `Make sure the ${svc}.service unit is running NOW and configured to start automatically on every boot (this exact combination is worth the points).`,
    points: 17, domain: 'systemd services/timers',
    hints: [],
    solution: `systemctl enable --now ${svc}.service`,
    check: (pre, post) => {
      const msgs: string[] = [];
      const enabled = svcEnabled(pre, svc);
      const active = svcActive(pre, svc);
      if (!enabled) msgs.push(`${svc} is not enabled — it will NOT start on boot (systemctl enable).`);
      if (!active) msgs.push(`${svc} is not running (systemctl start, or enable --now).`);
      const fOk = enabled && active;
      const pOk = svcEnabled(post, svc);
      if (fOk && !pOk) msgs.push('Service did not survive reboot — it must be enabled, not merely started.');
      return fOk && pOk ? ok([`${svc} is active and enabled — survives reboot.`])
        : { functionOk: fOk, persistOk: pOk, messages: msgs };
    },
  };
};

const b10: TaskBuilder = (rng: RNG) => {
  const name = `${rng.pick(['backup', 'report', 'sync', 'cleanup'])}${rng.int(10, 99)}`;
  const h = rng.cronHour();
  const m = rng.cronMinute();
  const unit = `${name}.timer`;
  return {
    id: 'd20q-10',
    title: 'Create and enable a systemd timer',
    prompt: `The oneshot service ${name}.service already exists. Create a systemd timer unit ${unit} that triggers it EVERY DAY at ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} (use OnCalendar syntax), and enable the timer so it persists across reboots.`,
    points: 16, domain: 'systemd services/timers',
    hints: [],
    solution: `echo -e '[Unit]\\nDescription=${name} schedule\\n\\n[Timer]\\nOnCalendar=*-*-* ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00\\n\\n[Install]\\nWantedBy=timers.target\\n' > /etc/systemd/system/${unit}\nsystemctl daemon-reload && systemctl enable --now ${unit}`,
    setup: vm => {
      writeFile(vm, `/etc/systemd/system/${name}.service`,
        `[Unit]\nDescription=${name} capstone job\n[Service]\nType=oneshot\nExecStart=/usr/local/bin/${name}.sh\n`);
    },
    check: (pre, post) => {
      const msgs: string[] = [];
      const calRe = new RegExp(`OnCalendar=.*${h}:${m}`, 'i');
      const fileOk = timerUnitFileOk(pre, unit) && calRe.test(pre.files[`/etc/systemd/system/${unit}`]?.content ?? '');
      if (!timerUnitFileOk(pre, unit)) msgs.push(`/etc/systemd/system/${unit} missing or has no OnCalendar= line.`);
      else if (!fileOk) msgs.push(`OnCalendar must fire daily at ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} (e.g. OnCalendar=*-*-* ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00).`);
      const enab = timerEnabled(post, unit);
      if (!enab) msgs.push(`Timer not enabled (systemctl enable --now ${unit}).`);
      return fileOk && enab ? ok([`${unit} fires daily at ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} and is enabled.`])
        : { functionOk: fileOk, persistOk: fileOk && enab, messages: msgs };
    },
  };
};

const b11: TaskBuilder = (rng: RNG) => {
  const id = rng.name('conn');
  const ip = rng.ipv4();
  const gw = `${ip.split('.').slice(0, 3).join('.')}.254`;
  return {
    id: 'd20q-11',
    title: 'Static IPv4 on an existing connection',
    prompt: `Reconfigure the existing NetworkManager connection "${id}" to use a STATIC IPv4 address ${ip}/24 with gateway ${gw}. The configuration must persist in a keyfile and the connection must still auto-activate after a reboot.`,
    points: 17, domain: 'Networking',
    hints: [],
    solution: `nmcli con mod ${id} ipv4.method manual ipv4.addresses ${ip}/24 ipv4.gateway ${gw} && nmcli con up ${id}`,
    setup: vm => {
      if (!vm.conns[id]) {
        vm.conns[id] = {
          id, iface: 'ens3', type: 'ethernet',
          ipv4: { method: 'auto', dns: [] }, ipv6: { method: 'auto', dns: [] },
          autoconnect: true, active: true,
        };
      }
    },
    check: (pre, post) => {
      const msgs: string[] = [];
      const ipOk = connHasIp(pre, id, ip);
      const autoOk = connAutoconnect(pre, id);
      if (!ipOk) msgs.push(`Connection ${id} does not have ${ip}/24 (nmcli con mod ${id} ipv4.method manual ipv4.addresses ${ip}/24).`);
      if (!autoOk) msgs.push(`${id} must keep autoconnect yes.`);
      const fOk = ipOk && autoOk;
      const pOk = connHasIp(post, id, ip) && connAutoconnect(post, id) && keyfileExists(post, id);
      if (fOk && !pOk) msgs.push('Config not persisted — ensure the keyfile was written (nmcli con up / reload).');
      return fOk && pOk ? ok([`${id} has static ${ip}/24, autoconnects, keyfile on disk.`])
        : { functionOk: fOk, persistOk: pOk, messages: msgs };
    },
  };
};

const b12: TaskBuilder = (rng: RNG) => {
  const host = rng.hostname();
  const ip = rng.ipv4();
  return {
    id: 'd20q-12',
    title: 'Set hostname statically and map it in /etc/hosts',
    prompt: `Change the system's static hostname to ${host} (must survive reboot), and add a line to /etc/hosts mapping the address ${ip} to ${host} without deleting the existing localhost lines.`,
    points: 16, domain: 'Networking',
    hints: [],
    solution: `hostnamectl set-hostname ${host} && echo "${ip} ${host}" >> /etc/hosts`,
    check: (pre, post) => {
      const msgs: string[] = [];
      const hOk = hostnameIs(pre, host);
      const hostsOk = fileHasContent(pre, '/etc/hosts', host) && fileHasContent(pre, '/etc/hosts', ip);
      if (!hOk) msgs.push(`Hostname is not ${host} (hostnamectl set-hostname ${host}).`);
      if (!hostsOk) msgs.push(`/etc/hosts lacks the ${ip} ${host} mapping (append with >>).`);
      const fOk = hOk && hostsOk;
      const pOk = hostnameIs(post, host) && fileHasContent(post, '/etc/hosts', host);
      return fOk && pOk ? ok([`Hostname ${host} set persistently and mapped in /etc/hosts.`])
        : { functionOk: fOk, persistOk: fOk && pOk, messages: msgs };
    },
  };
};

const b13: TaskBuilder = (rng: RNG) => {
  const useService = rng.chance(0.5);
  const svcVal = rng.pick(['https', 'ftp', 'nfs', 'samba', 'mountd', 'rpc-bind']);
  const portVal = `${rng.port()}/tcp`;
  const kind: 'service' | 'port' = useService ? 'service' : 'port';
  const val = useService ? svcVal : portVal;
  const flag = useService ? `--add-service=${svcVal}` : `--add-port=${portVal}`;
  return {
    id: 'd20q-13',
    title: 'Open a firewall service/port permanently',
    prompt: `Allow ${useService ? `the ${svcVal} service` : `TCP port ${portVal.split('/')[0]}`} through the firewall in the default zone — immediately AND after reboot (use the permanent configuration and make it take effect now).`,
    points: 17, domain: 'firewalld',
    hints: [],
    solution: `firewall-cmd --permanent ${flag} && firewall-cmd --reload`,
    check: (pre, post) => {
      const msgs: string[] = [];
      const perm = fwPermanent(pre, kind, val);
      const live = fwRuntime(pre, kind, val);
      if (!perm) msgs.push(`Rule not in the PERMANENT config (firewall-cmd --permanent ${flag}).`);
      else if (!live) msgs.push('Rule not active now — run firewall-cmd --reload after adding it permanently.');
      const fOk = perm && live;
      const pOk = fwPermanent(post, kind, val) && fwRuntime(post, kind, val);
      return fOk && pOk ? ok([`${val} allowed permanently and live in the default zone.`])
        : { functionOk: fOk, persistOk: pOk, messages: msgs };
    },
  };
};

const b14: TaskBuilder = (rng: RNG) => {
  const bool = rng.pick(['httpd_enable_homedirs', 'ftpd_full_access', 'httpd_can_network_connect', 'httpd_can_network_relay']);
  return {
    id: 'd20q-14',
    title: 'Enable an SELinux boolean persistently',
    prompt: `Enable the SELinux boolean "${bool}" so that it stays enabled AFTER a reboot (a runtime-only change is a fail here).`,
    points: 17, domain: 'SELinux',
    hints: [],
    solution: `setsebool -P ${bool} on`,
    check: (pre, post) => {
      const msgs: string[] = [];
      const runtime = pre.selinux.booleans[bool]?.runtime === true;
      if (!runtime) msgs.push(`Boolean ${bool} is not on (setsebool -P ${bool} on).`);
      const perm = seBoolPermanentOn(post, bool);
      if (runtime && !perm) msgs.push('Boolean was set runtime-only — it reverts on reboot. Use -P.');
      return runtime && perm ? ok([`${bool} is on permanently.`])
        : { functionOk: runtime, persistOk: perm, messages: msgs };
    },
  };
};

const b15: TaskBuilder = (rng: RNG) => {
  const dir = `/srv/${rng.pick(['web', 'site', 'content'])}-${rng.int(10, 99)}`;
  const type = 'httpd_sys_content_t';
  return {
    id: 'd20q-15',
    title: 'SELinux file context rule + relabel',
    prompt: `The directory ${dir} (wrongly labeled default_t) will serve web content. Persistently assign the ${type} context to ${dir} AND everything that will ever be created under it (a file-context rule, not just a relabel), then fix the existing labels to match.`,
    points: 17, domain: 'SELinux',
    hints: [],
    solution: `semanage fcontext -a -t ${type} "${dir}(/.*)?" && restorecon -Rv ${dir}`,
    setup: vm => {
      ensureParents(vm, dir + '/index.html');
      vm.files[dir] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755, selinux: 'default_t:s0' };
      vm.files[`${dir}/index.html`] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '<h1>capstone</h1>\n', selinux: 'default_t:s0' };
    },
    check: (pre, post) => {
      const msgs: string[] = [];
      const ruleOk = pre.selinux.fcontextRules.some(r => r.type === type && r.pattern.includes(dir));
      const labelOk = fileCtxIs(pre, dir, type);
      if (!ruleOk) msgs.push(`No persistent fcontext rule for ${dir} (semanage fcontext -a -t ${type} "${dir}(/.*)?").`);
      else if (!labelOk) msgs.push(`Labels not fixed — run restorecon -Rv ${dir}.`);
      const fOk = ruleOk && labelOk;
      const pOk = post.selinux.fcontextRules.some(r => r.type === type && r.pattern.includes(dir)) && fileCtxIs(post, dir, type);
      return fOk && pOk ? ok([`${dir} (and its rule) carry ${type} persistently.`])
        : { functionOk: fOk, persistOk: fOk && pOk, messages: msgs };
    },
  };
};

const b16: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  const min = rng.cronMinute();
  const hr = rng.cronHour();
  const job = '/usr/local/bin/d20-report';
  return {
    id: 'd20q-16',
    title: 'Schedule a cron job for another user',
    prompt: `Schedule the command ${job} to run EVERY DAY at ${String(hr).padStart(2, '0')}:${String(min).padStart(2, '0')} as user "${user}" — via ${user}'s crontab, not root's.`,
    points: 17, domain: 'Scheduling',
    hints: [],
    solution: `(crontab -u ${user} -l 2>/dev/null; echo "${min} ${hr} * * * ${job}") | crontab -u ${user} -`,
    setup: vm => { ensureUser(vm, user, rng.uid()); },
    check: (pre, post) => {
      const msgs: string[] = [];
      const re = new RegExp(`^\\s*${min}\\s+${hr}\\s+\\*\\s+\\*\\s+\\*.*${job}`, 'm');
      const has = crontabHas(pre, user, re);
      if (!has) msgs.push(`${user}'s crontab lacks "${min} ${hr} * * * ${job}" (crontab -u ${user} -e).`);
      const pOk = crontabHas(post, user, re);
      return has && pOk ? ok([`${user}'s crontab runs ${job} daily at ${String(hr).padStart(2, '0')}:${String(min).padStart(2, '0')}.`])
        : { functionOk: has, persistOk: has && pOk, messages: msgs };
    },
  };
};

const b17: TaskBuilder = (rng: RNG) => {
  const min = rng.cronMinute();
  const hr = rng.cronHour();
  const dom = rng.dayOfMonth();
  const job = '/usr/local/bin/d20-cleanup';
  return {
    id: 'd20q-17',
    title: 'Root crontab: monthly maintenance job',
    prompt: `As root, schedule ${job} to run ONCE MONTHLY on day ${dom} of every month at ${String(hr).padStart(2, '0')}:${String(min).padStart(2, '0')} (root's own crontab).`,
    points: 17, domain: 'Scheduling',
    hints: [],
    solution: `(crontab -l 2>/dev/null; echo "${min} ${hr} ${dom} * * ${job}") | crontab -`,
    check: (pre, post) => {
      const msgs: string[] = [];
      const re = new RegExp(`^\\s*${min}\\s+${hr}\\s+${dom}\\s+\\*\\s+\\*.*${job}`, 'm');
      const has = crontabHas(pre, 'root', re);
      if (!has) msgs.push(`root's crontab lacks "${min} ${hr} ${dom} * * ${job}" (crontab -e as root).`);
      const pOk = crontabHas(post, 'root', re);
      return has && pOk ? ok([`Root crontab runs ${job} on day ${dom} at ${String(hr).padStart(2, '0')}:${String(min).padStart(2, '0')}.`])
        : { functionOk: has, persistOk: has && pOk, messages: msgs };
    },
  };
};

const b18: TaskBuilder = (rng: RNG) => {
  const pkg = rng.pick(['rsync', 'bzip2', 'xz', 'dnf-utils', 'samba', 'cifs-utils', 'mod_ssl']);
  return {
    id: 'd20q-18',
    title: 'Install a package with dnf',
    prompt: `Install the package "${pkg}" from the configured repositories so it remains installed after reboot (simply installing it is enough — it must be present at grading time).`,
    points: 17, domain: 'Software management',
    hints: [],
    solution: `dnf install -y ${pkg}`,
    check: (pre, post) => {
      const msgs: string[] = [];
      const inst = pkgInstalled(pre, pkg);
      if (!inst) msgs.push(`Package ${pkg} is not installed (dnf install -y ${pkg}).`);
      const pOk = pkgInstalled(post, pkg);
      return inst && pOk ? ok([`${pkg} is installed.`])
        : { functionOk: inst, persistOk: inst && pOk, messages: msgs };
    },
  };
};

// ---------------- Day export ----------------
const module1: Module = {
  id: 'd20m1',
  title: 'EX200 Mock Exam Briefing',
  slides: [s1, s2],
  examples: [e1],
  labs: [],
  warmups: [
    {
      id: 'd20m1w1', kind: 'build',
      prompt: 'Capstone drill: build the ONE line that prepares /dev/vg_exam/swaplv as swap space and activates it immediately. (Persistence still needs its own /etc/fstab line — this is the runtime half.)',
      tiles: ['mkswap', '/dev/vg_exam/swaplv', '&&', 'swapon', '/dev/vg_exam/swaplv'],
      answer: ['mkswap', '/dev/vg_exam/swaplv', '&&', 'swapon', '/dev/vg_exam/swaplv'],
      distractors: ['mkfs.xfs', 'mount', 'swapoff', '/etc/fstab'],
      explain: '`mkswap` writes the swap signature onto the logical volume and `swapon` activates it right away; `&&` prevents activating a volume that was never formatted. `mkfs.xfs` would destroy the swap signature, and the reboot half of the task still needs `swap` in /etc/fstab.',
    },
    {
      id: 'd20m1w2', kind: 'missing',
      prompt: 'Mock task: add the EXISTING user andrew to the SUPPLEMENTARY group developers without touching his other groups. Complete the command.',
      broken: 'usermod [ ___ ] developers andrew',
      options: ['-aG', '-G', '-g', '-a', '-r'],
      explain: '`-aG` APPENDS andrew to developers while keeping his existing supplementary groups; bare `-G` REPLACES the whole supplementary list — the classic way an examinee accidentally strips `wheel` and locks out sudo. `-g` changes the PRIMARY group instead.',
    },
    {
      id: 'd20m1w3', kind: 'mistake',
      prompt: 'Mock task: grant user dana full sudo rights without a password, the way the grader expects it configured. One of these two commands is the wrong approach — tap it.',
      badCmd: 'echo "dana ALL=(ALL) NOPASSWD: ALL" >> /etc/sudoers\nvisudo -c',
      answerLine: 'echo "dana ALL=(ALL) NOPASSWD: ALL" >> /etc/sudoers',
      explain: 'Editing /etc/sudoers directly is the discouraged path — future package updates can overwrite it and a typo locks out ALL sudo. The exam-safe answer is a drop-in file: `echo "dana ALL=(ALL) NOPASSWD: ALL" > /etc/sudoers.d/dana`, which is parsed automatically and validated by `visudo -c`.',
    },
    {
      id: 'd20m1w4', kind: 'chain',
      prompt: 'Mock task, one line: add a PERMANENT firewalld rule for TCP 3306, make it live on the running system, then confirm the port list — the exact persist-then-verify pattern every mock task is graded on.',
      tiles: ['firewall-cmd', '--permanent', '--add-port=3306/tcp', '&&', 'firewall-cmd', '--reload', '&&', 'firewall-cmd', '--list-ports'],
      answer: ['firewall-cmd', '--permanent', '--add-port=3306/tcp', '&&', 'firewall-cmd', '--reload', '&&', 'firewall-cmd', '--list-ports'],
      distractors: ['--add-service=mysql', '--runtime-to-permanent', '--get-services', '||'],
      explain: '`--permanent` writes to disk (the reboot check), `--reload` makes it live now (the function check), and `--list-ports` proves both. `--add-service=mysql` would open the port via a service definition — fine in production, but the task asked for the PORT. `--runtime-to-permanent` copies runtime rules wholesale instead of adding the one requested.',
    },
  ],
};

export const day20: Day = {
  day: 20,
  title: 'Full EX200 Capstone Exam Simulator (3-Hour Timed Mock)',
  domains: ['Full EX200 domains'],
  modules: [module1],
  builders: [b1, b2, b3, b4, b5, b6, b7, b8, b9, b10, b11, b12, b13, b14, b15, b16, b17, b18],
  quizCount: 18,
};
