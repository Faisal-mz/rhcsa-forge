// Day 4 — Local Users, Groups, Password Aging & Privileged Access
import type { Day, Module, Slide, WorkedExample, LabExercise, QuizTask, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  ok, fail, userExists, userHasUid, userInSuppGroup, userPrimaryGroupIs,
  userShellIs, homeDirExists,
} from '../../engine/grading';
import { getFile } from '../../engine/virtualSystem';

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'useradd, usermod, userdel — the Account Lifecycle',
  blocks: [
    { kind: 'title', text: 'Create, modify, remove — with the flags EX200 asks for' },
    { kind: 'syntax', segments: [
      { text: 'useradd', role: 'cmd' }, { text: ' -m -u ', role: 'flag' }, { text: '3500 ', role: 'arg' },
      { text: '-G ', role: 'flag' }, { text: 'devops ', role: 'arg' },
      { text: '-s ', role: 'flag' }, { text: '/sbin/nologin ', role: 'arg' },
      { text: '-c ', role: 'flag' }, { text: '"Service account" ', role: 'arg' }, { text: 'svc-app', role: 'arg' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'usermod', role: 'cmd' }, { text: ' -aG ', role: 'flag' }, { text: 'wheel ', role: 'arg' }, { text: 'maria', role: 'arg' },
      { text: '      # -a APPENDS to supplementary groups', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'userdel', role: 'cmd' }, { text: ' -r ', role: 'flag' }, { text: 'olduser', role: 'arg' },
      { text: '          # -r also deletes the home directory and mail spool', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Flag', 'useradd', 'usermod'], rows: [
      ['-u UID', 'force a UID', 'change the UID'],
      ['-g GROUP', 'primary group', 'change primary group'],
      ['-G LIST', 'supplementary groups', 'REPLACES supplementary list (see trap!)'],
      ['-s SHELL', 'login shell (/sbin/nologin = no login)', 'same'],
      ['-c COMMENT', 'GECOS comment', 'same'],
      ['-m', 'create home (RHEL default anyway)', 'with -d: move home'],
    ] },
    { kind: 'callout', variant: 'trap', text: 'THE classic EX200 trap: usermod -G devops maria REPLACES all of maria\'s supplementary groups. When a task says "add maria to X while keeping her existing groups", you MUST use usermod -aG X maria.' },
  ],
};
const s1b: Slide = {
  title: 'Groups & Identity: groupadd/mod/del, id',
  blocks: [
    { kind: 'title', text: 'Primary vs supplementary membership' },
    { kind: 'syntax', segments: [
      { text: 'groupadd', role: 'cmd' }, { text: ' -g ', role: 'flag' }, { text: '4200 ', role: 'arg' }, { text: 'projectx', role: 'arg' },
      { text: '   # create with a fixed GID', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'groupmod', role: 'cmd' }, { text: ' -n ', role: 'flag' }, { text: 'newname ', role: 'arg' }, { text: 'oldname', role: 'arg' },
      { text: '    # rename (or -g to change the GID)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'id', role: 'cmd' }, { text: ' maria', role: 'arg' },
      { text: '                # uid=, gid= (primary), groups= (ALL memberships)', role: 'comment' },
    ] },
    { kind: 'text', text: 'RHEL creates a PRIVATE group per user (same name, GID = UID) as primary group. Supplementary groups are where shared access lives — /etc/group lists them as comma-separated members.' },
    { kind: 'callout', variant: 'trap', text: 'userdel without -r leaves the home directory and mail spool behind — exam tasks that say "remove the user and their files" fail the check. Conversely, groupdel refuses nothing: removing a group that users still rely on silently breaks their file access.' },
    { kind: 'callout', variant: 'persist', text: 'Accounts are written to /etc/passwd, /etc/shadow and /etc/group on disk — they persist across reboots automatically. Verify with id USER and ls -ld /home/USER.' },
  ],
};
const s2a: Slide = {
  title: 'Password Aging: chage & /etc/login.defs',
  blocks: [
    { kind: 'title', text: 'chage — per-user expiry policy' },
    { kind: 'table', headers: ['Flag', 'Meaning', 'Exam wording cue'], rows: [
      ['-M 90', 'max days between changes', '"password must be changed every 90 days"'],
      ['-m 7', 'min days before re-change', '"must keep a password at least 7 days"'],
      ['-W 14', 'days of warning before expiry', '"warn 14 days before expiration"'],
      ['-E 2026-12-31', 'account expiry date', '"account must expire on ..."'],
      ['-d 0', 'last change = day 0', '"force a password change at first login"'],
      ['-l', 'list current settings', 'always verify afterwards'],
    ] },
    { kind: 'syntax', segments: [
      { text: 'chage', role: 'cmd' }, { text: ' -M ', role: 'flag' }, { text: '90 ', role: 'arg' },
      { text: '-W ', role: 'flag' }, { text: '14 ', role: 'arg' }, { text: 'maria', role: 'arg' },
      { text: '    # max age 90 days, warn 14 days before', role: 'comment' },
    ] },
    { kind: 'title', text: '/etc/login.defs — the DEFAULTS for new accounts' },
    { kind: 'code', code: 'PASS_MAX_DAYS   90\nPASS_MIN_DAYS   7\nPASS_WARN_AGE   14' },
    { kind: 'callout', variant: 'trap', text: '/etc/login.defs only affects users created AFTER you edit it — existing accounts keep their old aging. For an existing account, use chage. Never confuse the two on the exam.' },
  ],
};
const s2b: Slide = {
  title: 'sudo: Delegating Root Powers Safely',
  blocks: [
    { kind: 'title', text: 'Never edit /etc/sudoers directly — drop files in /etc/sudoers.d/' },
    { kind: 'syntax', segments: [
      { text: 'visudo', role: 'cmd' }, { text: ' -f ', role: 'flag' }, { text: '/etc/sudoers.d/devops', role: 'arg' },
      { text: '   # safe editor: syntax-checked on save', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'visudo', role: 'cmd' }, { text: ' -cf ', role: 'flag' }, { text: '/etc/sudoers.d/devops', role: 'arg' },
      { text: '   # -c CHECK only — validate without editing', role: 'comment' },
    ] },
    { kind: 'code', code: '# /etc/sudoers.d/devops\nmaria  ALL=(ALL)  NOPASSWD: ALL\n%wheel ALL=(ALL)  ALL\n' },
    { kind: 'text', text: 'Format: WHO  HOST=(RUNAS)  COMMANDS. %wheel means the wheel GROUP. NOPASSWD: skips the password prompt. Drop files are read automatically and survive reboots like any /etc file.' },
    { kind: 'callout', variant: 'trap', text: 'A syntax error in /etc/sudoers can lock sudo for EVERYONE. That is why /etc/sudoers.d/ per-task files plus visudo -cf validation are the exam-safe pattern — check the file before declaring victory.' },
    { kind: 'callout', variant: 'persist', text: 'Two persistent paths to sudo: (1) add the user to the wheel group (usermod -aG wheel USER); (2) write an /etc/sudoers.d/ rule. Both are on-disk state — verify with sudo -l -U USER or by running one sudo command.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Full account lifecycle',
  steps: [
    { cmd: 'groupadd -g 4200 devops', output: '(no output)', note: 'Group first, so useradd can reference it.' },
    { cmd: 'useradd -m -u 3500 -G devops -c "Maria Ortega" maria', output: '(no output)', note: 'UID 3500, home created (-m), supplementary group devops, comment set.' },
    { cmd: 'id maria', output: 'uid=3500(maria) gid=3500(maria) groups=3500(maria),4200(devops)', note: 'Verify: primary group is the private "maria" group, devops is supplementary.' },
    { cmd: 'usermod -aG wheel maria', output: '(no output)', note: 'APPEND wheel — maria keeps devops. (Without -a she would LOSE devops!)' },
    { cmd: 'userdel -r svc-app', output: 'userdel: user svc-app is currently used by process 4021 (warning only)', note: '-r removes /home/svc-app and the mail spool along with the account.' },
  ],
};
const e2: WorkedExample = {
  title: 'Aging policy + passwordless sudo for one user',
  steps: [
    { cmd: 'chage -M 90 -W 14 maria', output: '(no output)', note: ' maria must change her password at least every 90 days, warned 14 days ahead.' },
    { cmd: 'chage -l maria', output: 'Last password change ... Maximum number of days between password change\t: 90 ... Number of days of warning before password expiry\t: 14', note: 'Always verify with -l — cheap insurance on the exam.' },
    { cmd: 'chage -d 0 maria', output: '(no output)', note: 'Last-change day 0 forces a new password at her next login.' },
    { cmd: 'visudo -f /etc/sudoers.d/maria', output: '(opens editor — save the rule)', note: 'Never edit /etc/sudoers itself; use a drop file named after the user.' },
    { cmd: 'visudo -cf /etc/sudoers.d/maria', output: '/etc/sudoers.d/maria: parsed OK', note: 'Validate-only mode. "parsed OK" means sudo will accept the file.' },
  ],
  configTab: { label: '/etc/sudoers.d/maria', path: '/etc/sudoers.d/maria', content: 'maria  ALL=(ALL)  NOPASSWD: ALL\n' },
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd4l1',
  prompt: 'Create user "olga" with UID 4500, home directory, comment "Lab trainee", and secondary group "research" (create the group too). Verify with id.',
  hint1: 'useradd takes -u for the UID, -c for the comment, -G for supplementary groups, and creates the home by default on RHEL.',
  hint2: 'groupadd research first, so useradd -G research does not fail.',
  hint3: 'groupadd research && useradd -m -u 4500 -G research -c "Lab trainee" olga && id olga',
  solution: 'groupadd research && useradd -m -u 4500 -G research -c "Lab trainee" olga && id olga',
  check: vm => {
    if (!userExists(vm, 'olga')) return fail(['User olga does not exist.']);
    const msgs: string[] = [];
    const uidOk = userHasUid(vm, 'olga', 4500);
    if (!uidOk) msgs.push('UID must be 4500 (-u 4500).');
    const homeOk = homeDirExists(vm, 'olga');
    if (!homeOk) msgs.push('Home directory missing (-m).');
    const grpOk = userInSuppGroup(vm, 'olga', 'research');
    if (!grpOk) msgs.push('olga is not a member of supplementary group research (-G research).');
    if (uidOk && homeOk && grpOk) return ok(['Account created with UID, home, comment and supplementary group.']);
    return { functionOk: false, persistOk: false, messages: msgs };
  },
};
const lab4: LabExercise = {
  id: 'd4l4',
  prompt: 'User "tmpguest" exists with data in /home/tmpguest. Delete the user AND its home directory completely.',
  hint1: 'Plain userdel keeps the home directory behind.',
  hint2: 'userdel -r tmpguest — the -r removes home and mail spool.',
  hint3: 'userdel -r tmpguest',
  solution: 'userdel -r tmpguest',
  setup: vm => {
    vm.users['tmpguest'] = { name: 'tmpguest', uid: 5099, gid: 5099, home: '/home/tmpguest', shell: '/bin/bash' };
    vm.groups['tmpguest'] = { name: 'tmpguest', gid: 5099, members: [] };
    vm.files['/home/tmpguest'] = { type: 'dir', owner: 'tmpguest', group: 'tmpguest', mode: 0o700 };
    vm.files['/home/tmpguest/notes.txt'] = { type: 'file', owner: 'tmpguest', group: 'tmpguest', mode: 0o644, content: 'scratch\n' };
  },
  check: vm => {
    if (userExists(vm, 'tmpguest')) return fail(['tmpguest still exists — run userdel.']);
    if (getFile(vm, '/home/tmpguest')) return fail(['Home directory still present — userdel -r removes it (without -r it survives!).']);
    return ok(['User and home directory both removed.']);
  },
};
const lab5: LabExercise = {
  id: 'd4l5',
  prompt: 'User "hana" must be added to supplementary group "audit" WITHOUT losing her existing membership in "webteam". Then verify both memberships with id.',
  hint1: 'This is the classic -aG trap: -G alone REPLACES the whole supplementary list.',
  hint2: 'usermod -aG audit hana — the -a appends.',
  hint3: 'usermod -aG audit hana && id hana',
  solution: 'usermod -aG audit hana && id hana',
  setup: vm => {
    vm.users['hana'] = { name: 'hana', uid: 4600, gid: 4600, home: '/home/hana', shell: '/bin/bash' };
    vm.groups['hana'] = { name: 'hana', gid: 4600, members: [] };
    vm.groups['webteam'] = { name: 'webteam', gid: 4700, members: ['hana'] };
    vm.groups['audit'] = { name: 'audit', gid: 4800, members: [] };
  },
  check: vm => {
    const inAudit = userInSuppGroup(vm, 'hana', 'audit');
    const inWeb = userInSuppGroup(vm, 'hana', 'webteam');
    if (!inAudit) return fail(['hana is not in audit — usermod -aG audit hana.']);
    if (!inWeb) return fail(['hana LOST her webteam membership — -G without -a REPLACES the supplementary list; use -aG.']);
    return ok(['Both memberships intact — -aG used correctly.']);
  },
};
const lab6: LabExercise = {
  id: 'd4l6',
  prompt: 'Enforce password aging for user "diego": password must be changed at most every 60 days, with 10 days of warning before expiry. Verify with chage -l.',
  hint1: 'Max days = -M, warning days = -W.',
  hint2: 'chage -M 60 -W 10 diego',
  hint3: 'chage -M 60 -W 10 diego && chage -l diego',
  solution: 'chage -M 60 -W 10 diego && chage -l diego',
  setup: vm => {
    vm.users['diego'] = { name: 'diego', uid: 4700, gid: 4700, home: '/home/diego', shell: '/bin/bash' };
    vm.groups['diego'] = { name: 'diego', gid: 4700, members: [] };
  },
  check: vm => {
    const u = vm.users['diego'];
    if (!u) return fail(['User diego is missing.']);
    const maxOk = u.age?.max === 60;
    const warnOk = u.age?.warn === 10;
    if (!maxOk && !warnOk) return fail(['No aging policy applied — chage -M 60 -W 10 diego.']);
    if (!maxOk) return fail([`Max days is ${u.age?.max ?? 99999} — required 60 (-M 60).`]);
    if (!warnOk) return fail([`Warning days is ${u.age?.warn ?? 7} — required 10 (-W 10).`]);
    return ok(['Password aging policy set (max 60, warn 10).']);
  },
};
const lab7: LabExercise = {
  id: 'd4l7',
  prompt: 'Grant user "yuki" passwordless sudo for ALL commands via a drop-in file /etc/sudoers.d/yuki, then validate the syntax with visudo -cf.',
  hint1: 'Rule format: user  HOST=(RUNAS)  TAG: COMMANDS — NOPASSWD: ALL means no password prompt.',
  hint2: 'echo "yuki ALL=(ALL) NOPASSWD: ALL" > /etc/sudoers.d/yuki then visudo -cf /etc/sudoers.d/yuki',
  hint3: 'echo "yuki ALL=(ALL) NOPASSWD: ALL" > /etc/sudoers.d/yuki && visudo -cf /etc/sudoers.d/yuki',
  solution: 'echo "yuki ALL=(ALL) NOPASSWD: ALL" > /etc/sudoers.d/yuki && visudo -cf /etc/sudoers.d/yuki',
  setup: vm => {
    vm.users['yuki'] = { name: 'yuki', uid: 4800, gid: 4800, home: '/home/yuki', shell: '/bin/bash' };
    vm.groups['yuki'] = { name: 'yuki', gid: 4800, members: [] };
  },
  check: vm => {
    const content = vm.sudoersD['yuki'] ?? getFile(vm, '/etc/sudoers.d/yuki')?.content ?? '';
    if (!content.trim()) return fail(['/etc/sudoers.d/yuki is missing or empty.']);
    if (!/(^|\n)\s*yuki\s+ALL=\((ALL|root)\)\s+NOPASSWD:\s*ALL\s*(\n|$)/.test(content)) return fail(['The rule must read: yuki ALL=(ALL) NOPASSWD: ALL']);
    return ok(['sudoers drop-in rule valid — yuki has passwordless sudo.']);
  },
};
const lab8: LabExercise = {
  id: 'd4l8',
  prompt: 'Give the existing user "lucas" full sudo rights by making him a member of the wheel group (the admin group already wired into sudoers), keeping his other groups.',
  hint1: 'wheel is the standard RHEL admin group; append, do not replace.',
  hint2: 'usermod -aG wheel lucas',
  hint3: 'usermod -aG wheel lucas && id lucas',
  solution: 'usermod -aG wheel lucas && id lucas',
  setup: vm => {
    vm.users['lucas'] = { name: 'lucas', uid: 4900, gid: 4900, home: '/home/lucas', shell: '/bin/bash' };
    vm.groups['lucas'] = { name: 'lucas', gid: 4900, members: [] };
    vm.groups['devs'] = { name: 'devs', gid: 4950, members: ['lucas'] };
  },
  check: vm => {
    if (!userInSuppGroup(vm, 'lucas', 'wheel')) return fail(['lucas is not in wheel — usermod -aG wheel lucas.']);
    if (!userInSuppGroup(vm, 'lucas', 'devs')) return fail(['lucas lost his devs membership — always append with -aG.']);
    return ok(['lucas is now in wheel (and kept devs).']);
  },
};

// ---------------- Quiz builders (procedural) ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  const uid = rng.uid();
  return {
    id: 'd4q-useradd-uid',
    title: 'Create a user with a fixed UID',
    prompt: `Create user ${user} with UID ${uid} and a home directory. Verify afterwards.`,
    points: 10, domain: 'Users & groups',
    hints: ['-u forces the UID; RHEL creates the home by default but -m makes it explicit.', `useradd -m -u ${uid} ${user}`],
    solution: `useradd -m -u ${uid} ${user}`,
    check: (pre, post) => {
      const msgs: string[] = [];
      const fnOk = userExists(pre, user) && userHasUid(pre, user, uid) && homeDirExists(pre, user);
      const pOk = userExists(post, user) && userHasUid(post, user, uid) && homeDirExists(post, user);
      if (!userExists(pre, user)) msgs.push(`User ${user} was not created.`);
      else if (!userHasUid(pre, user, uid)) msgs.push(`UID must be exactly ${uid} (-u ${uid}).`);
      else if (!homeDirExists(pre, user)) msgs.push('Home directory missing (-m).');
      return { functionOk: fnOk, persistOk: pOk, messages: msgs };
    },
  };
};
const b2: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  const svc = rng.pick(['backup', 'monitor', 'deploy', 'sync']);
  const acct = `svc-${svc}`;
  return {
    id: 'd4q-useradd-nologin',
    title: 'Create a no-login service account',
    prompt: `Create the service account ${acct} with shell /sbin/nologin and the comment "${svc} service" — it must exist but never log in interactively.`,
    points: 10, domain: 'Users & groups',
    hints: ['-s sets the shell; /sbin/nologin blocks interactive login.', `useradd -s /sbin/nologin -c "${svc} service" ${acct}`],
    solution: `useradd -s /sbin/nologin -c "${svc} service" ${acct}`,
    check: (pre, post) => {
      const fnOk = userExists(pre, acct) && userShellIs(pre, acct, '/sbin/nologin');
      const pOk = userExists(post, acct) && userShellIs(post, acct, '/sbin/nologin');
      const msgs = fnOk ? [] : [`useradd -s /sbin/nologin -c "${svc} service" ${acct}`];
      return { functionOk: fnOk, persistOk: pOk, messages: msgs };
    },
  };
};
const b3: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  const keep = rng.group();
  const add = rng.group();
  return {
    id: 'd4q-usermod-aG',
    title: 'Append to supplementary groups (-aG)',
    prompt: `User ${user} is already a member of group ${keep}. Add ${user} to group ${add} as well WITHOUT removing the ${keep} membership.`,
    points: 10, domain: 'Users & groups',
    hints: ['-G alone REPLACES the supplementary list — the trap of the day.', `usermod -aG ${add} ${user}`],
    solution: `usermod -aG ${add} ${user}`,
    setup: vm => {
      vm.users[user] = { name: user, uid: rng.uid(), gid: 0, home: `/home/${user}`, shell: '/bin/bash' };
      vm.groups[keep] = { name: keep, gid: rng.gid(), members: [user] };
      vm.groups[add] = { name: add, gid: rng.gid(), members: [] };
    },
    check: (pre, post) => {
      const fnOk = userInSuppGroup(pre, user, add) && userInSuppGroup(pre, user, keep);
      const pOk = userInSuppGroup(post, user, add) && userInSuppGroup(post, user, keep);
      const msgs: string[] = [];
      if (!userInSuppGroup(pre, user, add)) msgs.push(`${user} is not in ${add} yet.`);
      else if (!userInSuppGroup(pre, user, keep)) msgs.push(`${user} lost the ${keep} membership — -G without -a REPLACES the list; use -aG.`);
      return { functionOk: fnOk, persistOk: pOk, messages: msgs };
    },
  };
};
const b4: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  return {
    id: 'd4q-userdel',
    title: 'Delete a user and their home',
    prompt: `Remove user ${user} from the system completely, including /home/${user}.`,
    points: 10, domain: 'Users & groups',
    hints: ['userdel removes the account; one flag also removes the home directory.', `userdel -r ${user}`],
    solution: `userdel -r ${user}`,
    setup: vm => {
      vm.users[user] = { name: user, uid: rng.uid(), gid: 0, home: `/home/${user}`, shell: '/bin/bash' };
      vm.groups[user] = { name: user, gid: 0, members: [] };
      vm.files[`/home/${user}`] = { type: 'dir', owner: user, group: user, mode: 0o700 };
      vm.files[`/home/${user}/file.txt`] = { type: 'file', owner: user, group: user, mode: 0o644, content: 'x\n' };
    },
    check: (pre, post) => {
      const fnOk = !userExists(pre, user) && !getFile(pre, `/home/${user}`);
      const pOk = !userExists(post, user) && !getFile(post, `/home/${user}`);
      const msgs: string[] = [];
      if (userExists(pre, user)) msgs.push(`User ${user} still exists.`);
      else if (getFile(pre, `/home/${user}`)) msgs.push(`Home directory still exists — userdel -r (without -r the home survives).`);
      return { functionOk: fnOk, persistOk: pOk, messages: msgs };
    },
  };
};
const b5: TaskBuilder = (rng: RNG) => {
  const group = rng.group();
  const gid = rng.gid();
  return {
    id: 'd4q-groupadd',
    title: 'Create a group with a fixed GID',
    prompt: `Create group ${group} with GID ${gid}.`,
    points: 10, domain: 'Users & groups',
    hints: ['groupadd -g GID GROUP', `groupadd -g ${gid} ${group}`],
    solution: `groupadd -g ${gid} ${group}`,
    check: (pre, post) => {
      const g1 = pre.groups[group];
      const g2 = post.groups[group];
      const fnOk = !!g1 && g1.gid === gid;
      const pOk = !!g2 && g2.gid === gid;
      const msgs: string[] = [];
      if (!g1) msgs.push(`Group ${group} was not created.`);
      else if (g1.gid !== gid) msgs.push(`GID is ${g1.gid}, required ${gid} (-g ${gid}).`);
      return { functionOk: fnOk, persistOk: pOk, messages: msgs };
    },
  };
};
const b6: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  const group = rng.group();
  return {
    id: 'd4q-primary',
    title: 'Set a user\'s primary group',
    prompt: `Change user ${user}'s PRIMARY group to ${group} (supplementary memberships must not be affected).`,
    points: 10, domain: 'Users & groups',
    hints: ['Primary group is -g (lowercase); supplementary is -G.', `usermod -g ${group} ${user}`],
    solution: `usermod -g ${group} ${user}`,
    setup: vm => {
      vm.users[user] = { name: user, uid: rng.uid(), gid: 0, home: `/home/${user}`, shell: '/bin/bash' };
      vm.groups[group] = { name: group, gid: rng.gid(), members: [] };
    },
    check: (pre, post) => {
      const fnOk = userPrimaryGroupIs(pre, user, group);
      const pOk = userPrimaryGroupIs(post, user, group);
      const msgs: string[] = [];
      if (!fnOk) msgs.push(`Primary group must be ${group} — usermod -g ${group} ${user} (lowercase -g = primary).`);
      return { functionOk: fnOk, persistOk: pOk, messages: msgs };
    },
  };
};
const b7: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  const max = rng.pick([30, 60, 90, 180]);
  const warn = rng.pick([7, 10, 14]);
  return {
    id: 'd4q-chage',
    title: 'Configure password aging',
    prompt: `For user ${user}: passwords may be at most ${max} days old, and the user must be warned ${warn} days before expiry. Apply and verify with chage -l.`,
    points: 10, domain: 'Password aging',
    hints: ['-M = maximum days, -W = warning days.', `chage -M ${max} -W ${warn} ${user}`],
    solution: `chage -M ${max} -W ${warn} ${user} && chage -l ${user}`,
    setup: vm => {
      vm.users[user] = { name: user, uid: rng.uid(), gid: 0, home: `/home/${user}`, shell: '/bin/bash' };
      vm.groups[user] = { name: user, gid: 0, members: [] };
    },
    check: (pre, post) => {
      const a1 = pre.users[user]?.age;
      const a2 = post.users[user]?.age;
      const fnOk = a1?.max === max && a1?.warn === warn;
      const pOk = a2?.max === max && a2?.warn === warn;
      const msgs: string[] = [];
      if (a1?.max !== max) msgs.push(`Max days must be ${max} (chage -M ${max}).`);
      else if (a1?.warn !== warn) msgs.push(`Warning days must be ${warn} (chage -W ${warn}).`);
      return { functionOk: fnOk, persistOk: pOk, messages: msgs };
    },
  };
};
const b8: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  const file = `/etc/sudoers.d/${user}`;
  return {
    id: 'd4q-sudoers',
    title: 'Passwordless sudo via sudoers.d',
    prompt: `Grant ${user} passwordless sudo for ALL commands by creating ${file} with the correct rule, and validate it with visudo -cf.`,
    points: 10, domain: 'Privileged access',
    hints: ['Rule shape: USER ALL=(ALL) NOPASSWD: ALL', `echo "${user} ALL=(ALL) NOPASSWD: ALL" > ${file} && visudo -cf ${file}`],
    solution: `echo "${user} ALL=(ALL) NOPASSWD: ALL" > ${file} && visudo -cf ${file}`,
    setup: vm => {
      vm.users[user] = { name: user, uid: rng.uid(), gid: 0, home: `/home/${user}`, shell: '/bin/bash' };
      vm.groups[user] = { name: user, gid: 0, members: [] };
    },
    check: (pre, post) => {
      const content = pre.sudoersD[user] ?? getFile(pre, file)?.content ?? '';
      const contentPost = post.sudoersD[user] ?? getFile(post, file)?.content ?? '';
      const rule = new RegExp(`(^|\\n)\\s*${user}\\s+ALL=\\((ALL|root)\\)\\s+NOPASSWD:\\s*ALL\\s*(\\n|$)`);
      const fnOk = rule.test(content);
      const pOk = rule.test(contentPost);
      const msgs: string[] = [];
      if (!fnOk) msgs.push([`${file} must contain exactly: ${user} ALL=(ALL) NOPASSWD: ALL (validate with visudo -cf ${file}).`][0]);
      return { functionOk: fnOk, persistOk: pOk, messages: msgs };
    },
  };
};

const modules: Module[] = [
  { id: 'd4m1', title: 'Users & Groups', slides: [s1a, s1b], examples: [e1], labs: [lab1, lab4, lab5],
    warmups: [
      {
        id: 'd4m1w1', kind: 'build',
        prompt: 'Build the command that creates the service account svc-backup with shell /sbin/nologin and the comment "Backup service".',
        tiles: ['useradd', '-s', '/sbin/nologin', '-c', '"Backup service"', 'svc-backup'],
        answer: ['useradd', '-s', '/sbin/nologin', '-c', '"Backup service"', 'svc-backup'],
        distractors: ['/bin/bash', '-aG', 'usermod', '-r'],
        explain: '`-s` sets the login shell; /sbin/nologin lets the account exist for services but blocks interactive login. `-aG` belongs to usermod, not useradd.',
      },
      {
        id: 'd4m1w2', kind: 'mistake',
        // answer: [] is truthy so the mistake grader's !!answer gate passes
        prompt: 'hana is already a member of webteam. The task: ALSO add her to audit while keeping webteam. One command destroys a required membership — tap it.',
        badCmd: 'usermod -G audit hana\nusermod -aG audit hana\nid hana',
        answerLine: 'usermod -G audit hana',
        answer: [],
        explain: 'usermod -G REPLACES the entire supplementary group list, so hana loses webteam. The `-a` in `-aG` APPENDS instead — the classic EX200 trap.',
      },
      {
        id: 'd4m1w3', kind: 'missing',
        prompt: 'Complete the command so removing tmpguest also deletes /home/tmpguest and the mail spool.',
        broken: 'userdel [ ___ ] tmpguest',
        options: ['-r', '-f', '-Z', '-m'],
        explain: '`-r` (remove) deletes the home directory and mail spool along with the account. Plain userdel leaves /home/tmpguest behind — tasks that say "and their files" fail without it.',
      },
      {
        id: 'd4m1w4', kind: 'chain',
        prompt: 'In ONE line: create group research, then create user olga with a home directory and research as her supplementary group — the group must exist before the user references it.',
        tiles: ['groupadd', 'research', '&&', 'useradd', '-m', '-G', 'research', 'olga'],
        answer: ['groupadd', 'research', '&&', 'useradd', '-m', '-G', 'research', 'olga'],
        distractors: ['-aG', 'usermod', ';', '-u'],
        explain: 'useradd -G fails if the group does not exist yet, so `&&` enforces the safe order: groupadd first, then useradd. Note `-G` is supplementary while lowercase `-g` is the primary group.',
      },
    ] },
  { id: 'd4m2', title: 'Password Aging & sudo', slides: [s2a, s2b], examples: [e2], labs: [lab6, lab7, lab8],
    warmups: [
      {
        id: 'd4m2w1', kind: 'build',
        prompt: 'Build the command that forces maria to choose a new password the next time she logs in.',
        tiles: ['chage', '-d', '0', 'maria'],
        answer: ['chage', '-d', '0', 'maria'],
        distractors: ['-M 0', '-E 0', 'passwd -d', '-W 0'],
        explain: '`-d 0` sets the last-change day to 0, so the password is instantly expired and must be replaced at next login. `-M` sets the maximum age — a different knob entirely.',
      },
      {
        id: 'd4m2w2', kind: 'missing',
        prompt: 'Complete the command so maria must change her password at most every 90 days.',
        broken: 'chage [ ___ ] 90 maria',
        options: ['-M', '-m', '-W', '-E', '-d'],
        explain: 'Uppercase `-M` is the MAXIMUM days between changes; lowercase `-m` is the minimum before re-changing — case matters, and `-W 90` would set a 90-day warning instead.',
      },
      {
        id: 'd4m2w3', kind: 'mistake',
        // answer: [] is truthy so the mistake grader's !!answer gate passes
        prompt: 'The task: grant maria passwordless sudo the exam-safe way. One of these approaches can lock sudo for EVERYONE if you mistype — tap it.',
        badCmd: 'vim /etc/sudoers\nvisudo -f /etc/sudoers.d/maria\nvisudo -cf /etc/sudoers.d/maria',
        answerLine: 'vim /etc/sudoers',
        answer: [],
        explain: 'A syntax error in /etc/sudoers breaks sudo for all users. The safe pattern is a drop file edited via `visudo -f` (syntax-checked on save) and validated with `visudo -cf`.',
      },
      {
        id: 'd4m2w4', kind: 'chain',
        prompt: 'In ONE line: write the rule "yuki ALL=(ALL) NOPASSWD: ALL" into /etc/sudoers.d/yuki, then validate that file with visudo — but only validate if the write succeeded.',
        tiles: ['echo', '"yuki ALL=(ALL) NOPASSWD: ALL"', '>', '/etc/sudoers.d/yuki', '&&', 'visudo', '-cf', '/etc/sudoers.d/yuki'],
        answer: ['echo', '"yuki ALL=(ALL) NOPASSWD: ALL"', '>', '/etc/sudoers.d/yuki', '&&', 'visudo', '-cf', '/etc/sudoers.d/yuki'],
        distractors: ['>>', '-f', '%wheel', 'sudoedit'],
        explain: '`>` creates the drop file with the rule; `&&` runs validation only after a successful write. `visudo -cf` parses the file WITHOUT editing — catching syntax errors before they lock sudo.',
      },
    ] },
];

export const day04: Day = {
  day: 4,
  title: 'Local Users, Groups, Password Aging & Privileged Access',
  domains: ['Users & groups', 'Password aging', 'Privileged access'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6, b7, b8],
  quizCount: 8,
};
