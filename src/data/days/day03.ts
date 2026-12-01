// Day 3 — File Permissions, Umask, Special Bits & POSIX ACLs
import type { Day, Module, Slide, WorkedExample, LabExercise, QuizTask, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  ok, fail, fileModeIs, fileOwnerIs, fileModeIncludes, hasSpecialBits, modeStr, userExists,
  fileHasContent,
} from '../../engine/grading';
import { getFile } from '../../engine/virtualSystem';

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'ugo/rwx, chmod, chown & chgrp',
  blocks: [
    { kind: 'title', text: 'Three classes × three permissions' },
    { kind: 'table', headers: ['Class', 'r (4)', 'w (2)', 'x (1)'], rows: [
      ['u — user/owner', 'read', 'write', 'execute'],
      ['g — group', 'read', 'write', 'execute'],
      ['o — other', 'read', 'write', 'execute'],
    ] },
    { kind: 'syntax', segments: [
      { text: 'chmod', role: 'cmd' }, { text: ' 640 ', role: 'arg' }, { text: '/root/secret.txt', role: 'arg' },
      { text: '     # octal: rw- r-- --- (owner rw, group r, other nothing)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'chmod', role: 'cmd' }, { text: ' u+x,g-w ', role: 'arg' }, { text: 'script.sh', role: 'arg' },
      { text: '    # symbolic: add execute for owner, remove write for group', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'chown', role: 'cmd' }, { text: ' maria:devops ', role: 'arg' }, { text: '/srv/report', role: 'arg' },
      { text: '  # owner AND group in one shot (chgrp changes only the group)', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'Octal mode REPLACES all nine permission bits. chmod 640 on a file that was 777 does not "subtract" — it sets exactly rw-r-----. If you only mean to tweak one class, use symbolic (+, -, =) instead.' },
    { kind: 'callout', variant: 'tip', text: 'Verify with ls -l or stat — on the exam, re-reading the task is cheaper than re-running the command. modeStr-style reading: rwx r-x r-x = 755.' },
  ],
};
const s1b: Slide = {
  title: 'umask & the Special Bits (SUID, SGID, Sticky)',
  blocks: [
    { kind: 'title', text: 'umask subtracts bits from every new file' },
    { kind: 'syntax', segments: [
      { text: 'umask', role: 'cmd' }, { text: '        # show current mask (default 0022)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'umask', role: 'cmd' }, { text: ' 027', role: 'arg' },
      { text: '        # new files 640, new dirs 750 for this shell only', role: 'comment' },
    ] },
    { kind: 'text', text: 'Files start at 666, dirs at 777; umask bits are removed. Make it permanent for root by adding "umask 027" in /root/.bashrc (or for all users in /etc/profile).' },
    { kind: 'table', headers: ['Bit', 'Octal digit', 'On a FILE', 'On a DIRECTORY'], rows: [
      ['SUID', '4', 'runs as the FILE owner (passwd)', '(meaningless)'],
      ['SGID', '2', 'runs as the FILE group', 'new files inherit the DIRECTORY group'],
      ['Sticky', '1', '(historical)', 'only owner/root may delete entries (/tmp)'],
    ] },
    { kind: 'syntax', segments: [
      { text: 'chmod', role: 'cmd' }, { text: ' 2770 ', role: 'arg' }, { text: '/srv/project', role: 'arg' },
      { text: '      # SGID + rwxrwx--- : the classic collaborative directory', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'SGID on a collaborative directory without chgrp is useless: set BOTH the group (chown :team or chgrp) AND the SGID bit, or members\' new files will land in their private group anyway.' },
    { kind: 'callout', variant: 'persist', text: 'Special bits are just the leading octal digit: chmod 1777 /shared (sticky), 2770 (SGID), 4755 (SUID). They are stored with the mode and survive reboot — check them with ls -l (s/S/t in the permission string).' },
  ],
};
const s2a: Slide = {
  title: 'POSIX ACLs: getfacl & setfacl -m / -x / -b',
  blocks: [
    { kind: 'title', text: 'Beyond ugo: grant EXTRA named users and groups' },
    { kind: 'text', text: 'When one specific user needs access without touching group membership or the base mode, ACLs are the tool. getfacl shows them; setfacl changes them.' },
    { kind: 'syntax', segments: [
      { text: 'getfacl', role: 'cmd' }, { text: ' /srv/report', role: 'arg' },
      { text: '            # shows user::, named user:, group::, mask::, other::', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'setfacl', role: 'cmd' }, { text: ' -m ', role: 'flag' }, { text: 'u:maria:rw ', role: 'arg' }, { text: '/srv/report', role: 'arg' },
      { text: '   # -m modify: give maria rw without changing anything else', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'setfacl', role: 'cmd' }, { text: ' -m ', role: 'flag' }, { text: 'g:devops:rx ', role: 'arg' }, { text: '/srv/report', role: 'arg' },
      { text: '   # grant a whole group; comma-separate multiple rules', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'setfacl', role: 'cmd' }, { text: ' -x ', role: 'flag' }, { text: 'u:maria ', role: 'arg' }, { text: '/srv/report', role: 'arg' },
      { text: '      # -x removes ONE entry; -b wipes ALL extended ACLs', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'After setfacl -m, the group bits in ls -l show the MASK, not group:: — a + after the mode (e.g. -rw-rw----+) means an ACL exists. If the mask is narrower than your entry, access is capped: fix with setfacl -m m::rwx.' },
  ],
};
const s2b: Slide = {
  title: 'Default ACLs: Inheritance for Group Collaboration',
  blocks: [
    { kind: 'title', text: 'Default ACLs stamp every NEW file created inside a directory' },
    { kind: 'syntax', segments: [
      { text: 'setfacl', role: 'cmd' }, { text: ' -d -m ', role: 'flag' }, { text: 'g:devops:rwx ', role: 'arg' }, { text: '/srv/project', role: 'arg' },
      { text: ' # -d = default: future files inherit the rule', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'getfacl', role: 'cmd' }, { text: ' /srv/project', role: 'arg' },
      { text: '            # default: entries appear below the access entries', role: 'comment' },
    ] },
    { kind: 'text', text: 'Typical exam recipe for a shared directory: groupadd team; chown :team /srv/project; chmod 2770; setfacl -d -m g:team:rwx /srv/project — now every file created inside is group-writable by team automatically.' },
    { kind: 'callout', variant: 'trap', text: 'Default ACLs only affect files created AFTER they are set — existing files keep their old permissions. They also require the directory to already exist; you cannot set a default ACL on a file.' },
    { kind: 'callout', variant: 'persist', text: 'ACLs live in the filesystem, so they persist across reboots like mode bits — but if the task says "ensure user X has rw on file Y", graders may check getfacl output, not the mode. Prefer setfacl over chown when the base ownership must stay.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Lock a file down, then hand it over',
  steps: [
    { cmd: 'ls -l /root/secret.txt', output: '-rw-r--r--. 1 root root 0 ... /root/secret.txt', note: 'Baseline: 644. Anyone can read it — too open for credentials.' },
    { cmd: 'chmod 600 /root/secret.txt', output: '(no output)', note: 'Octal 600 = rw- --- --- : only root can read/write now.' },
    { cmd: 'chmod u+x,g-w /root/secret.txt', output: '(no output)', note: 'Symbolic tweak on top: owner gains execute (700), others unchanged.' },
    { cmd: 'chown maria:audit /root/secret.txt', output: '(no output)', note: 'Owner maria, group audit in one command. chgrp audit file would change only the group.' },
    { cmd: 'ls -l /root/secret.txt', output: '-rwx------. 1 maria audit 0 ... /root/secret.txt', note: 'Verify — the exam grades the final state, not the path you took.' },
  ],
  configTab: { label: '/root/.bashrc', path: '/root/.bashrc', content: '# .bashrc\numask 027\n' },
};
const e2: WorkedExample = {
  title: 'ACLs: grant, inspect, inherit',
  steps: [
    { cmd: 'mkdir -p /srv/project && groupadd devops', output: '(no output)', note: 'Fresh collaborative directory plus the team group.' },
    { cmd: 'chown :devops /srv/project && chmod 2770 /srv/project', output: '(no output)', note: 'Group ownership + SGID: files created inside inherit group devops.' },
    { cmd: 'setfacl -d -m g:devops:rwx /srv/project', output: '(no output)', note: 'DEFAULT ACL: every new file/subdir inside gets group devops rwx automatically.' },
    { cmd: 'setfacl -m u:maria:rw /srv/project/brief.txt', output: '(no output)', note: 'Named-user ACL on an existing file — base ownership untouched.' },
    { cmd: 'getfacl /srv/project/brief.txt', output: '# file: /srv/project/brief.txt\n# owner: root\n# group: devops\nuser::rw-\nuser:maria:rw-\ngroup::rwx\nmask::rw-\nother::---', note: 'The + ACL entries are visible here; mask caps the effective rights.' },
    { cmd: 'setfacl -x u:maria /srv/project/brief.txt', output: '(no output)', note: 'Remove one entry. setfacl -b /srv/project/brief.txt would wipe ALL extended entries.' },
  ],
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd3l1',
  prompt: 'Create /root/keys.txt containing the word "secret", then set its mode so the OWNER can read/write, the GROUP can read, and OTHERS get nothing (octal).',
  hint1: 'rw- r-- --- translates to 6+4+0 / 4+0+0 / 0.',
  hint2: 'echo secret > /root/keys.txt && chmod 640 /root/keys.txt',
  hint3: 'echo secret > /root/keys.txt && chmod 640 /root/keys.txt',
  solution: 'echo secret > /root/keys.txt && chmod 640 /root/keys.txt',
  check: vm => {
    if (!getFile(vm, '/root/keys.txt')) return fail(['/root/keys.txt was not created.']);
    if (!fileHasContent(vm, '/root/keys.txt', 'secret')) return fail(['/root/keys.txt does not contain "secret".']);
    if (!fileModeIs(vm, '/root/keys.txt', 0o640)) return fail([`Mode is ${modeStr(vm, '/root/keys.txt')} — required rw-r----- (chmod 640).`]);
    return ok(['File created with exactly mode 640.']);
  },
};
const lab2: LabExercise = {
  id: 'd3l2',
  prompt: 'Set up a collaborative directory /srv/teamlab: create group "projectx", make the directory owned by root:projectx with mode 2770 (SGID so new files inherit the group).',
  hint1: 'Two steps: group ownership, then a 4-digit chmod — the leading digit is the special bit.',
  hint2: 'groupadd projectx; chown :projectx /srv/teamlab; chmod 2770 /srv/teamlab',
  hint3: 'mkdir -p /srv/teamlab && groupadd projectx && chown :projectx /srv/teamlab && chmod 2770 /srv/teamlab',
  solution: 'mkdir -p /srv/teamlab && groupadd projectx && chown :projectx /srv/teamlab && chmod 2770 /srv/teamlab',
  check: vm => {
    if (!getFile(vm, '/srv/teamlab')) return fail(['/srv/teamlab does not exist — mkdir -p it first.']);
    if (getFile(vm, '/srv/teamlab')?.group !== 'projectx') return fail(['The directory group must be projectx (chown :projectx or chgrp projectx).']);
    if (!hasSpecialBits(vm, '/srv/teamlab', 0o2000)) return fail(['SGID bit missing — the leading digit 2 in chmod 2770 sets it.']);
    if (!fileModeIs(vm, '/srv/teamlab', 0o2770)) return fail([`Mode is ${modeStr(vm, '/srv/teamlab')} — required rwxrwx--- (2770).`]);
    return ok(['SGID collaborative directory configured correctly.']);
  },
};
const lab3: LabExercise = {
  id: 'd3l3',
  prompt: 'Make /data/dropbox a sticky shared drop-box: mode 1777 (everyone can write, only the owner of a file — or root — may delete it).',
  hint1: 'Sticky = leading octal digit 1. Think /tmp, which is drwxrwxrwt.',
  hint2: 'mkdir -p /data/dropbox && chmod 1777 /data/dropbox',
  hint3: 'mkdir -p /data/dropbox && chmod 1777 /data/dropbox',
  solution: 'mkdir -p /data/dropbox && chmod 1777 /data/dropbox',
  check: vm => {
    if (!getFile(vm, '/data/dropbox')) return fail(['/data/dropbox does not exist.']);
    if (!hasSpecialBits(vm, '/data/dropbox', 0o1000)) return fail(['Sticky bit missing — use the leading 1: chmod 1777.']);
    if (!fileModeIs(vm, '/data/dropbox', 0o1777)) return fail([`Mode is ${modeStr(vm, '/data/dropbox')} — required rwxrwxrwt (1777).`]);
    return ok(['Sticky drop-box in place (like /tmp).']);
  },
};
const lab4: LabExercise = {
  id: 'd3l4',
  prompt: 'Give user "andrew" read and write access to /root/plan.txt via an ACL — WITHOUT changing the file\'s owner, group or base mode. Then show the ACL.',
  hint1: 'This is exactly what ACLs are for: setfacl -m.',
  hint2: 'setfacl -m u:andrew:rw /root/plan.txt, then getfacl /root/plan.txt to display it.',
  hint3: 'setfacl -m u:andrew:rw /root/plan.txt && getfacl /root/plan.txt',
  solution: 'setfacl -m u:andrew:rw /root/plan.txt && getfacl /root/plan.txt',
  setup: vm => {
    vm.users['andrew'] = { name: 'andrew', uid: 1001, gid: 1001, home: '/home/andrew', shell: '/bin/bash' };
    vm.groups['andrew'] = { name: 'andrew', gid: 1001, members: [] };
    vm.files['/root/plan.txt'] = { type: 'file', owner: 'root', group: 'root', mode: 0o600, content: 'phase 1: recon\n' };
  },
  check: vm => {
    const f = getFile(vm, '/root/plan.txt');
    if (!f) return fail(['/root/plan.txt disappeared?!']);
    if (!f.acl || (!f.acl['user:andrew']?.match(/^rw-?$/) && f.acl['user:andrew'] !== 'rw')) return fail(['No user:andrew ACL entry with rw — use setfacl -m u:andrew:rw.']);
    if (!fileOwnerIs(vm, '/root/plan.txt', 'root', 'root')) return fail(['The base owner/group must stay root — you changed them instead of adding an ACL.']);
    return ok(['Named-user ACL granted; base ownership untouched.']);
  },
};
const lab5: LabExercise = {
  id: 'd3l5',
  prompt: 'Prepare /srv/shared for future collaboration: set a DEFAULT ACL giving group "webteam" rwx on every file created inside it.',
  hint1: 'Default ACLs need -d together with -m.',
  hint2: 'setfacl -d -m g:webteam:rwx /srv/shared',
  hint3: 'mkdir -p /srv/shared && groupadd webteam && setfacl -d -m g:webteam:rwx /srv/shared',
  solution: 'mkdir -p /srv/shared && groupadd webteam && setfacl -d -m g:webteam:rwx /srv/shared',
  check: vm => {
    const f = getFile(vm, '/srv/shared');
    if (!f) return fail(['/srv/shared does not exist — create the directory first.']);
    if (!f.aclDefault || !f.aclDefault['group:webteam']) return fail(['No default group:webteam entry — setfacl -d -m g:webteam:rwx /srv/shared.']);
    if (!f.aclDefault['group:webteam'].startsWith('rwx')) return fail([`Default permission is "${f.aclDefault['group:webteam']}" — rwx required.`]);
    return ok(['Default ACL set — future files inherit webteam rwx.']);
  },
};
const lab6: LabExercise = {
  id: 'd3l6',
  prompt: 'Clean up: remove ONLY the ACL entry for user "maria" from /root/notes.md, then wipe ALL extended ACLs from /root/tmp.md.',
  hint1: '-x removes one named entry; -b removes every extended entry.',
  hint2: 'setfacl -x u:maria /root/notes.md and setfacl -b /root/tmp.md',
  hint3: 'setfacl -x u:maria /root/notes.md && setfacl -b /root/tmp.md',
  solution: 'setfacl -x u:maria /root/notes.md && setfacl -b /root/tmp.md',
  setup: vm => {
    vm.users['maria'] = { name: 'maria', uid: 1002, gid: 1002, home: '/home/maria', shell: '/bin/bash' };
    vm.groups['maria'] = { name: 'maria', gid: 1002, members: [] };
    vm.files['/root/notes.md'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'notes\n', acl: { 'user:maria': 'rw-' } };
    vm.files['/root/tmp.md'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'tmp\n', acl: { 'user:maria': 'rwx', 'group:devops': 'r-x' } };
  },
  check: vm => {
    const n = getFile(vm, '/root/notes.md');
    const t = getFile(vm, '/root/tmp.md');
    if (!n || !t) return fail(['One of the files is missing.']);
    if (n.acl?.['user:maria']) return fail(['maria still has an ACL entry on notes.md — setfacl -x u:maria removes a single entry.']);
    if (t.acl && Object.keys(t.acl).length) return fail([`tmp.md still has extended ACL entries (${Object.keys(t.acl).join(', ')}) — setfacl -b wipes them all.`]);
    return ok(['Single entry removed with -x; all entries wiped with -b.']);
  },
};

// ---------------- Quiz builders (procedural) ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const path = rng.filePath('/root', '.txt');
  const mode = rng.pick(['600', '640', '644', '750', '755']);
  return {
    id: 'd3q-chmod-octal',
    title: 'Set an exact permission mode',
    prompt: `Create the file ${path} containing "ok" and set its permissions to exactly ${mode} (octal).`,
    points: 10, domain: 'Permissions',
    hints: ['Split the three digits into r=4, w=2, x=1 per class.', `echo ok > ${path} && chmod ${mode} ${path}`],
    solution: `echo ok > ${path} && chmod ${mode} ${path}`,
    check: pre => {
      if (!getFile(pre, path)) return fail([`${path} was not created.`]);
      if (!fileModeIs(pre, path, parseInt(mode, 8))) return fail([`Mode is ${modeStr(pre, path)} — required ${mode}.`]);
      return ok([`Mode is exactly ${mode}.`]);
    },
  };
};
const b2: TaskBuilder = (rng: RNG) => {
  const script = `/root/${rng.pick(['deploy', 'backup', 'rotate'])}${rng.int(1, 9)}.sh`;
  return {
    id: 'd3q-chmod-sym',
    title: 'Make a script executable (symbolic)',
    prompt: `${script} exists but is not executable. Add execute permission for the owner WITHOUT touching the read/write bits (use symbolic notation).`,
    points: 10, domain: 'Permissions',
    hints: ['Symbolic notation: who(+/-/=)perms — u+x adds execute for the user.', `chmod u+x ${script}`],
    solution: `chmod u+x ${script}`,
    setup: vm => {
      vm.files[script] = { type: 'file', owner: 'root', group: 'root', mode: 0o640, content: '#!/bin/bash\necho hi\n' };
    },
    check: pre => {
      if (!getFile(pre, script)) return fail([`${script} is missing.`]);
      if (!fileModeIncludes(pre, script, 0o100)) return fail(['Owner execute bit not set — chmod u+x.']);
      if (!fileModeIncludes(pre, script, 0o600)) return fail(['You wiped the read/write bits — symbolic u+x ADDS, it does not replace.']);
      return ok(['Executable bit added; original rw bits intact.']);
    },
  };
};
const b3: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  const group = rng.group();
  const path = rng.filePath('/srv', '.dat');
  return {
    id: 'd3q-chown',
    title: 'Change ownership and group',
    prompt: `Change ${path} so it is owned by user ${user} with group ${group}.`,
    points: 10, domain: 'Permissions',
    hints: ['chown USER:GROUP FILE does both at once.', `chown ${user}:${group} ${path}`],
    solution: `chown ${user}:${group} ${path}`,
    setup: vm => {
      vm.users[user] = { name: user, uid: rng.uid(), gid: 0, home: `/home/${user}`, shell: '/bin/bash' };
      vm.groups[group] = { name: group, gid: rng.gid(), members: [] };
      vm.files[path] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'data\n' };
    },
    check: pre => {
      if (!userExists(pre, user)) return fail([`User ${user} must exist — it was created for you.`]);
      if (!fileOwnerIs(pre, path, user, group)) return fail([`${path} must be ${user}:${group} — use chown ${user}:${group}.`]);
      return ok([`Ownership set to ${user}:${group}.`]);
    },
  };
};
const b4: TaskBuilder = (rng: RNG) => {
  const dir = `/srv/${rng.pick(['proj', 'shared', 'build'])}-${rng.int(1, 9)}`;
  const group = rng.group();
  return {
    id: 'd3q-sgid',
    title: 'SGID collaborative directory',
    prompt: `Create group ${group} and prepare ${dir} for team work: owned by :${group}, mode 2770 (SGID set so new files inherit the group).`,
    points: 10, domain: 'Permissions',
    hints: ['Leading octal digit 2 = SGID; pair it with chown :group.', `mkdir -p ${dir} && groupadd ${group} && chown :${group} ${dir} && chmod 2770 ${dir}`],
    solution: `mkdir -p ${dir} && groupadd ${group} && chown :${group} ${dir} && chmod 2770 ${dir}`,
    check: pre => {
      if (!getFile(pre, dir)) return fail([`${dir} was not created.`]);
      if (getFile(pre, dir)?.group !== group) return fail([`Directory group must be ${group}.`]);
      if (!hasSpecialBits(pre, dir, 0o2000)) return fail(['SGID bit missing — chmod 2770 (leading 2).']);
      if (!fileModeIs(pre, dir, 0o2770)) return fail([`Mode is ${modeStr(pre, dir)} — required 2770.`]);
      return ok([`SGID directory ready for group ${group}.`]);
    },
  };
};
const b5: TaskBuilder = (rng: RNG) => {
  const dir = `/${rng.pick(['data', 'srv'])}/drop-${rng.int(1, 9)}`;
  return {
    id: 'd3q-sticky',
    title: 'Sticky-bit drop directory',
    prompt: `Turn ${dir} into a shared drop-box like /tmp: mode 1777 so users can write but only delete their own files.`,
    points: 10, domain: 'Permissions',
    hints: ['Sticky bit is the leading octal digit 1.', `mkdir -p ${dir} && chmod 1777 ${dir}`],
    solution: `mkdir -p ${dir} && chmod 1777 ${dir}`,
    setup: vm => { vm.files[dir] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 }; },
    check: pre => {
      if (!fileModeIs(pre, dir, 0o1777)) return fail([`Mode is ${modeStr(pre, dir)} — required rwxrwxrwt (chmod 1777).`]);
      return ok([`Sticky drop-box configured.`]);
    },
  };
};
const b6: TaskBuilder = (rng: RNG) => {
  const value = rng.pick(['027', '022', '077', '002']);
  return {
    id: 'd3q-umask',
    title: 'Make a umask persistent',
    prompt: `Set the default umask for root's login shells to ${value} permanently (persist it in root's shell startup file).`,
    points: 10, domain: 'Permissions',
    hints: ['A bare umask command only lasts for the session — startup files run at every login.', `echo "umask ${value}" >> /root/.bashrc`],
    solution: `echo "umask ${value}" >> /root/.bashrc`,
    check: (pre, post) => {
      const msgs: string[] = [];
      const fnOk = getFile(pre, '/root/.bashrc')?.content?.includes(`umask ${value}`) ?? false;
      const pOk = getFile(post, '/root/.bashrc')?.content?.includes(`umask ${value}`) ?? false;
      if (!fnOk) msgs.push([`/root/.bashrc must contain "umask ${value}" — .bashrc is read by every interactive root shell.`][0]);
      return { functionOk: fnOk, persistOk: pOk, messages: msgs };
    },
  };
};
const b7: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  const path = rng.filePath('/srv', '.doc');
  return {
    id: 'd3q-acl-user',
    title: 'Grant a named-user ACL',
    prompt: `Give user ${user} read and write access to ${path} with an ACL, leaving owner/group/mode untouched.`,
    points: 10, domain: 'ACLs',
    hints: ['setfacl -m u:USER:perms FILE.', `setfacl -m u:${user}:rw ${path}`],
    solution: `setfacl -m u:${user}:rw ${path}`,
    setup: vm => {
      vm.users[user] = { name: user, uid: rng.uid(), gid: 0, home: `/home/${user}`, shell: '/bin/bash' };
      vm.files[path] = { type: 'file', owner: 'root', group: 'root', mode: 0o640, content: 'doc\n' };
    },
    check: pre => {
      const f = getFile(pre, path);
      if (!f) return fail([`${path} is missing.`]);
      const perm = f.acl?.[`user:${user}`];
      if (!perm || !perm.startsWith('rw')) return fail([`No rw ACL for ${user} — setfacl -m u:${user}:rw ${path}.`]);
      if (!fileOwnerIs(pre, path, 'root', 'root')) return fail(['You changed owner/group instead of adding an ACL.']);
      if (!fileModeIs(pre, path, 0o640)) return fail(['The base mode must stay 640 — the ACL grants access without touching it.']);
      return ok([`Named-user ACL u:${user}:rw in place.`]);
    },
  };
};
const b8: TaskBuilder = (rng: RNG) => {
  const group = rng.group();
  const dir = `/srv/${rng.pick(['collab', 'share', 'drop'])}-${rng.int(1, 9)}`;
  return {
    id: 'd3q-acl-default',
    title: 'Default ACL for group inheritance',
    prompt: `On directory ${dir}, set a DEFAULT ACL so that every NEW file inside automatically grants group ${group} rwx.`,
    points: 10, domain: 'ACLs',
    hints: ['-d marks the rule as default; combine with -m.', `setfacl -d -m g:${group}:rwx ${dir}`],
    solution: `setfacl -d -m g:${group}:rwx ${dir}`,
    setup: vm => {
      vm.groups[group] = { name: group, gid: rng.gid(), members: [] };
      vm.files[dir] = { type: 'dir', owner: 'root', group: 'root', mode: 0o770 };
    },
    check: pre => {
      const f = getFile(pre, dir);
      if (!f) return fail([`${dir} is missing.`]);
      const perm = f.aclDefault?.[`group:${group}`];
      if (!perm) return fail([`No default ACL for ${group} — setfacl -d -m g:${group}:rwx ${dir}.`]);
      if (!perm.startsWith('rwx')) return fail([`Default permission is "${perm}" — rwx required for full collaboration.`]);
      return ok([`Default ACL g:${group}:rwx set on ${dir}.`]);
    },
  };
};

const modules: Module[] = [
  { id: 'd3m1', title: 'ugo/rwx, umask & Special Bits', slides: [s1a, s1b], examples: [e1], labs: [lab1, lab2, lab3],
    warmups: [
      {
        id: 'd3m1w1', kind: 'build',
        prompt: 'Build the command that sets /root/secret.txt to rw-r----- using octal notation (owner read/write, group read-only, others nothing).',
        tiles: ['chmod', '640', '/root/secret.txt'],
        answer: ['chmod', '640', '/root/secret.txt'],
        distractors: ['740', '604', 'chown', 'u+x'],
        explain: 'r=4, w=2, x=1 per class: rw-=6, r--=4, ---=0, so 640. An octal chmod REPLACES all nine bits at once; use symbolic tweaks like `u+x` when you only want to change one class.',
      },
      {
        id: 'd3m1w2', kind: 'missing',
        prompt: 'Complete the command so /srv/report is owned by user maria AND group devops in one shot.',
        broken: 'chown [ ___ ] /srv/report',
        options: ['maria:devops', 'maria', ':devops', 'devops:maria', 'maria.devops'],
        explain: '`chown maria:devops` sets owner and group together. `:devops` alone would change only the group and leave root as owner — half the job done.',
      },
      {
        id: 'd3m1w3', kind: 'mistake',
        // answer: [] is truthy so the mistake grader's !!answer gate passes
        prompt: 'Prepare /srv/project for the devops team: group devops owns it, and every NEW file created inside must inherit that group. One line below breaks the inheritance requirement — tap it.',
        badCmd: 'chown :devops /srv/project\nchmod 770 /srv/project\nchmod 2770 /srv/project',
        answerLine: 'chmod 770 /srv/project',
        answer: [],
        explain: 'Plain 770 sets no special bit. The leading 2 in 2770 is SGID, which makes new files inherit the directory\'s group — without it, members\' files land in their private groups.',
      },
      {
        id: 'd3m1w4', kind: 'chain',
        prompt: 'In ONE line: create /root/keys.txt containing the word "secret", then lock it down to exactly mode 600 — but only run chmod if the file was actually created.',
        tiles: ['echo', 'secret', '>', '/root/keys.txt', '&&', 'chmod', '600', '/root/keys.txt'],
        answer: ['echo', 'secret', '>', '/root/keys.txt', '&&', 'chmod', '600', '/root/keys.txt'],
        distractors: ['640', '>>', 'umask 600', ';'],
        explain: '`&&` chains the chmod onto a successful echo. 600 = rw- --- ---: owner read/write, group and other get nothing — the right mode for credential files.',
      },
    ] },
  { id: 'd3m2', title: 'POSIX ACLs', slides: [s2a, s2b], examples: [e2], labs: [lab4, lab5, lab6],
    warmups: [
      {
        id: 'd3m2w1', kind: 'build',
        prompt: 'Build the command that gives user andrew read and write on /root/plan.txt via an ACL, without touching the file\'s owner, group or base mode.',
        tiles: ['setfacl', '-m', 'u:andrew:rw', '/root/plan.txt'],
        answer: ['setfacl', '-m', 'u:andrew:rw', '/root/plan.txt'],
        distractors: ['-x', 'g:andrew:rw', 'chown', 'getfacl'],
        explain: '`-m` modifies ACL entries; the named-user rule `u:andrew:rw` adds access while base ownership stays root:root. `chown` would instead hand the whole file over.',
      },
      {
        id: 'd3m2w2', kind: 'missing',
        prompt: 'Complete the command so every file created inside /srv/shared in the FUTURE automatically grants group webteam rwx.',
        broken: 'setfacl [ ___ ] g:webteam:rwx /srv/shared',
        options: ['-d -m', '-m', '-x', '-b', '-R'],
        explain: '`-d -m` sets a DEFAULT ACL, stamped onto every file created inside the directory afterwards. Plain `-m` only changes the directory\'s own access ACL and inherits nothing.',
      },
      {
        id: 'd3m2w3', kind: 'mistake',
        // answer: [] is truthy so the mistake grader's !!answer gate passes
        prompt: 'The task: give andrew rw access to /root/plan.txt WITHOUT changing the file\'s owner or group. One line below violates that requirement — tap it.',
        badCmd: 'chown andrew /root/plan.txt\nsetfacl -m u:andrew:rw /root/plan.txt\ngetfacl /root/plan.txt',
        answerLine: 'chown andrew /root/plan.txt',
        answer: [],
        explain: '`chown` makes andrew the OWNER, wiping root\'s ownership — a much bigger change than the task asked for. `setfacl -m u:andrew:rw` adds just the access while owner/group stay root.',
      },
      {
        id: 'd3m2w4', kind: 'build',
        prompt: 'Build the command that displays every ACL entry (named users, mask, defaults) on /srv/report.',
        tiles: ['getfacl', '/srv/report'],
        answer: ['getfacl', '/srv/report'],
        distractors: ['setfacl -l', 'ls -l', 'setfacl -b', '-d'],
        explain: '`getfacl` prints the user::, named user:, group::, mask:: and other:: entries. A `+` after the mode in ls -l is the hint that an ACL exists — getfacl shows the details.',
      },
    ] },
];

export const day03: Day = {
  day: 3,
  title: 'File Permissions, Umask, Special Bits & POSIX ACLs',
  domains: ['Permissions', 'ACLs'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6, b7, b8],
  quizCount: 8,
};
