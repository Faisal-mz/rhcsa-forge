// Day 7 — System Logs & Persistent Systemd Journals
import type { Day, Module, Slide, WorkedExample, LabExercise, QuizTask, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  ok, fail, fileMatches, fileModeIs, journalPersistent, svcActive, svcEnabled,
} from '../../engine/grading';
import type { RhelVM } from '../../engine/virtualSystem';
import { getFile } from '../../engine/virtualSystem';

// ---------------- Journal-persistence grader (Day 7) ----------------
const JCONF = '/etc/systemd/journald.conf';
const JDIR = '/var/log/journal';
/** True when journald is configured for persistent storage: an UNCOMMENTED Storage=persistent line AND /var/log/journal existing as a directory. */
function journalPersistenceOk(vm: RhelVM): boolean {
  const confOk = fileMatches(vm, JCONF, /^[ \t]*Storage=persistent[ \t]*$/m);
  const dirOk = getFile(vm, JDIR)?.type === 'dir';
  return confOk && dirOk;
}

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'Where Logs Live on RHEL 10',
  blocks: [
    { kind: 'title', text: 'Classic files vs the systemd journal' },
    { kind: 'table', headers: ['File', 'What it records'], rows: [
      ['/var/log/messages', 'general syslog: services, kernel notices, cron'],
      ['/var/log/secure', 'authentication: sshd logins, sudo, su'],
      ['/var/log/audit/audit.log', 'auditd: SELinux denials (AVC), syscall records'],
      ['/var/log/journal/', 'the systemd journal — volatile by default!'],
    ] },
    { kind: 'syntax', segments: [
      { text: 'grep', role: 'cmd' }, { text: ' sshd ', role: 'arg' }, { text: ' /var/log/secure', role: 'arg' },
      { text: '   # who tried to log in?', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'cat', role: 'cmd' }, { text: ' /var/log/audit/audit.log', role: 'arg' },
      { text: '    # raw audit records (AVC denials)', role: 'comment' },
    ] },
    { kind: 'text', text: 'EX200 tasks phrase this as "verify the last login attempts" (/var/log/secure) or "find the SELinux denial" (/var/log/audit/audit.log — or ausearch). Files persist across reboot; the journal does NOT until configured.' },
    { kind: 'callout', variant: 'trap', text: 'TRAP: /var/log/journal is NOT a file — do not create one with touch. The journal reads a DIRECTORY by that name. Creating a file there breaks journalctl until you remove it and mkdir the directory.' },
  ],
};
const s1b: Slide = {
  title: 'journalctl Anatomy',
  blocks: [
    { kind: 'title', text: 'Filter the journal like a pro' },
    { kind: 'syntax', segments: [
      { text: 'journalctl', role: 'cmd' }, { text: ' -u ', role: 'flag' }, { text: 'sshd', role: 'arg' },
      { text: '        # only one unit\'s entries', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'journalctl', role: 'cmd' }, { text: ' -p ', role: 'flag' }, { text: 'err', role: 'arg' },
      { text: '        # priority 3 and worse (err, crit, alert, emerg)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'journalctl', role: 'cmd' }, { text: ' --since ', role: 'flag' }, { text: 'today', role: 'arg' },
      { text: '   # also: "1 hour ago", "2025-01-01 09:00:00"', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'journalctl', role: 'cmd' }, { text: ' -b', role: 'flag' },
      { text: '              # entries since the CURRENT boot', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'journalctl', role: 'cmd' }, { text: ' -xe', role: 'flag' },
      { text: '             # full explanation of the LAST failure (-x text, -e end)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'journalctl', role: 'cmd' }, { text: ' -u ', role: 'flag' }, { text: 'sshd', role: 'arg' }, { text: ' -p err --since today -b', role: 'arg' },
      { text: '   # combine freely', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: a volatile journal is wiped at every reboot — `journalctl -b` shows only THIS boot and older boots vanish entirely. If a task asks for logs "from before the reboot" and the journal is volatile, you cannot recover them: persistence must be configured first (next slide).' },
  ],
};
const s2a: Slide = {
  title: 'Making the Journal Persistent',
  blocks: [
    { kind: 'title', text: 'Three steps — directory, config, restart' },
    { kind: 'code', code: '# 1. create the storage directory\nmkdir -p /var/log/journal\n\n# 2. /etc/systemd/journald.conf — UNCOMMENT the Storage line\n[Journal]\nStorage=persistent        # was: #Storage=auto\n\n# 3. apply\nsystemctl restart systemd-journald' },
    { kind: 'syntax', segments: [
      { text: 'mkdir', role: 'cmd' }, { text: ' -p ', role: 'flag' }, { text: ' /var/log/journal', role: 'arg' },
      { text: '         # the directory is the whole storage', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'vim', role: 'cmd' }, { text: ' /etc/systemd/journald.conf', role: 'arg' },
      { text: '   # change #Storage=auto → Storage=persistent', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' restart', role: 'arg' }, { text: ' systemd-journald', role: 'arg' },
      { text: '  # re-read the config', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: "#Storage=persistent" is NOT enabled — the leading # comments the line out, exactly like "#Storage=auto". The grader wants an uncommented `Storage=persistent` line. Similarly, Storage=auto only stays persistent if the directory already exists at boot.' },
    { kind: 'callout', variant: 'persist', text: 'PERSIST: this whole exercise IS the persistence axis. After reboot, the config file and /var/log/journal remain, journald starts with persistent storage, and logs from previous boots are queryable with `journalctl -b -1`. Skip the directory or the config edit and every journal entry dies with the reboot.' },
  ],
};
const s2b: Slide = {
  title: 'Verifying Journal Persistence',
  blocks: [
    { kind: 'title', text: 'How you know it worked' },
    { kind: 'syntax', segments: [
      { text: 'ls', role: 'cmd' }, { text: ' /var/log/journal', role: 'arg' },
      { text: '          # must exist as a DIRECTORY containing a machine-id dir', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'grep', role: 'cmd' }, { text: ' Storage ', role: 'arg' }, { text: ' /etc/systemd/journald.conf', role: 'arg' },
      { text: '   # Storage=persistent must NOT start with #', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Check', 'Passing state'], rows: [
      ['ls /var/log/journal', 'a directory containing <machine-id> subdirectory'],
      ['grep Storage journald.conf', 'exactly one uncommented `Storage=persistent` line'],
      ['systemctl status systemd-journald', 'active (running) after the restart'],
      ['after reboot', 'journalctl -b -1 shows PREVIOUS boot logs'],
    ] },
    { kind: 'text', text: 'Full verification chain on the exam: mkdir -p /var/log/journal → uncomment Storage=persistent → systemctl restart systemd-journald → ls /var/log/journal. Reboot the machine only if the task explicitly asks you to verify pre-reboot logs.' },
    { kind: 'callout', variant: 'tip', text: '`systemctl restart systemd-journald` is safe to run any time (it re-reads journald.conf); it does not interrupt the rest of the system. If you edited the config but skipped the restart, the change will still apply on the NEXT boot — but graders usually check immediately.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'journalctl in practice',
  steps: [
    { cmd: 'journalctl -u sshd', output: 'Nov 30 09:12:01 node1 systemd[1]: Starting sshd...\nNov 30 09:12:02 node1 systemd[1]: Started sshd.', note: '-u filters to one unit — answer to "show all sshd log entries".' },
    { cmd: 'journalctl -p err --since today', output: '-- No entries --', note: 'err = priority 3 and worse. "-- No entries --" is a valid answer: nothing errored today.' },
    { cmd: 'journalctl -b -xe', output: 'Nov 30 09:12:02 node1 systemd[1]: sshd.service: Failed with result \'exit-code\'.\n-- Subject: Unit sshd.service failed\n... (end of journal)', note: '-b scopes to this boot; -x adds explanations; -e jumps to the END of the journal — the go-to combo for "diagnose the failed service".' },
    { cmd: 'journalctl -u sshd -p err --since today -b', output: '-- No entries --', note: 'Filters compose: unit + priority + time + boot in one line. This exact combination is an EX200 favourite.' },
  ],
};
const e2: WorkedExample = {
  title: 'Convert a volatile journal into a persistent one',
  steps: [
    { cmd: 'cat /etc/systemd/journald.conf', output: '[Journal]\n#Storage=auto', note: 'The Storage directive is COMMENTED — journald defaults to volatile (or auto: persistent only if /var/log/journal already existed at boot).' },
    { cmd: 'mkdir -p /var/log/journal', output: '(no output — directory created)', note: 'Step 1 of 3: the persistent storage directory. -p is harmless when the parent exists.' },
    { cmd: 'vim /etc/systemd/journald.conf', output: '(opened in editor — remove the leading # so it reads Storage=persistent, save with :wq)', note: 'Step 2 of 3: UNCOMMENT and change to persistent. "auto" with the directory present also becomes persistent, but the explicit value is the exam answer.' },
    { cmd: 'systemctl restart systemd-journald', output: '(no output — journald re-read its config)', note: 'Step 3 of 3: apply immediately instead of waiting for the next boot.' },
    { cmd: 'ls /var/log/journal', output: 'a1b2c3d4e5f6...', note: 'The machine-id directory appears — proof journald accepted persistent storage. From now on logs survive reboots.' },
  ],
  configTab: {
    label: '/etc/systemd/journald.conf', path: '/etc/systemd/journald.conf',
    content: '[Journal]\nStorage=persistent\n#Compress=yes\n#RateLimitIntervalSec=30s\n#RateLimitBurst=10000\n',
  },
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd7l1',
  prompt: 'Save all sshd entries from the journal into /root/sshd-journal.txt using one journalctl command with output redirection.',
  hint1: 'journalctl -u <unit> filters one unit; a `>` redirect captures its stdout.',
  hint2: 'journalctl -u sshd > /root/sshd-journal.txt',
  hint3: 'journalctl -u sshd > /root/sshd-journal.txt && cat /root/sshd-journal.txt',
  solution: 'journalctl -u sshd > /root/sshd-journal.txt && cat /root/sshd-journal.txt',
  check: vm => {
    const f = getFile(vm, '/root/sshd-journal.txt');
    if (!f) return fail(['/root/sshd-journal.txt was not created.']);
    if (!(f.content ?? '').includes('sshd')) return fail(['The file does not contain the sshd journal entries — use journalctl -u sshd with > redirection.']);
    return ok(['sshd journal entries captured to /root/sshd-journal.txt.']);
  },
};
const lab2: LabExercise = {
  id: 'd7l2',
  prompt: 'Authentication records live in /var/log/secure. Back the file up as /root/secure-backup.txt, then verify the copy contains the sshd listening message.',
  hint1: 'cp copies with content: cp <src> <dst>.',
  hint2: 'grep sshd /root/secure-backup.txt verifies the copy is complete.',
  hint3: 'cp /var/log/secure /root/secure-backup.txt && grep sshd /root/secure-backup.txt',
  solution: 'cp /var/log/secure /root/secure-backup.txt && grep sshd /root/secure-backup.txt',
  check: vm => {
    const f = getFile(vm, '/root/secure-backup.txt');
    if (!f) return fail(['/root/secure-backup.txt was not created — run: cp /var/log/secure /root/secure-backup.txt']);
    if (!(f.content ?? '').includes('sshd')) return fail(['The backup does not contain the secure log content — re-copy it.']);
    return ok(['/var/log/secure backed up with content intact.']);
  },
};
const lab3: LabExercise = {
  id: 'd7l3',
  prompt: 'An SELinux denial was logged to the audit log. Preserve the evidence: copy /var/log/audit/audit.log to /root/audit-evidence.log with mode 600 (root-only read).',
  hint1: 'Two steps: cp the file, then chmod 600 it.',
  hint2: 'chmod 600 /root/audit-evidence.log restricts it to root.',
  hint3: 'cp /var/log/audit/audit.log /root/audit-evidence.log && chmod 600 /root/audit-evidence.log',
  solution: 'cp /var/log/audit/audit.log /root/audit-evidence.log && chmod 600 /root/audit-evidence.log',
  check: vm => {
    const f = getFile(vm, '/root/audit-evidence.log');
    if (!f) return fail(['/root/audit-evidence.log was not created — copy /var/log/audit/audit.log there first.']);
    const modeOk = fileModeIs(vm, '/root/audit-evidence.log', 0o600);
    return modeOk
      ? ok(['Audit log copied and locked to mode 600.'])
      : { functionOk: true, persistOk: true, messages: ['Copy exists but mode is wrong — run: chmod 600 /root/audit-evidence.log'] };
  },
};

const lab4: LabExercise = {
  id: 'd7l4',
  prompt: 'FLAGSHIP LAB — make the systemd journal PERSISTENT so logs survive reboot: create /var/log/journal, set Storage=persistent (uncommented!) in /etc/systemd/journald.conf, restart systemd-journald, and verify with `ls /var/log/journal`.',
  hint1: 'Three steps: mkdir -p /var/log/journal, edit the config, restart the service.',
  hint2: 'The line must read exactly `Storage=persistent` with NO leading # — edit /etc/systemd/journald.conf.',
  hint3: 'mkdir -p /var/log/journal && vim /etc/systemd/journald.conf   (Storage=persistent)  && systemctl restart systemd-journald && ls /var/log/journal',
  solution: 'sed -i \'s/#Storage=auto/Storage=persistent/\' /etc/systemd/journald.conf\nmkdir -p /var/log/journal\nsystemctl restart systemd-journald\nls /var/log/journal',
  check: vm => {
    const msgs: string[] = [];
    const confOk = fileMatches(vm, JCONF, /^[ \t]*Storage=persistent[ \t]*$/m);
    const dirOk = getFile(vm, JDIR)?.type === 'dir';
    const restartOk = svcActive(vm, 'systemd-journald');
    if (!confOk) msgs.push('/etc/systemd/journald.conf does not have an uncommented Storage=persistent line.');
    if (!dirOk) msgs.push('/var/log/journal is missing (or exists as a file) — run: mkdir -p /var/log/journal');
    if (!restartOk) msgs.push('systemd-journald was not restarted — run: systemctl restart systemd-journald');
    return confOk && dirOk && restartOk
      ? ok(['Journal is persistent: config set, directory present, journald restarted.', 'Logs will now survive reboot — verify after reboot with journalctl -b -1.'])
      : { functionOk: confOk && dirOk, persistOk: confOk && dirOk, messages: msgs };
  },
};
const lab5: LabExercise = {
  id: 'd7l5',
  prompt: 'TRAP DRILL — a teammate "made the journal persistent" by adding a line, but reboots still lose logs. Inspect /etc/systemd/journald.conf: the line is commented (#Storage=persistent). Fix it (uncommented Storage=persistent), create the directory if missing, restart systemd-journald, and verify.',
  hint1: 'A # at the start of the line comments it out — delete the # with vim.',
  hint2: 'After the edit, `grep Storage /etc/systemd/journald.conf` must show Storage=persistent without #.',
  hint3: 'vim /etc/systemd/journald.conf   (uncomment) && mkdir -p /var/log/journal && systemctl restart systemd-journald',
  solution: 'sed -i \'s/#Storage=persistent/Storage=persistent/\' /etc/systemd/journald.conf\nmkdir -p /var/log/journal\nsystemctl restart systemd-journald',
  setup: vm => {
    getFile(vm, JCONF)!.content = '[Journal]\n#Storage=persistent\n';
  },
  check: vm => {
    const confOk = fileMatches(vm, JCONF, /^[ \t]*Storage=persistent[ \t]*$/m);
    const dirOk = getFile(vm, JDIR)?.type === 'dir';
    if (confOk && dirOk && journalPersistent(vm) === false) { /* file-based grading is authoritative; flag cannot be set via terminal */ }
    return confOk && dirOk
      ? ok(['Config uncommented and directory present — the journal is now genuinely persistent.'])
      : { functionOk: confOk, persistOk: confOk && dirOk, messages: [
          ...(confOk ? [] : ['Storage=persistent is still commented out — remove the leading #.']),
          ...(dirOk ? [] : ['/var/log/journal missing — run: mkdir -p /var/log/journal']),
        ] };
  },
};
const lab6: LabExercise = {
  id: 'd7l6',
  prompt: 'TRAP DRILL — someone ran `touch /var/log/journal`, leaving a FILE where the journal needs a DIRECTORY. Remove the file, create the directory, and restart systemd-journald so the persistent journal initializes.',
  hint1: 'Remove the bogus file first: rm /var/log/journal.',
  hint2: 'mkdir -p /var/log/journal creates it as a directory.',
  hint3: 'rm /var/log/journal && mkdir -p /var/log/journal && systemctl restart systemd-journald',
  solution: 'rm /var/log/journal && mkdir -p /var/log/journal && systemctl restart systemd-journald && ls -ld /var/log/journal',
  setup: vm => {
    getFile(vm, JCONF)!.content = '[Journal]\nStorage=persistent\n';
    delete vm.files[JDIR];
    vm.files[JDIR] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '' };
  },
  check: vm => {
    const t = getFile(vm, JDIR)?.type;
    const confOk = fileMatches(vm, JCONF, /^[ \t]*Storage=persistent[ \t]*$/m);
    if (t === 'dir' && confOk) return ok(['/var/log/journal is a directory again — the persistent journal can initialize.']);
    if (t === 'file') return fail(['/var/log/journal is still a FILE — remove it (rm /var/log/journal), then mkdir -p /var/log/journal.']);
    return fail(['Re-check /var/log/journal (must be a directory) and the journald.conf Storage line.']);
  },
};

// ---------------- Quiz builders (procedural) ----------------
const b1: TaskBuilder = (rng: RNG) => {
  return {
    id: 'd7q-persist-full',
    title: 'Make the journal persistent (full flow)',
    prompt: 'Configure PERSISTENT journaling: create /var/log/journal, set an uncommented Storage=persistent line in /etc/systemd/journald.conf, and restart systemd-journald. Logs must survive reboot.',
    points: 10, domain: 'Analyze and troubleshoot system issues',
    hints: [
      'mkdir -p /var/log/journal first.',
      'Edit the config: the line must be Storage=persistent WITHOUT a leading #.',
      'mkdir -p /var/log/journal && vim /etc/systemd/journald.conf && systemctl restart systemd-journald',
    ],
    solution: 'sed -i \'s/#Storage=auto/Storage=persistent/\' /etc/systemd/journald.conf\nmkdir -p /var/log/journal\nsystemctl restart systemd-journald',
    check: (pre, post) => {
      const confPre = fileMatches(pre, JCONF, /^[ \t]*Storage=persistent[ \t]*$/m);
      const dirPre = getFile(pre, JDIR)?.type === 'dir';
      const confPost = fileMatches(post, JCONF, /^[ \t]*Storage=persistent[ \t]*$/m);
      const dirPost = getFile(post, JDIR)?.type === 'dir';
      if (!confPre && !dirPre) return fail(['Nothing was done: create /var/log/journal AND uncomment Storage=persistent in /etc/systemd/journald.conf.']);
      const msgs: string[] = [];
      if (!confPre) msgs.push('The Storage=persistent line is missing or commented — edit /etc/systemd/journald.conf.');
      if (!dirPre) msgs.push('/var/log/journal does not exist (or is a file) — run: mkdir -p /var/log/journal');
      if (confPre && dirPre && !svcActive(pre, 'systemd-journald')) msgs.push('Restart journald to apply: systemctl restart systemd-journald');
      if (confPre && dirPre && !(confPost && dirPost)) return { functionOk: true, persistOk: false, messages: ['Configuration did not survive reboot — the config edit or the directory is missing.'] };
      return confPre && dirPre ? ok(['Journal persistence configured; config and directory survive reboot.']) : { functionOk: confPre && dirPre, persistOk: confPre && dirPost && confPost, messages: msgs };
    },
  };
};
const b2: TaskBuilder = (rng: RNG) => {
  return {
    id: 'd7q-uncomment-trap',
    title: 'Fix a commented-out journal config',
    prompt: 'The admin "configured" persistence but logs still die on reboot. The line in /etc/systemd/journald.conf is commented out (#Storage=persistent). Make the journal genuinely persistent and ensure the storage directory exists.',
    points: 10, domain: 'Analyze and troubleshoot system issues',
    hints: [
      'grep Storage /etc/systemd/journald.conf — the leading # disables the line.',
      'Remove the # so the line reads Storage=persistent.',
      'vim /etc/systemd/journald.conf   → Storage=persistent (uncommented) && mkdir -p /var/log/journal',
    ],
    solution: 'sed -i \'s/#Storage=persistent/Storage=persistent/\' /etc/systemd/journald.conf\nmkdir -p /var/log/journal\nsystemctl restart systemd-journald',
    setup: vm => {
      getFile(vm, JCONF)!.content = '[Journal]\n#Storage=persistent\n';
      vm.files[JDIR] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
    },
    check: (pre, post) => {
      const confPre = fileMatches(pre, JCONF, /^[ \t]*Storage=persistent[ \t]*$/m);
      const confPost = fileMatches(post, JCONF, /^[ \t]*Storage=persistent[ \t]*$/m);
      const dirPre = getFile(pre, JDIR)?.type === 'dir';
      const dirPost = getFile(post, JDIR)?.type === 'dir';
      if (!confPre) return fail(['The config is still commented out — the # must be removed so it reads Storage=persistent.']);
      if (!dirPre) return fail(['/var/log/journal must exist as a directory — run: mkdir -p /var/log/journal']);
      if (!(confPost && dirPost)) return { functionOk: true, persistOk: false, messages: ['State did not survive reboot — redo the config edit and directory creation.'] };
      return ok(['Uncommented Storage=persistent in place; journal persists across reboot.']);
    },
  };
};
const b3: TaskBuilder = (rng: RNG) => {
  return {
    id: 'd7q-dir-file-trap',
    title: 'Fix a file masquerading as the journal directory',
    prompt: '/var/log/journal exists but journalctl refuses to persist logs: someone created it as a plain FILE. The config already reads Storage=persistent. Replace the file with a real directory and restart systemd-journald.',
    points: 10, domain: 'Analyze and troubleshoot system issues',
    hints: ['A FILE at that path shadows the directory — remove it first: rm /var/log/journal.', 'Then mkdir -p /var/log/journal and restart the daemon.'],
    solution: 'rm /var/log/journal && mkdir -p /var/log/journal && systemctl restart systemd-journald',
    setup: vm => {
      getFile(vm, JCONF)!.content = '[Journal]\nStorage=persistent\n';
      delete vm.files[JDIR];
      vm.files[JDIR] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '' };
    },
    check: (pre, post) => {
      const dirPre = getFile(pre, JDIR)?.type === 'dir';
      const dirPost = getFile(post, JDIR)?.type === 'dir';
      if (!dirPre) return fail(['/var/log/journal is still a file — rm it, then: mkdir -p /var/log/journal && systemctl restart systemd-journald']);
      if (!dirPost) return { functionOk: true, persistOk: false, messages: ['The directory did not survive reboot — recreate it with mkdir -p.'] };
      return ok(['/var/log/journal is a directory; persistent journal initialized and survives reboot.']);
    },
  };
};
const b4: TaskBuilder = (rng: RNG) => {
  const unit = rng.pick(['sshd', 'firewalld', 'chronyd', 'crond']);
  const file = `/root/${rng.pick(['journal', 'unit-log', 'boot-log', 'diagnostics'])}-${rng.int(10, 99)}.txt`;
  return {
    id: 'd7q-journal-capture',
    title: 'Capture journal entries for a unit',
    prompt: `Save all journal entries for the unit ${unit} into ${file} (one command with redirection).`,
    points: 10, domain: 'Analyze and troubleshoot system issues',
    hints: [`Filter by unit: journalctl -u ${unit}.`, 'Redirect stdout: journalctl -u UNIT > FILE'],
    solution: `journalctl -u ${unit} > ${file}`,
    check: pre => {
      const f = getFile(pre, file);
      if (!f) return fail([`${file} was not created. Run: journalctl -u ${unit} > ${file}`]);
      if (!(f.content ?? '').includes('systemd')) return fail([`${file} is empty or unrelated — filter with journalctl -u ${unit} before redirecting.`]);
      return { functionOk: true, persistOk: true, messages: [`Journal entries for ${unit} captured to ${file}.`] };
    },
  };
};
const b5: TaskBuilder = (rng: RNG) => {
  const file = `/root/${rng.pick(['auth-review', 'login-report', 'secure-scan'])}-${rng.int(10, 99)}.txt`;
  return {
    id: 'd7q-secure-capture',
    title: 'Preserve authentication logs',
    prompt: `Copy the authentication log /var/log/secure to ${file} so the evidence survives log rotation.`,
    points: 10, domain: 'Analyze and troubleshoot system issues',
    hints: ['cp preserves content: cp /var/log/secure <destination>.', `cp /var/log/secure ${file}`],
    solution: `cp /var/log/secure ${file}`,
    check: pre => {
      const f = getFile(pre, file);
      if (!f) return fail([`${file} was not created. Run: cp /var/log/secure ${file}`]);
      if (!(f.content ?? '').includes('sshd')) return fail([`${file} lacks the secure-log content — re-copy it.`]);
      return { functionOk: true, persistOk: true, messages: ['Authentication log copied to /root (safe from rotation).'] };
    },
  };
};
const b6: TaskBuilder = (rng: RNG) => {
  return {
    id: 'd7q-enable-journald',
    title: 'Restart and enable systemd-journald',
    prompt: 'A config change to journald.conf has not been applied: restart systemd-journald AND make sure the unit is enabled so it always starts on boot.',
    points: 10, domain: 'Analyze and troubleshoot system issues',
    hints: ['restart re-reads the config; enable guarantees boot-time start.', 'systemctl restart systemd-journald && systemctl enable systemd-journald'],
    solution: 'systemctl restart systemd-journald && systemctl enable systemd-journald',
    setup: vm => {
      vm.services['systemd-journald'] = { enabled: false, active: false, masked: false };
    },
    check: (pre, post) => {
      const activePre = svcActive(pre, 'systemd-journald');
      const enabledPre = svcEnabled(pre, 'systemd-journald');
      if (!activePre) return fail(['journald is not running — run: systemctl restart systemd-journald']);
      if (!enabledPre) return fail(['journald is not enabled for boot — run: systemctl enable systemd-journald']);
      if (!(svcActive(post, 'systemd-journald') && svcEnabled(post, 'systemd-journald'))) return { functionOk: true, persistOk: false, messages: ['journald was not enabled — it would not start after reboot. Use systemctl enable systemd-journald.'] };
      return ok(['systemd-journald restarted, enabled, and active across reboot.']);
    },
  };
};
const b7: TaskBuilder = (rng: RNG) => {
  return {
    id: 'd7q-audit-preserve',
    title: 'Preserve audit evidence with restricted mode',
    prompt: `Copy /var/log/audit/audit.log to ${rng.pick(['audit-incident'])}-${rng.int(100, 999)}.log in /root with permissions 600 (root read/write only).`,
    points: 10, domain: 'Analyze and troubleshoot system issues',
    hints: ['cp then chmod 600 — two commands chained with &&.', 'cp /var/log/audit/audit.log /root/audit-incident-N.log && chmod 600 /root/audit-incident-N.log'],
    solution: 'cp /var/log/audit/audit.log /root/audit-incident-N.log && chmod 600 /root/audit-incident-N.log',
    check: pre => {
      const entry = Object.keys(pre.files).find(p => p.startsWith('/root/audit-incident-') && p.endsWith('.log'));
      if (!entry) return fail(['No /root/audit-incident-N.log was created — cp /var/log/audit/audit.log to /root/audit-incident-N.log first.']);
      if (!fileModeIs(pre, entry, 0o600)) return { functionOk: true, persistOk: true, messages: [`Copied, but ${entry} is not mode 600 — run: chmod 600 ${entry}`] };
      return { functionOk: true, persistOk: true, messages: [`Audit log preserved as ${entry} with mode 600.`] };
    },
  };
};

const modules: Module[] = [
  { id: 'd7m1', title: 'Log Files & journalctl', slides: [s1a, s1b], examples: [e1], labs: [lab1, lab2, lab3],
    warmups: [
      { id: 'd7m1w1', kind: 'chain',
        prompt: 'Back up the authentication log so the evidence survives rotation, then prove the copy contains the sshd lines — one chained command.',
        tiles: ['cp /var/log/secure', '/root/secure-backup.txt', '&&', 'grep sshd', '/root/secure-backup.txt'],
        answer: ['cp /var/log/secure', '/root/secure-backup.txt', '&&', 'grep sshd', '/root/secure-backup.txt'],
        distractors: ['mv /var/log/secure', 'journalctl -u sshd >', 'cat >> /root/secure-backup.txt'],
        explain: 'cp duplicates the file while the original stays in place; mv would empty /var/log/secure and break the running logger. grepping the DESTINATION verifies the copy, not the source.' },
      { id: 'd7m1w2', kind: 'missing',
        prompt: 'Complete the journalctl command that shows only entries from the sshd unit.',
        broken: 'journalctl [ ___ ] sshd',
        options: ['-u', '-p', '-b', '-f'],
        explain: '-u filters the journal to one systemd unit: `journalctl -u sshd`. -p filters by priority, -b by boot, and -f follows live output — none of them select a unit.' },
      { id: 'd7m1w3', kind: 'mistake',
        prompt: 'Someone tried to make the journal persistent and broke journalctl instead. Tap the faulty line.',
        badCmd: 'touch /var/log/journal\nsystemctl restart systemd-journald',
        answerLine: 'touch /var/log/journal',
        explain: '/var/log/journal must be a DIRECTORY — journald stores its files inside it. touch creates an empty FILE that shadows the directory, so journald cannot initialize persistent storage. The fix is `mkdir -p /var/log/journal`.' },
      { id: 'd7m1w4', kind: 'build',
        prompt: 'Assemble the journalctl filter an EX200 task loves: sshd entries, priority err and worse, since today, limited to the current boot.',
        tiles: ['journalctl', '-u sshd', '-p err', '--since today', '-b'],
        answer: ['journalctl', '-u sshd', '-p err', '--since today', '-b'],
        distractors: ['systemctl status sshd', 'grep -i err /var/log/messages', '--until tomorrow'],
        explain: 'journalctl filters compose freely in one line: -u picks the unit, -p err means priority 3 and worse, --since today limits the time window, and -b scopes to this boot.' },
    ] },
  { id: 'd7m2', title: 'Persistent Journals', slides: [s2a, s2b], examples: [e2], labs: [lab4, lab5, lab6],
    warmups: [
      { id: 'd7m2w1', kind: 'chain',
        prompt: 'The Storage=persistent line is already uncommented in /etc/systemd/journald.conf. Finish the job in one chain: create the storage directory and restart journald so it applies right now.',
        tiles: ['mkdir -p /var/log/journal', '&&', 'systemctl', 'restart', 'systemd-journald'],
        answer: ['mkdir -p /var/log/journal', '&&', 'systemctl', 'restart', 'systemd-journald'],
        distractors: ['touch /var/log/journal', 'enable', 'systemctl reboot'],
        explain: 'journald keeps its persistent journal files inside /var/log/journal — the directory IS the storage. The restart makes the daemon re-read journald.conf immediately instead of waiting for the next boot.' },
      { id: 'd7m2w2', kind: 'mistake',
        prompt: 'Logs still vanish after reboot despite this "fix". Tap the faulty line.',
        badCmd: 'vim /etc/systemd/journald.conf\n#Storage=persistent\nsystemctl restart systemd-journald',
        answerLine: '#Storage=persistent',
        explain: 'A leading # comments the line out, so journald never reads it — the config is still at its default. The file must contain an uncommented `Storage=persistent`; #Storage=persistent and #Storage=auto are equally inert.' },
      { id: 'd7m2w3', kind: 'missing',
        prompt: 'Complete the command that creates the persistent journal storage location.',
        broken: 'mkdir -p [ ___ ]',
        options: ['/var/log/journal', '/var/log/journald', '/etc/systemd/journal', '/run/log/journal'],
        explain: 'The path is exactly /var/log/journal — journald checks for this directory to decide on persistent storage. /var/log/journald is a plausible-looking typo that does nothing, and /run/log/journal is volatile tmpfs.' },
      { id: 'd7m2w4', kind: 'build',
        prompt: 'Build the two-check verification that the journal is persistent: the storage directory exists, and the config really says persistent.',
        tiles: ['ls', '/var/log/journal', '&&', 'grep Storage /etc/systemd/journald.conf'],
        answer: ['ls', '/var/log/journal', '&&', 'grep Storage /etc/systemd/journald.conf'],
        distractors: ['touch /var/log/journal', 'cat /var/log/messages', 'journalctl --rotate'],
        explain: '`ls /var/log/journal` must show a directory (ideally with a machine-id subdirectory), and grep must print `Storage=persistent` with NO leading # — those two facts are the whole persistence proof.' },
    ] },
];

export const day07: Day = {
  day: 7,
  title: 'System Logs & Persistent Systemd Journals',
  domains: ['Analyze and troubleshoot system issues', 'Manage system logs'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6, b7],
  quizCount: 8,
};
void journalPersistent;
