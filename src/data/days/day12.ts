// Day 12 — Task Scheduling (at, cron, systemd timers) & Time Sync (chrony)
import type { Day, Module, Slide, WorkedExample, LabExercise, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  ok, fail, partially, crontabHas, atQueueHas, timerUnitFileOk, timerEnabled,
  svcActive, fileHasContent, fileMatches,
} from '../../engine/grading';

const SPOOL = (user: string) => `/var/spool/cron/${user}`;
/** crontab content check that survives both writing paths (crontab -e editor save or file import). */
const cronContent = (vm: Parameters<typeof crontabHas>[0], user: string, re: RegExp): boolean =>
  crontabHas(vm, user, re) || fileMatches(vm, SPOOL(user), re);

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'One-shot Jobs: at',
  blocks: [
    { kind: 'title', text: 'Run a command ONCE at a given time' },
    { kind: 'syntax', segments: [
      { text: 'echo', role: 'cmd' }, { text: ' "command"', role: 'arg' },
      { text: ' | ', role: 'op' }, { text: 'at', role: 'cmd' }, { text: ' 20:30', role: 'arg' },
      { text: '   # schedule one-shot job from stdin', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'atq', role: 'cmd' }, { text: '        # list queued jobs (id + time)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'atrm', role: 'cmd' }, { text: ' 3', role: 'arg' },
      { text: '     # remove job id 3 from the queue', role: 'comment' },
    ] },
    { kind: 'text', text: 'The shell pipeline `echo "cmd" | at TIME` is the exam-friendly way to feed at non-interactively. Time formats: `20:30`, `noon`, `teatime`, `now + 2 hours` all work.' },
    { kind: 'callout', variant: 'tip', text: 'EX200 pattern: "schedule a job to run X at 20:30, then remove it from the queue". Full cycle: `atq` to see the id → `atrm ID` to delete. at jobs run in the environment captured at submit time.' },
  ],
};
const s1b: Slide = {
  title: 'Recurring Jobs: crontab & /etc/cron.d',
  blocks: [
    { kind: 'title', text: 'The 5-field time grammar — memorize it' },
    { kind: 'table', headers: ['Field', 'Meaning', 'Example'], rows: [
      ['1', 'minute (0-59)', '30'],
      ['2', 'hour (0-23)', '2'],
      ['3', 'day of month (1-31)', '1'],
      ['4', 'month (1-12)', '*'],
      ['5', 'day of week (0-7, 0=Sun)', '*'],
      ['6+', 'the command to run', '/root/backup.sh'],
    ] },
    { kind: 'syntax', segments: [
      { text: 'crontab', role: 'cmd' }, { text: ' -e', role: 'flag' }, { text: ' -u ', role: 'flag' }, { text: 'maria', role: 'arg' },
      { text: '   # edit user maria\'s crontab (OPENS THE EDITOR)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'crontab', role: 'cmd' }, { text: ' -l', role: 'flag' }, { text: ' -u ', role: 'flag' }, { text: 'maria', role: 'arg' },
      { text: '   # list a user\'s crontab', role: 'comment' },
    ] },
    { kind: 'text', text: '`man 5 crontab` documents the file FORMAT (section 5 = file formats). Per-user jobs live in /var/spool/cron/USER. System-wide jobs can also drop into /etc/cron.d/ — those files have SIX fields because a username comes before the command.' },
    { kind: 'callout', variant: 'persist', text: '`crontab -e -u USER` opens the EDITOR — your file only counts after you SAVE it (the simulator saves with Ctrl+S). Root editing another user\'s crontab always needs `-u USER`. Verify with `crontab -l -u USER`.' },
    { kind: 'callout', variant: 'trap', text: 'Do NOT edit /var/spool/cron/* directly on the exam — use crontab -e. And in /etc/cron.d files the 6th field is the USERNAME; forgetting it makes cron try to run "root" as a command.' },
  ],
};

const s2a: Slide = {
  title: 'systemd Timers',
  blocks: [
    { kind: 'title', text: 'A .service plus a .timer — always a pair' },
    { kind: 'code', code: '# /etc/systemd/system/backup.service\n[Unit]\nDescription=Backup job\n\n[Service]\nType=oneshot\nExecStart=/root/backup.sh\n\n[Install]\nWantedBy=multi-user.target' },
    { kind: 'code', code: '# /etc/systemd/system/backup.timer\n[Unit]\nDescription=Run backup on schedule\n\n[Timer]\nOnCalendar=Fri 02:00:00\nPersistent=true\n\n[Install]\nWantedBy=timers.target' },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' daemon-reload', role: 'flag' },
      { text: '   # REQUIRED after writing/editing unit files', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' enable --now', role: 'flag' }, { text: ' backup.timer', role: 'arg' },
      { text: '  # enable (survive reboot) + start (active now)', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'THE timer trap: `systemctl start backup.timer` only starts it NOW — without `enable` the timer never fires again after a reboot. Use `enable --now`. Forgetting `daemon-reload` after writing unit files leaves systemd blind to them.' },
    { kind: 'callout', variant: 'persist', text: '`OnCalendar=Fri 02:00:00` = every Friday at 02:00. `Persistent=true` makes the timer run the missed job at the next boot if the machine was off at the scheduled time. Verify with `systemctl list-timers`.' },
  ],
};
const s2b: Slide = {
  title: 'Time Sync with chrony',
  blocks: [
    { kind: 'title', text: 'Point the box at an NTP server' },
    { kind: 'syntax', segments: [
      { text: 'vim', role: 'cmd' }, { text: ' /etc/chrony.conf', role: 'arg' },
      { text: '   # add/edit the server line', role: 'comment' },
    ] },
    { kind: 'code', code: '# /etc/chrony.conf\nserver time.example.com iburst\n# or:  server 172.25.254.254 iburst' },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' restart', role: 'flag' }, { text: ' chronyd', role: 'arg' },
      { text: '   # re-read the config', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'chronyc', role: 'cmd' }, { text: ' sources -v', role: 'flag' },
      { text: '         # ^* = synchronized to this source', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'persist', text: '`iburst` lets the server sync within ~2 seconds instead of waiting minutes — the exam tasks always ask for it. `chronyc sources -v` shows your servers; the `^*` marker means the clock is synchronized to that source.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'at job + a user crontab',
  steps: [
    { cmd: 'echo "logger nightly-run" | at 20:30', output: 'job 1 at Tue Jan  2 20:30:00 2030', note: 'The pipeline feeds the command via stdin — no interactive at> prompt needed.' },
    { cmd: 'atq', output: '1    Tue Jan  2 20:30:00 2030 a root', note: 'Job id 1 is queued.' },
    { cmd: 'atrm 1', output: '(no output — job removed)', note: 'Removing a queued job is the second half of many exam tasks.' },
    { cmd: 'crontab -e -u maria', output: '(opens editor — add the line, then Ctrl+S to save)', note: 'Root must use -u maria to touch maria\'s crontab. The editor content IS the crontab.' },
  ],
  configTab: {
    label: 'maria crontab', path: '/var/spool/cron/maria',
    content: '# m h dom mon dow  command\n30 2 * * * /root/backup.sh\n',
  },
};
const e2: WorkedExample = {
  title: 'systemd timer + chrony end to end',
  steps: [
    { cmd: 'vim /etc/systemd/system/backup.service', output: '(created — see config tab)', note: 'Type=oneshot + ExecStart. [Install] section matters for services, the TIMER is the unit you enable.' },
    { cmd: 'vim /etc/systemd/system/backup.timer', output: '(created — see config tab)', note: 'OnCalendar defines when; Persistent=true replays missed runs after downtime.' },
    { cmd: 'systemctl daemon-reload', output: '', note: 'systemd re-scans unit files — mandatory after creating/editing them.' },
    { cmd: 'systemctl enable --now backup.timer', output: 'Created symlink .../timers.target.wants/backup.timer ...', note: 'enable = survives reboot; --now = active immediately.' },
    { cmd: 'vim /etc/chrony.conf && systemctl restart chronyd', output: '(server line edited, daemon restarted)', note: 'Add: server time.example.com iburst — then restart so chronyd re-reads it.' },
    { cmd: 'chronyc sources -v', output: 'MS Name/IP address ...\n^* time.example.com', note: 'The ^* marker confirms synchronization. Without iburst the first sync can take minutes.' },
  ],
  configTab: {
    label: 'backup.timer', path: '/etc/systemd/system/backup.timer',
    content: '[Unit]\nDescription=Run backup on schedule\n\n[Timer]\nOnCalendar=Fri 02:00:00\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n',
  },
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd12l1',
  prompt: 'Schedule a one-shot job that runs the command "logger exam-complete" at 20:30 tonight. Confirm it is queued, then REMOVE it from the queue again.',
  hint1: 'Feed at from a pipeline so you avoid the interactive prompt.',
  hint2: 'echo "logger exam-complete" | at 20:30 — then atq shows the id and atrm ID removes it.',
  hint3: 'echo "logger exam-complete" | at 20:30 && atq && atrm $(atq | awk \'{print $1}\')',
  solution: 'echo "logger exam-complete" | at 20:30 && atq && atrm $(atq | awk \'{print $1}\')',
  check: vm => {
    if (atQueueHas(vm, /logger exam-complete/)) return ok(['Job is queued in at (remove with atrm when asked).']);
    if (vm.atQueue.length === 0) return ok(['Queue is empty — the job was scheduled and removed correctly.']);
    return fail(['No trace of the job in the at queue — use: echo "logger exam-complete" | at 20:30']);
  },
};
const lab2: LabExercise = {
  id: 'd12l2',
  prompt: 'Give user maria a crontab entry that runs /root/backup.sh every day at 02:30. Open her crontab with crontab -e (the editor), write the line, and save.',
  hint1: 'Five time fields then the command: m h dom mon dow command.',
  hint2: '02:30 → minute 30, hour 2, rest wildcards: 30 2 * * * /root/backup.sh',
  hint3: 'crontab -e -u maria  →  line: 30 2 * * * /root/backup.sh  →  Ctrl+S to save',
  solution: 'crontab -e -u maria   # line: 30 2 * * * /root/backup.sh',
  check: vm => {
    if (cronContent(vm, 'maria', /(^|\n)30\s+2\s+\*\s+\*\s+\*\s+\/root\/backup\.sh/)) return ok(['maria\'s crontab runs backup.sh daily at 02:30.']);
    if (cronContent(vm, 'maria', /backup\.sh/)) return partially(['backup.sh is scheduled but the time fields are wrong — format: 30 2 * * * /root/backup.sh']);
    return fail(['No crontab for maria. Use crontab -e -u maria, add the line, and SAVE the editor.']);
  },
};
const lab3: LabExercise = {
  id: 'd12l3',
  prompt: 'Create the system-wide schedule file /etc/cron.d/diskcheck containing: 0 3 * * * root /usr/local/bin/diskcheck.sh (remember the username field!).',
  hint1: '/etc/cron.d files have SIX fields — the username comes after the 5 time fields.',
  hint2: 'echo "0 3 * * * root /usr/local/bin/diskcheck.sh" > /etc/cron.d/diskcheck',
  hint3: 'echo "0 3 * * * root /usr/local/bin/diskcheck.sh" > /etc/cron.d/diskcheck',
  solution: 'echo "0 3 * * * root /usr/local/bin/diskcheck.sh" > /etc/cron.d/diskcheck',
  check: vm => {
    if (!fileHasContent(vm, '/etc/cron.d/diskcheck', '')) return fail(['/etc/cron.d/diskcheck does not exist. Create it with a redirect or an editor.']);
    if (fileMatches(vm, '/etc/cron.d/diskcheck', /(^|\n)0\s+3\s+\*\s+\*\s+\*\s+root\s+\/usr\/local\/bin\/diskcheck\.sh/)) return ok(['cron.d file present with the 6-field syntax (username included).']);
    return fail(['File exists but the line is wrong — cron.d needs: 0 3 * * * root /usr/local/bin/diskcheck.sh (username = field 6).']);
  },
};
const lab4: LabExercise = {
  id: 'd12l4',
  prompt: 'Create a systemd TIMER pair: /etc/systemd/system/labbackup.service (Type=oneshot, ExecStart=/root/labbackup.sh) and /etc/systemd/system/labbackup.timer (OnCalendar=Fri 02:00:00, Persistent=true, [Install] WantedBy=timers.target). Enable it so it fires after every reboot AND is active now.',
  hint1: 'Write BOTH unit files first, then daemon-reload, then enable --now the .timer only.',
  hint2: 'systemctl daemon-reload && systemctl enable --now labbackup.timer',
  hint3: 'vim /etc/systemd/system/labbackup.service  +  vim /etc/systemd/system/labbackup.timer  →  systemctl daemon-reload && systemctl enable --now labbackup.timer',
  solution: 'systemctl daemon-reload && systemctl enable --now labbackup.timer',
  configFiles: [
    { path: '/etc/systemd/system/labbackup.service', content: '[Unit]\nDescription=Lab backup job\n\n[Service]\nType=oneshot\nExecStart=/root/labbackup.sh\n\n[Install]\nWantedBy=multi-user.target\n' },
    { path: '/etc/systemd/system/labbackup.timer', content: '[Unit]\nDescription=Run labbackup on schedule\n\n[Timer]\nOnCalendar=Fri 02:00:00\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n' },
  ],
  check: vm => {
    const t = vm.timers['labbackup.timer'];
    const unit = timerUnitFileOk(vm, 'labbackup.timer');
    if (t?.enabled && t.active && unit) return ok(['Timer enabled (survives reboot), active now, and the unit file has an OnCalendar= entry.']);
    if (!unit) return fail(['/etc/systemd/system/labbackup.timer is missing or has no OnCalendar= line. Write the timer unit file.']);
    if (t?.active && !t?.enabled) return partially(['Timer is running but NOT enabled — without enable it never fires after reboot. Run systemctl enable labbackup.timer.']);
    if (t?.enabled && !t?.active) return partially(['Enabled but not started — use the combined form: systemctl enable --now labbackup.timer']);
    return fail(['Timer not found. Create both unit files, run systemctl daemon-reload, then systemctl enable --now labbackup.timer']);
  },
};
const lab5: LabExercise = {
  id: 'd12l5',
  prompt: 'Configure chrony to sync from the server ntp.lab.example.com using iburst (edit /etc/chrony.conf), restart the daemon, and verify with chronyc sources -v.',
  hint1: 'The line format: server HOSTNAME iburst. Append or replace a server line in /etc/chrony.conf.',
  hint2: 'After editing: systemctl restart chronyd, then chronyc sources -v.',
  hint3: 'echo "server ntp.lab.example.com iburst" >> /etc/chrony.conf && systemctl restart chronyd && chronyc sources -v',
  solution: 'echo "server ntp.lab.example.com iburst" >> /etc/chrony.conf && systemctl restart chronyd && chronyc sources -v',
  check: vm => {
    const confOk = fileMatches(vm, '/etc/chrony.conf', /(^|\n)server\s+ntp\.lab\.example\.com\s+.*iburst/);
    const active = svcActive(vm, 'chronyd');
    if (confOk && active) return ok(['chrony.conf has the server ... iburst line and chronyd picked it up.']);
    if (!confOk) return fail(['/etc/chrony.conf has no "server ntp.lab.example.com iburst" line. Append it with an editor or echo >>.']);
    return { functionOk: false, persistOk: true, messages: ['Config is right but the daemon is not running — systemctl restart chronyd.'] };
  },
};
const lab6: LabExercise = {
  id: 'd12l6',
  prompt: 'A snapshot timer unit file already exists but was never enabled — that is why nothing ran after the last reboot. Enable it so it fires after every reboot and start it now. Verify with systemctl list-timers.',
  hint1: 'The unit file already exists — enable AND start in one command.',
  hint2: 'systemctl enable --now snapshot.timer — enable alone (without --now) would wait for the next boot.',
  hint3: 'systemctl enable --now snapshot.timer && systemctl list-timers',
  solution: 'systemctl enable --now snapshot.timer',
  setup: vm => {
    vm.files['/etc/systemd/system/snapshot.timer'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '[Unit]\nDescription=Snapshot schedule\n\n[Timer]\nOnCalendar=daily\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n' };
  },
  check: vm => {
    const t = vm.timers['snapshot.timer'];
    if (t?.enabled && t.active) return ok(['snapshot.timer is enabled (boot-safe) and active.']);
    if (t?.active && !t?.enabled) return partially(['Started but not enabled — it will be dead after the next reboot. systemctl enable snapshot.timer']);
    return fail(['Timer not enabled. Run: systemctl enable --now snapshot.timer']);
  },
};

// ---------------- Quiz builders ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const cmd = rng.pick(['logger sync-complete', 'touch /root/exam-done', 'systemctl restart tuned']);
  const time = rng.pick(['20:30', '09:15', '23:45']);
  return {
    id: 'd12q-at',
    title: 'Schedule a one-shot at job',
    prompt: `Schedule the command "${cmd}" to run once at ${time} using the at scheduler (feed it from a pipeline).`,
    points: 10, domain: 'Task scheduling & time sync',
    hints: ['echo "command" | at TIME feeds at without the interactive prompt.', `echo "${cmd}" | at ${time}`],
    solution: `echo "${cmd}" | at ${time}`,
    check: (pre, post) => {
      const re = new RegExp(cmd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const queued = atQueueHas(pre, re);
      const kept = atQueueHas(post, re);
      if (queued && kept) return ok(['Job is in the at queue.']);
      return fail([`No at job containing "${cmd}" — use: echo "${cmd}" | at ${time}`]);
    },
  };
};

const b2: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  const min = rng.cronMinute();
  const hr = rng.cronHour();
  const cmd = '/usr/local/bin/report.sh';
  const re = new RegExp(`(^|\\n)${min}\\s+${hr}\\s+\\*\\s+\\*\\s+\\*\\s+${cmd.replace(/\//g, '\\/')}`);
  return {
    id: 'd12q-crontab',
    title: `User crontab entry for ${user}`,
    prompt: `User ${user} must run ${cmd} every day at ${String(hr).padStart(2, '0')}:${String(min).padStart(2, '0')}. Create the entry in ${user}'s crontab with crontab -e (save the editor!).`,
    points: 10, domain: 'Task scheduling & time sync',
    hints: ['5 fields then command: minute hour dom mon dow command.', `Line: ${min} ${hr} * * * ${cmd} — for user: crontab -e -u ${user}`],
    solution: `echo "${min} ${hr} * * * ${cmd}" | crontab -u ${user} -`,
    check: (pre, post) => {
      const okPre = cronContent(pre, user, re);
      const okPost = cronContent(post, user, re);
      if (okPre && okPost) return ok([`crontab for ${user} fires daily at ${hr}:${min}.`]);
      if (cronContent(pre, user, new RegExp(cmd.replace(/\//g, '\\/')))) return partially(['Command is scheduled but the time fields are wrong — format: m h dom mon dow command.']);
      return fail([`No matching crontab for ${user}. Use crontab -e -u ${user} and save: ${min} ${hr} * * * ${cmd}`]);
    },
  };
};

const b3: TaskBuilder = (rng: RNG) => {
  const min = rng.cronMinute();
  const hr = rng.cronHour();
  const dom = rng.dayOfMonth();
  const cmd = '/usr/local/bin/archive.sh';
  const re = new RegExp(`(^|\\n)${min}\\s+${hr}\\s+${dom}\\s+\\*\\s+\\*\\s+${cmd.replace(/\//g, '\\/')}`);
  return {
    id: 'd12q-monthly',
    title: 'Monthly crontab job',
    prompt: `Schedule ${cmd} to run on day ${dom} of every month at ${hr}:${min}, as a job in root's own crontab (crontab -e as root).`,
    points: 10, domain: 'Task scheduling & time sync',
    hints: ['Day-of-month is field 3; month and day-of-week stay *.', `Line: ${min} ${hr} ${dom} * * ${cmd}`],
    solution: `echo "${min} ${hr} ${dom} * * ${cmd}" | crontab -`,
    check: (pre, post) => {
      const okPre = cronContent(pre, 'root', re);
      const okPost = cronContent(post, 'root', re);
      if (okPre && okPost) return ok([`Monthly job scheduled for day ${dom} at ${hr}:${min}.`]);
      return fail([`No matching entry in root's crontab. Required line: ${min} ${hr} ${dom} * * ${cmd}`]);
    },
  };
};

const b4: TaskBuilder = (rng: RNG) => {
  const name = `report${rng.int(10, 99)}`;
  return {
    id: 'd12q-timer',
    title: 'Create and enable a systemd timer',
    prompt: `Create /etc/systemd/system/${name}.service (Type=oneshot, ExecStart=/root/report.sh) and /etc/systemd/system/${name}.timer with OnCalendar=Fri 02:00:00 and Persistent=true ([Install] WantedBy=timers.target). Reload systemd, then enable the timer so it survives reboot and runs now.`,
    points: 10, domain: 'Task scheduling & time sync',
    hints: ['Write BOTH unit files; only the .timer gets enabled.', `systemctl daemon-reload && systemctl enable --now ${name}.timer`],
    solution: `echo -e '[Unit]\\nDescription=Report job\\n\\n[Service]\\nType=oneshot\\nExecStart=/root/report.sh\\n' > /etc/systemd/system/${name}.service && echo -e '[Unit]\\nDescription=Run report on schedule\\n\\n[Timer]\\nOnCalendar=Fri 02:00:00\\nPersistent=true\\n\\n[Install]\\nWantedBy=timers.target\\n' > /etc/systemd/system/${name}.timer && systemctl daemon-reload && systemctl enable --now ${name}.timer`,
    configFiles: [
      { path: `/etc/systemd/system/${name}.service`, content: `[Unit]\nDescription=Report job\n\n[Service]\nType=oneshot\nExecStart=/root/report.sh\n\n[Install]\nWantedBy=multi-user.target\n` },
      { path: `/etc/systemd/system/${name}.timer`, content: `[Unit]\nDescription=Run report on schedule\n\n[Timer]\nOnCalendar=Fri 02:00:00\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n` },
    ],
    check: (pre, post) => {
      const running = timerEnabled(pre, `${name}.timer`);
      const unit = timerUnitFileOk(pre, `${name}.timer`);
      const kept = timerEnabled(post, `${name}.timer`);
      if (running && unit && kept) return ok(['Timer enabled, active, and the unit file survives reboot.']);
      if (running && !unit) return partially(['Timer running but the unit file lacks OnCalendar= — check the .timer file.']);
      if (!running && unit) return fail([`Unit file exists but the timer is not enabled/started — systemctl enable --now ${name}.timer (enable alone is not enough).`]);
      return fail([`No enabled timer ${name}.timer. Create the unit files, daemon-reload, then enable --now.`]);
    },
  };
};

const b5: TaskBuilder = (rng: RNG) => {
  const server = rng.pick(['time.rhcn.dev', 'ntp.lab.example.com', '172.25.254.254']);
  const re = new RegExp(`(^|\\n)server\\s+${server.replace(/\./g, '\\.')}\\s+.*iburst`);
  return {
    id: 'd12q-chrony',
    title: 'Point chrony at an NTP server',
    prompt: `Configure time synchronization: /etc/chrony.conf must contain "server ${server} iburst". Restart chronyd afterwards and confirm with chronyc sources -v.`,
    points: 10, domain: 'Task scheduling & time sync',
    hints: ['Append the server line to /etc/chrony.conf — iburst is REQUIRED by the task.', `echo "server ${server} iburst" >> /etc/chrony.conf && systemctl restart chronyd`],
    solution: `echo "server ${server} iburst" >> /etc/chrony.conf && systemctl restart chronyd && chronyc sources -v`,
    check: (pre, post) => {
      const conf = fileMatches(pre, '/etc/chrony.conf', re) && fileMatches(post, '/etc/chrony.conf', re);
      const active = svcActive(pre, 'chronyd');
      if (conf && active) return ok(['Server line with iburst is in place and chronyd is running.']);
      if (!conf) return fail([`/etc/chrony.conf lacks "server ${server} iburst". Append it, then systemctl restart chronyd.`]);
      return { functionOk: false, persistOk: true, messages: ['Config saved but the daemon did not pick it up — systemctl restart chronyd.'] };
    },
  };
};

const b6: TaskBuilder = (rng: RNG) => {
  const file = rng.pick(['sysreport', 'diskcheck', 'logtrim']);
  const min = rng.cronMinute();
  const hr = rng.cronHour();
  const line = `${min} ${hr} * * * root /usr/local/bin/${file}.sh`;
  return {
    id: 'd12q-cron-d',
    title: 'System-wide /etc/cron.d entry',
    prompt: `Create the file /etc/cron.d/${file} that runs /usr/local/bin/${file}.sh as root every day at ${hr}:${min}. Remember: /etc/cron.d entries include a USERNAME field.`,
    points: 10, domain: 'Task scheduling & time sync',
    hints: ['Six fields in cron.d: m h dom mon dow USER command.', `echo "${line}" > /etc/cron.d/${file}`],
    solution: `echo "${line}" > /etc/cron.d/${file}`,
    check: (pre, post) => {
      const esc = (s: string) => s.replace(/\*/g, '\\*').replace(/\//g, '\\/');
      const re = new RegExp(`(^|\\n)${esc(String(min))}\\s+${esc(String(hr))}\\s+${esc('*')}\\s+${esc('*')}\\s+${esc('*')}\\s+root\\s+\\/usr\\/local\\/bin\\/${file}\\.sh`);
      const okPre = fileMatches(pre, `/etc/cron.d/${file}`, re);
      const okPost = fileMatches(post, `/etc/cron.d/${file}`, re);
      if (okPre && okPost) return ok([`/etc/cron.d/${file} has the correct 6-field line.`]);
      if (fileHasContent(pre, `/etc/cron.d/${file}`, `${file}.sh`)) return partially(['File exists but the line is wrong — cron.d needs the username as field 6: ' + line]);
      return fail([`/etc/cron.d/${file} not found or empty. Required line: ${line}`]);
    },
  };
};

const modules: Module[] = [
  { id: 'd12m1', title: 'at, cron & crontab', slides: [s1a, s1b], examples: [e1], labs: [lab1, lab2, lab3],
    warmups: [
      {
        id: 'd12m1w1', kind: 'build',
        prompt: 'Build the command that schedules the one-shot job "logger exam-done" for 20:30 tonight without opening the interactive at> prompt.',
        tiles: ['echo', '"logger exam-done"', '|', 'at', '20:30'],
        answer: ['echo', '"logger exam-done"', '|', 'at', '20:30'],
        distractors: ['>>', 'cron', 'atq', '-u root'],
        explain: 'Piping the command into `at 20:30` feeds it on stdin, avoiding the interactive at> prompt. Verify the queued job (and get its id) with `atq`, remove it with `atrm ID`.',
      },
      {
        id: 'd12m1w2', kind: 'missing',
        prompt: 'As root, you must create a crontab entry for user maria. Complete the command that opens her crontab for editing.',
        broken: 'crontab -e [ ___ ] maria',
        options: ['-u', '--user', '-U', '-l', '-r'],
        explain: 'Root editing ANOTHER user\'s crontab must pass `-u maria`; without it you edit root\'s own crontab and maria never gets the job. Verify afterwards with `crontab -l -u maria`.',
      },
      {
        id: 'd12m1w3', kind: 'mistake',
        prompt: 'Task: run /root/backup.sh every day at 02:30 from a user crontab. One of these two lines does that — the other will never fire at 02:30. Tap the broken line.',
        badCmd: '30 2 * * * /root/backup.sh\n2 30 * * * /root/backup.sh',
        answerLine: '2 30 * * * /root/backup.sh',
        explain: 'Field order is minute hour dom mon dow. `30 2` = minute 30, hour 2 (02:30). `2 30` puts 30 in the HOUR field (0-23), which is invalid — cron rejects it or never runs the job.',
      },
      {
        id: 'd12m1w4', kind: 'chain',
        prompt: 'In ONE line: queue a one-shot job that runs "logger sync-done" at 20:30, then list the queue to confirm the job id.',
        tiles: ['echo', '"logger sync-done"', '|', 'at', '20:30', '&&', 'atq'],
        answer: ['echo', '"logger sync-done"', '|', 'at', '20:30', '&&', 'atq'],
        distractors: ['atrm', 'cron', '&', 'tee'],
        explain: '`echo "cmd" | at 20:30` schedules it; `atq` prints the queue with job ids — the id you would pass to `atrm` if the task also asks to remove the job.',
      },
    ] },
  { id: 'd12m2', title: 'systemd timers & chrony', slides: [s2a, s2b], examples: [e2], labs: [lab4, lab5, lab6],
    warmups: [
      {
        id: 'd12m2w1', kind: 'missing',
        prompt: 'The unit files backup.service and backup.timer exist. Complete the command so the timer is enabled (survives reboot) AND starts immediately.',
        broken: 'systemctl [ ___ ] backup.timer',
        options: ['enable --now', 'start', 'enable', 'daemon-reload', 'restart'],
        explain: '`enable --now` does both halves: `enable` creates the symlink so it fires after every reboot, `--now` starts it immediately. Plain `start` dies at the next reboot; plain `enable` waits for one.',
      },
      {
        id: 'd12m2w2', kind: 'mistake',
        prompt: 'Task: schedule backup.service with a .timer. Both unit files exist and daemon-reload already ran. One of these two lines is wrong — tap it.',
        badCmd: 'systemctl enable --now backup.service\nsystemctl enable --now backup.timer',
        answerLine: 'systemctl enable --now backup.service',
        explain: 'You enable the TIMER, not the service: the .timer holds the OnCalendar schedule and fires the Type=oneshot .service at those times. Enabling the .service instead would run the backup once at every boot.',
      },
      {
        id: 'd12m2w3', kind: 'chain',
        prompt: 'In ONE line: add "server ntp.lab.example.com iburst" to /etc/chrony.conf and make chronyd pick up the new setting.',
        tiles: ['echo', '"server ntp.lab.example.com iburst"', '>>', '/etc/chrony.conf', '&&', 'systemctl', 'restart', 'chronyd'],
        answer: ['echo', '"server ntp.lab.example.com iburst"', '>>', '/etc/chrony.conf', '&&', 'systemctl', 'restart', 'chronyd'],
        distractors: ['>', 'reload', 'chronyd.service', 'systemctl daemon-reload'],
        explain: '`>>` appends the server line, then `systemctl restart chronyd` forces the daemon to re-read /etc/chrony.conf — editing the file alone changes nothing until restart. `iburst` lets the first sync finish in seconds.',
      },
      {
        id: 'd12m2w4', kind: 'build',
        prompt: 'Build the command that verifies which NTP source chronyd is synchronized to (look for the ^* marker).',
        tiles: ['chronyc', 'sources', '-v'],
        answer: ['chronyc', 'sources', '-v'],
        distractors: ['chronyd', 'timedatectl set-ntp', 'datectl', '--sync'],
        explain: '`chronyc sources -v` lists the configured time sources; the `^*` marker means the clock is synchronized to that source. It is the standard verify step after editing /etc/chrony.conf.',
      },
    ] },
];

export const day12: Day = {
  day: 12,
  title: 'Task Scheduling & Time Sync (at, cron, systemd timers, chrony)',
  domains: ['Task scheduling & time sync'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6],
  quizCount: 8,
};
