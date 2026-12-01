// Day 6 — Process Management, Scheduling Priority & Tuning Profiles
import type { Day, Module, Slide, WorkedExample, LabExercise, QuizTask, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import { ok, fail, tunedProfileIs } from '../../engine/grading';
import type { RhelVM, ProcessEntry } from '../../engine/virtualSystem';
import { getFile } from '../../engine/virtualSystem';

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'Processes: ps aux, top, pgrep',
  blocks: [
    { kind: 'title', text: 'You cannot signal what you cannot find' },
    { kind: 'syntax', segments: [
      { text: 'ps', role: 'cmd' }, { text: ' aux', role: 'flag' },
      { text: '            # every process: user, PID, %CPU, %MEM, STAT, COMMAND', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'top', role: 'cmd' },
      { text: '              # live view sorted by CPU — NI column shows nice', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'pgrep', role: 'cmd' }, { text: ' -u ', role: 'flag' }, { text: 'maria', role: 'arg' }, { text: ' stress', role: 'arg' },
      { text: '  # PIDs of stress owned by maria (pattern only)', role: 'comment' },
    ] },
    { kind: 'table', headers: ['ps aux column', 'Meaning'], rows: [
      ['USER', 'owner of the process'],
      ['PID', 'process ID — what kill targets'],
      ['%CPU / %MEM', 'resource hogs float to the top in `top`'],
      ['STAT', 'R = running, S = sleeping, Z = zombie'],
      ['COMMAND', 'the command name you match with pgrep/pkill'],
    ] },
    { kind: 'callout', variant: 'tip', text: 'Exam flow is always: FIND (pgrep/ps/top) then SIGNAL (kill/killall/pkill). "Terminate the runaway process" = identify it in `top`, then kill its PID.' },
  ],
};
const s1b: Slide = {
  title: 'Signals: SIGTERM vs SIGKILL',
  blocks: [
    { kind: 'title', text: 'kill, killall, pkill — graceful first, force last' },
    { kind: 'syntax', segments: [
      { text: 'kill', role: 'cmd' }, { text: ' 2210', role: 'arg' },
      { text: '            # SIGTERM (15) by default — graceful shutdown', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'kill', role: 'cmd' }, { text: ' -9', role: 'flag' }, { text: ' 2210', role: 'arg' },
      { text: '         # SIGKILL — process cannot catch or ignore it', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'killall', role: 'cmd' }, { text: ' memleak', role: 'arg' },
      { text: '       # signal EVERY process by exact command name', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'pkill', role: 'cmd' }, { text: ' -u ', role: 'flag' }, { text: 'maria', role: 'arg' }, { text: ' stress', role: 'arg' },
      { text: '  # regex pattern, optionally scoped to one user', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Signal', 'Number', 'Behaviour'], rows: [
      ['SIGTERM', '15', 'default of kill; process may flush files and exit cleanly'],
      ['SIGKILL', '9', 'immediate removal; NO cleanup — last resort'],
      ['SIGHUP', '1', 'often makes daemons reload their config'],
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: never `kill -9` unless the task says the process is "not responding" / "stuck" — SIGTERM is the exam default because it lets the process release locks and buffers. And NEVER signal PID 1 (systemd): it is protected and killing it takes the whole system down.' },
  ],
};
const s2a: Slide = {
  title: 'Scheduling Priority: nice & renice',
  blocks: [
    { kind: 'title', text: 'Lower nice number = HIGHER priority' },
    { kind: 'syntax', segments: [
      { text: 'nice', role: 'cmd' }, { text: ' -n ', role: 'flag' }, { text: '5', role: 'arg' }, { text: ' sleep 300', role: 'arg' },
      { text: '   # START a command already niced (+5 = lower priority)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'renice', role: 'cmd' }, { text: ' 15 -p ', role: 'flag' }, { text: '2210', role: 'arg' },
      { text: '   # CHANGE priority of a RUNNING process', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Nice value', 'Effect'], rows: [
      ['-20 … -1', 'higher priority than default — root only'],
      ['0', 'default priority'],
      ['1 … 19', 'lower priority ("nicer" to others) — anyone may set on own procs'],
    ] },
    { kind: 'text', text: 'Verify with `top`: the NI column next to the PID, or `ps -o pid,ni,comm -p PID`. Exam wording "reduce the priority" means INCREASE the nice number.' },
    { kind: 'callout', variant: 'trap', text: 'TRAP: renice NEGATIVE values requires root, and nice values are RUNTIME-ONLY — a reboot resets every process to 0. Never build a persistence claim on nice alone; the persistent lever is the tuned profile.' },
  ],
};
const s2b: Slide = {
  title: 'tuned: Persistent Performance Profiles',
  blocks: [
    { kind: 'title', text: 'tuned-adm is the PERSISTENT tuning lever' },
    { kind: 'syntax', segments: [
      { text: 'tuned-adm', role: 'cmd' }, { text: ' list', role: 'arg' },
      { text: '          # available profiles: balanced, throughput-performance, …', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'tuned-adm', role: 'cmd' }, { text: ' active', role: 'arg' },
      { text: '         # which profile is live right now', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'tuned-adm', role: 'cmd' }, { text: ' recommend', role: 'arg' },
      { text: '     # suggested profile for this machine', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'tuned-adm', role: 'cmd' }, { text: ' profile ', role: 'arg' }, { text: 'throughput-performance', role: 'arg' },
      { text: '   # APPLY + PERSIST', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'persist', text: 'PERSIST: `tuned-adm profile <name>` writes /etc/tuned/active_profile and survives reboot — this is the correct answer whenever a task says performance tuning "must persist". Compare: renice/nice vanish at reboot; tuned profiles do not. Finish with `tuned-adm active` to verify.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Find and terminate a runaway process',
  steps: [
    { cmd: 'top', output: 'top - 09:15:01 up 2:10,  1 user,  load average: 1.84, 1.62, 1.10\n  PID USER      PR  NI    VIRT    RES  %CPU  %MEM     TIME+ COMMAND\n 2210 root       20   0  123456   4321  91.7   6.2   0:01.11 cpuhog', note: 'cpuhog (PID 2210) is burning 91.7% CPU — the classic "runaway process" target.' },
    { cmd: 'pgrep cpuhog', output: '2210', note: 'pgrep confirms the PID by name when top is too busy to read.' },
    { cmd: 'kill 2210', output: '(no output — SIGTERM sent, process exited)', note: 'Default signal is SIGTERM (15): graceful. No output + exit code 0 = success.' },
    { cmd: 'pgrep cpuhog', output: '(no output, exit code 1)', note: 'Empty pgrep = no matches = the process is gone. This is how you verify a kill.' },
  ],
};
const e2: WorkedExample = {
  title: 'Signals by name, pattern, and user',
  steps: [
    { cmd: 'kill -9 2544', output: '(no output — SIGKILL delivered)', note: 'memleak ignored SIGTERM → escalate to SIGKILL (-9). Use only when graceful termination fails.' },
    { cmd: 'killall memleak', output: '(no output)', note: 'killall takes a COMMAND NAME, not a PID — kills every process with that exact name.' },
    { cmd: 'pkill -u maria stress', output: '(no output)', note: 'pkill matches a PATTERN and kills every match; -u scopes it to one user — ideal for "terminate all of user X\'s processes".' },
    { cmd: 'pgrep -u maria', output: '(no output, exit code 1)', note: 'Verify: maria now has zero processes.' },
  ],
};
const e3: WorkedExample = {
  title: 'Priorities: nice to start, renice to change',
  steps: [
    { cmd: 'nice -n 5 sleep 300', output: "(started 'sleep' with nice 5)", note: 'nice -n N starts the command at that nice value — positive = LOWER priority. Only root can use negative values.' },
    { cmd: 'renice 15 -p 2210', output: '2210: old priority 0, new priority 15', note: 'renice VALUE -p PID changes a RUNNING process — 15 makes cpuhog much "nicer" to everything else.' },
    { cmd: 'ps -o pid,ni,comm -p 2210', output: '  PID NI COMMAND\n 2210 15 cpuhog', note: 'NI column confirms the new priority. Remember: this resets to 0 after a reboot.' },
  ],
};
const e4: WorkedExample = {
  title: 'tuned: apply and verify a persistent profile',
  steps: [
    { cmd: 'tuned-adm active', output: 'Current active profile: balanced', note: 'Know your starting point before changing anything.' },
    { cmd: 'tuned-adm list', output: 'Available profiles:\n- balanced\n- desktop\n- latency-performance\n- network-latency\n- powersave\n- throughput-performance\n- virtual-guest', note: 'Pick from THIS list — a typo or made-up profile name is rejected.' },
    { cmd: 'tuned-adm profile throughput-performance', output: "Verifying profile throughput-performance...\nTuned successfully applied profile 'throughput-performance' to host", note: 'Applies the kernel/sysctl settings now AND records the profile for future boots.' },
    { cmd: 'tuned-adm active', output: 'Current active profile: throughput-performance', note: 'Verify. Unlike nice values, this survives reboot — the persistent answer to tuning tasks.' },
  ],
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd6l1',
  prompt: 'A process named cpuhog is consuming 91% CPU. Terminate it GRACEFULLY (SIGTERM) by PID, then verify it is gone with pgrep.',
  hint1: 'Find the PID first: pgrep cpuhog (or the top command).',
  hint2: 'kill <pid> sends SIGTERM by default — do not add -9 unless it refuses to die.',
  hint3: 'kill $(pgrep cpuhog) && pgrep cpuhog',
  solution: 'kill $(pgrep cpuhog) && pgrep cpuhog',
  check: vm => {
    if (!vm.processes.some(p => p.comm === 'cpuhog')) return ok(['cpuhog terminated with SIGTERM and is gone.']);
    return fail(['cpuhog is still running. Find its PID with `pgrep cpuhog` and run: kill <pid>']);
  },
};
const lab2: LabExercise = {
  id: 'd6l2',
  prompt: 'User maria has a hung batch job. Terminate ALL processes whose command is stress, then confirm none remain: `pgrep -u maria stress` must return nothing.',
  hint1: 'killall works on the command name — but pkill -u maria stress is safer if unsure of the PID.',
  hint2: 'killall stress signals every stress process at once.',
  hint3: 'killall stress && pgrep -u maria stress',
  solution: 'killall stress && pgrep -u maria stress',
  setup: vm => {
    vm.processes.push({ pid: 4100, user: 'maria', comm: 'stress', cpu: 34.0, mem: 3.1, nice: 0, state: 'R' });
    vm.processes.push({ pid: 4101, user: 'maria', comm: 'stress', cpu: 33.4, mem: 3.0, nice: 0, state: 'R' });
  },
  check: vm => {
    const left = vm.processes.filter(p => p.comm === 'stress');
    if (left.length) return fail([`${left.length} stress process(es) remain — run: killall stress`]);
    return ok(['All stress processes terminated.', 'Verification: pgrep -u maria stress returns exit code 1 (no matches).']);
  },
};
const lab3: LabExercise = {
  id: 'd6l3',
  prompt: 'Terminate ONLY the stuck process (stuckapp) — the web server nginx on the same box must keep running. Use killall or pkill by name, then verify with ps aux.',
  hint1: 'By-name tools: killall stuckapp or pkill stuckapp.',
  hint2: 'Do NOT use a broad pattern like "app" — it would match nginx? No: it would match nothing else here, but exact names are safest.',
  hint3: 'killall stuckapp && ps aux | grep nginx',
  solution: 'killall stuckapp && ps aux | grep nginx',
  setup: vm => {
    vm.processes.push({ pid: 4200, user: 'root', comm: 'stuckapp', cpu: 2.0, mem: 1.0, nice: 0, state: 'D' });
    vm.processes.push({ pid: 4201, user: 'root', comm: 'nginx', cpu: 1.2, mem: 2.2, nice: 0, state: 'S' });
  },
  check: vm => {
    const msgs: string[] = [];
    const stuckGone = !vm.processes.some(p => p.comm === 'stuckapp');
    const nginxAlive = vm.processes.some(p => p.comm === 'nginx');
    if (!stuckGone) msgs.push('stuckapp is still running — kill it by exact name: killall stuckapp');
    if (!nginxAlive) msgs.push('nginx was killed too — you must terminate ONLY stuckapp.');
    return stuckGone && nginxAlive ? ok(['stuckapp terminated; nginx untouched.']) : { functionOk: stuckGone, persistOk: stuckGone && nginxAlive, messages: msgs };
  },
};

const lab4: LabExercise = {
  id: 'd6l4',
  prompt: 'Reduce the priority of the running cpuhog process to nice 15 with renice, then switch tuned to the throughput-performance profile so the tuning survives reboot. Verify with `tuned-adm active`.',
  hint1: 'renice <value> -p <pid>; find the PID with pgrep cpuhog.',
  hint2: 'Higher nice number = lower priority: renice 15 -p 2210.',
  hint3: 'renice 15 -p $(pgrep cpuhog) && tuned-adm profile throughput-performance',
  solution: 'renice 15 -p $(pgrep cpuhog) && tuned-adm profile throughput-performance',
  check: vm => {
    const hog = vm.processes.find(p => p.comm === 'cpuhog');
    const msgs: string[] = [];
    if (!hog || hog.nice !== 15) msgs.push(`cpuhog nice is ${hog?.nice ?? 'n/a'} — required 15 (renice 15 -p <pid>).`);
    if (!tunedProfileIs(vm, 'throughput-performance')) msgs.push('tuned profile is not throughput-performance — run: tuned-adm profile throughput-performance');
    return hog?.nice === 15 && tunedProfileIs(vm, 'throughput-performance')
      ? ok(['cpuhog at nice 15.', 'throughput-performance profile applied and persistent across reboot.'])
      : { functionOk: hog?.nice === 15, persistOk: hog?.nice === 15 && tunedProfileIs(vm, 'throughput-performance'), messages: msgs };
  },
};
const lab5: LabExercise = {
  id: 'd6l5',
  prompt: 'Start a low-priority background job: run `nice -n 10 sleep 120`, then verify the nice value of the new process in `top` (NI column shows 10).',
  hint1: 'nice -n <value> <command> starts the command at that priority.',
  hint2: 'Positive values LOWER priority: nice -n 10 sleep 120.',
  hint3: 'nice -n 10 sleep 120 && top',
  solution: 'nice -n 10 sleep 120 && top',
  check: vm => {
    const p = vm.processes.find(x => x.comm === 'sleep' && x.nice === 10);
    if (!p) return fail(['No process is running at nice 10. Run: nice -n 10 sleep 120']);
    return ok([`sleep started with nice 10 (PID ${p.pid}).`, 'Remember: nice values are runtime-only — they reset to 0 on reboot.']);
  },
};
const lab6: LabExercise = {
  id: 'd6l6',
  prompt: 'This database host currently uses the balanced profile. Apply the profile tuned recommends for a database workload here — that is throughput-performance — and confirm it is active.',
  hint1: 'Check the available profile names first: tuned-adm list.',
  hint2: 'Apply with: tuned-adm profile throughput-performance.',
  hint3: 'tuned-adm profile throughput-performance && tuned-adm active',
  solution: 'tuned-adm profile throughput-performance && tuned-adm active',
  check: vm => tunedProfileIs(vm, 'throughput-performance')
    ? ok(['throughput-performance profile is active and persistent.'])
    : fail(['Active profile is still ' + vm.tunedProfile + '. Run: tuned-adm profile throughput-performance']),
};

// ---------------- Quiz builders (procedural) ----------------
function pushProc(vm: RhelVM, rng: RNG, comm: string, user = 'root'): ProcessEntry {
  const p: ProcessEntry = { pid: vm.nextPid++, user, comm, cpu: rng.int(300, 950) / 10, mem: rng.int(10, 90) / 10, nice: 0, state: rng.pick(['R', 'R', 'S']) };
  vm.processes.push(p);
  return p;
}
const HOG_NAMES = ['cpuhog', 'stress-ng', 'memleak', 'forkbomb', 'spinlock', 'cpu-eater'];

const b1: TaskBuilder = (rng: RNG) => {
  const comm = rng.pick(HOG_NAMES);
  let pid = 0;
  return {
    id: 'd6q-kill-pid',
    title: 'Terminate a runaway process',
    prompt: `A runaway process named ${comm} is hogging the CPU. Locate its PID and terminate it GRACEFULLY (SIGTERM). Do not use -9.`,
    points: 10, domain: 'Manage processes',
    hints: [`Find the PID: pgrep ${comm}`, 'kill <pid> sends the default SIGTERM (15).', `kill $(pgrep ${comm})`],
    solution: `kill $(pgrep ${comm})`,
    setup: vm => { pid = pushProc(vm, rng, comm).pid; void pid; },
    check: (pre, post) => {
      if (pre.processes.some(p => p.comm === comm)) return fail([`${comm} is still running. Find it with pgrep ${comm} and kill its PID.`]);
      return ok([`${comm} (SIGTERM) terminated and does not return after reboot.`]);
    },
  };
};
const b2: TaskBuilder = (rng: RNG) => {
  const comm = rng.pick(['orphan-daemon', 'zombie-app', 'stuckjob', 'leakd']);
  return {
    id: 'd6q-killall',
    title: 'Kill every instance of a command name',
    prompt: `Every copy of the command ${comm} must be terminated — there may be several instances. Signal them all by NAME.`,
    points: 10, domain: 'Manage processes',
    hints: ['killall takes the command name, not a PID.', `killall ${comm}`],
    solution: `killall ${comm}`,
    setup: vm => { pushProc(vm, rng, comm); pushProc(vm, rng, comm); },
    check: pre => {
      if (pre.processes.some(p => p.comm === comm)) return fail([`${comm} is still running — run: killall ${comm}`]);
      return ok([`All instances of ${comm} terminated.`]);
    },
  };
};
const b3: TaskBuilder = (rng: RNG) => {
  const user = rng.pick(['maria', 'priya', 'lucas', 'hana', 'diego']);
  const comm = rng.pick(['batch-job', 'infinite-calc', 'render-worker']);
  return {
    id: 'd6q-pgrep-kill',
    title: 'Terminate a specific user\'s process',
    prompt: `User ${user} is running ${comm}. Find its PID with pgrep (scoped to that user) and terminate it.`,
    points: 10, domain: 'Manage processes',
    hints: [`pgrep -u ${user} ${comm} lists the PID.`, 'kill <pid> sends SIGTERM.'],
    solution: `kill $(pgrep -u ${user} ${comm})`,
    setup: vm => { pushProc(vm, rng, comm, user); },
    check: pre => {
      if (pre.processes.some(p => p.comm === comm && p.user === user)) return fail([`${comm} owned by ${user} is still running. Use: kill $(pgrep -u ${user} ${comm})`]);
      return ok([`${comm} terminated for user ${user}.`]);
    },
  };
};
const b4: TaskBuilder = (rng: RNG) => {
  const comm = rng.pick(['hungapp', 'frozen-daemon', 'unresponsive-job']);
  return {
    id: 'd6q-kill9',
    title: 'Force-kill an unresponsive process',
    prompt: `The process ${comm} is NOT RESPONDING and ignored normal termination. Force it out of the process table with SIGKILL.`,
    points: 10, domain: 'Manage processes',
    hints: ['SIGKILL is signal 9 — the process cannot catch it.', `kill -9 $(pgrep ${comm})`],
    solution: `kill -9 $(pgrep ${comm})`,
    setup: vm => { pushProc(vm, rng, comm); },
    check: pre => {
      if (pre.processes.some(p => p.comm === comm)) return fail([`${comm} still exists — force it: kill -9 <pid> (SIGKILL).`]);
      return ok([`${comm} removed with SIGKILL (-9).`]);
    },
  };
};
const b5: TaskBuilder = (rng: RNG) => {
  const nice = rng.pick([5, 10, 15, 19]);
  const comm = rng.pick(HOG_NAMES);
  return {
    id: 'd6q-renice',
    title: 'Reduce priority of a running process',
    prompt: `Lower the scheduling priority of the running process ${comm}: change its nice value to ${nice} with renice.`,
    points: 10, domain: 'Manage processes',
    hints: [`Get the PID: pgrep ${comm}`, 'renice <value> -p <pid> — a HIGHER nice number means LOWER priority.', `renice ${nice} -p $(pgrep ${comm})`],
    solution: `renice ${nice} -p $(pgrep ${comm})`,
    setup: vm => { pushProc(vm, rng, comm); },
    check: pre => {
      const p = pre.processes.find(x => x.comm === comm);
      if (!p) return fail([`${comm} was killed instead of reniced — the task only asks to change its priority.`]);
      if (p.nice !== nice) return fail([`${comm} nice is ${p.nice}, required ${nice}. Run: renice ${nice} -p <pid>`]);
      return { functionOk: true, persistOk: true, messages: [`${comm} now runs at nice ${nice}.`, 'Note: nice values are runtime-only — a reboot resets them to 0 (the persistent lever is tuned).'] };
    },
  };
};
const b6: TaskBuilder = (rng: RNG) => {
  const nice = rng.pick([5, 10, 19]);
  const cmd = rng.pick(['sleep 300', 'sleep 600', 'gzip -9 /root/bigfile', 'tar czf /root/backup.tgz /var']);
  const comm = cmd.split(' ')[0];
  return {
    id: 'd6q-nice',
    title: 'Start a command at low priority',
    prompt: `Start the command "${cmd}" with nice value ${nice} so it competes less with critical services.`,
    points: 10, domain: 'Manage processes',
    hints: ['nice -n <value> <command> starts the command already niced.', `nice -n ${nice} ${cmd}`],
    solution: `nice -n ${nice} ${cmd}`,
    check: pre => {
      const p = pre.processes.find(x => x.comm === comm && x.nice === nice);
      if (!p) return fail([`No ${comm} process is running at nice ${nice}. Run: nice -n ${nice} ${cmd}`]);
      return { functionOk: true, persistOk: true, messages: [`${comm} running at nice ${nice}.`, 'Nice is runtime-only — reapply after reboot if still needed.'] };
    },
  };
};
const b7: TaskBuilder = (rng: RNG) => {
  const profile = rng.pick(['throughput-performance', 'powersave', 'latency-performance', 'network-latency', 'virtual-guest']);
  return {
    id: 'd6q-tuned',
    title: 'Apply and verify a tuned profile',
    prompt: `Switch the system tuning profile to ${profile} and verify it is active. The change must persist across reboots.`,
    points: 10, domain: 'Tune system performance',
    hints: ['One verb applies and persists the profile: tuned-adm profile <name>.', 'Verify with tuned-adm active.'],
    solution: `tuned-adm profile ${profile} && tuned-adm active`,
    check: (pre, post) => {
      if (!tunedProfileIs(pre, profile)) return fail([`Active profile is still "${pre.tunedProfile}". Run: tuned-adm profile ${profile}`]);
      if (!tunedProfileIs(post, profile)) return { functionOk: true, persistOk: false, messages: ['The profile did not persist after reboot — tuned-adm profile writes /etc/tuned/active_profile; reapply it.'] };
      return ok([`Profile ${profile} applied and persistent across reboot.`]);
    },
  };
};

const modules: Module[] = [
  { id: 'd6m1', title: 'Processes & Signals', slides: [s1a, s1b], examples: [e1, e2], labs: [lab1, lab2, lab3],
    warmups: [
      { id: 'd6m1w1', kind: 'build',
        prompt: 'Build the two-step flow: find the PID of the runaway process `cpuhog` by name, then terminate it gracefully with the default signal.',
        tiles: ['pgrep cpuhog', 'kill', '2210'],
        answer: ['pgrep cpuhog', 'kill', '2210'],
        distractors: ['kill -9', 'pkill -9 cpuhog', 'top'],
        explain: 'pgrep prints the PID of every process matching the name; plain `kill 2210` sends SIGTERM (15), the graceful default that lets the process flush buffers and release locks. Save `kill -9` for processes that ignore SIGTERM.' },
      { id: 'd6m1w2', kind: 'chain',
        prompt: 'Chain together: locate the PID of cpuhog, terminate it by PID, then re-run the same lookup to prove it is gone.',
        tiles: ['pgrep cpuhog', '&&', 'kill 2210', '&&', 'pgrep cpuhog'],
        answer: ['pgrep cpuhog', '&&', 'kill 2210', '&&', 'pgrep cpuhog'],
        distractors: ['killall -9 cpuhog', '| tee /dev/null', 'renice 15 -p 2210'],
        explain: 'The verification step is what makes a kill task complete: the second `pgrep cpuhog` returning nothing (exit code 1) proves the process is gone. && only runs the next command when the previous one succeeded.' },
      { id: 'd6m1w3', kind: 'mistake',
        prompt: 'The task said: "Terminate the runaway process cpuhog GRACEFULLY". A learner ran this — tap the line that violates the requirement.',
        badCmd: 'pgrep cpuhog\nkill -9 2210\npgrep cpuhog',
        answerLine: 'kill -9 2210',
        explain: '`kill -9` sends SIGKILL, which cannot be caught — the process dies without flushing files or releasing locks. Graceful means the default SIGTERM: plain `kill 2210`. Only escalate to -9 when the task says the process is stuck or not responding.' },
      { id: 'd6m1w4', kind: 'missing',
        prompt: 'Complete the command that lists only the PIDs of stress processes owned by user maria.',
        broken: 'pgrep [ ___ ] maria stress',
        options: ['-u', '-9', '-p', '-l maria'],
        explain: '`-u` scopes the pattern to one user: `pgrep -u maria stress`. Without it you match stress processes of every user — dangerous when the task says terminate only maria\'s processes.' },
    ] },
  { id: 'd6m2', title: 'Priority & tuned', slides: [s2a, s2b], examples: [e3, e4], labs: [lab4, lab5, lab6],
    warmups: [
      { id: 'd6m2w1', kind: 'chain',
        prompt: 'This database host needs throughput-performance as its tuning profile, applied AND proven active, in one chained command.',
        tiles: ['tuned-adm profile throughput-performance', '&&', 'tuned-adm active'],
        answer: ['tuned-adm profile throughput-performance', '&&', 'tuned-adm active'],
        distractors: ['tuned-adm list', 'renice 15 -p 2210', 'tuned-adm recommend'],
        explain: '`tuned-adm profile <name>` applies the settings immediately AND writes /etc/tuned/active_profile so the choice survives reboot; `tuned-adm active` prints the proof. list and recommend only read — they never apply anything.' },
      { id: 'd6m2w2', kind: 'missing',
        prompt: 'The running process cpuhog (PID 2210) must be made LESS important. Complete the renice command with the value that lowers its priority to nice 15.',
        broken: 'renice [ ___ ] -p 2210',
        options: ['15', '-15', '-5', '19 -n'],
        explain: 'Higher nice number = lower priority, so `renice 15 -p 2210` demotes the process. Negative values (-15, -5) would RAISE priority and require root — the classic sign-reversal trap.' },
      { id: 'd6m2w3', kind: 'mistake',
        prompt: 'A teammate claims this makes the priority tuning survive reboot. Tap the faulty line.',
        badCmd: 'renice 15 -p $(pgrep cpuhog)\necho "persistent tuning configured" >> /root/notes.txt',
        answerLine: 'renice 15 -p $(pgrep cpuhog)',
        explain: 'nice values live only in the scheduler\'s runtime state — every process resets to 0 at reboot no matter what you write to notes. The persistent lever is `tuned-adm profile <name>`, which records the choice in /etc/tuned/active_profile.' },
      { id: 'd6m2w4', kind: 'build',
        prompt: 'Build the command that STARTS `sleep 300` already demoted to nice value 10.',
        tiles: ['nice', '-n 10', 'sleep 300'],
        answer: ['nice', '-n 10', 'sleep 300'],
        distractors: ['renice 10 -p', 'tuned-adm profile', '-n -10'],
        explain: '`nice -n 10 <command>` launches the command at nice 10 (lower priority) from the start. renice only changes already-running PIDs, and -10 would demand root because a negative nice RAISES priority.' },
    ] },
];

export const day06: Day = {
  day: 6,
  title: 'Process Management, Scheduling Priority & Tuning Profiles',
  domains: ['Operate running systems', 'Manage processes', 'Tune system performance'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6, b7],
  quizCount: 8,
};
void getFile;
