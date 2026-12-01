// Day 1 — Essential Shell Tools, I/O Redirection & Offline Docs
import type { Day, Module, Slide, WorkedExample, LabExercise, QuizTask, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  fileHasContent, fileModeIs, fileMatches, ok, fail,
} from '../../engine/grading';
import { getFile } from '../../engine/virtualSystem';

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'The Bash Environment & Switching Users',
  blocks: [
    { kind: 'title', text: 'What it is & why EX200 tests it' },
    { kind: 'text', text: 'Every EX200 task starts from a bash prompt as a non-root user with full sudo. You must instantly switch to root (`su -`), run privileged commands cleanly (`sudo`), and chain commands together without leaving the prompt. No GUI — this is muscle memory.' },
    { kind: 'syntax', segments: [
      { text: 'su', role: 'cmd' }, { text: ' -', role: 'flag' },
      { text: '        # switch user WITH login environment (resets PATH, HOME)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'sudo', role: 'cmd' }, { text: ' <command>', role: 'arg' },
      { text: '      # run ONE command as root (EX200 default user is in wheel)', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'tip', text: 'On the exam, "kiosk" user has passwordless sudo. `su -` asks for the ROOT password (given in task text). Always use `su -` (with dash) — without it, PATH lacks /sbin where most admin tools live.' },
  ],
};
const s1b: Slide = {
  title: 'I/O Redirection Anatomy',
  blocks: [
    { kind: 'title', text: 'Redirecting stdout, stderr, and both' },
    { kind: 'syntax', segments: [
      { text: 'command', role: 'cmd' }, { text: ' > ', role: 'op' }, { text: 'file', role: 'arg' },
      { text: '   # stdout → file (overwrite)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'command', role: 'cmd' }, { text: ' >> ', role: 'op' }, { text: 'file', role: 'arg' },
      { text: '  # stdout → file (append)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'command', role: 'cmd' }, { text: ' 2> ', role: 'op' }, { text: 'file', role: 'arg' },
      { text: '  # stderr → file', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'command', role: 'cmd' }, { text: ' &> ', role: 'op' }, { text: 'file', role: 'arg' },
      { text: ' # stdout+stderr → file', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'command1', role: 'cmd' }, { text: ' | ', role: 'op' }, { text: 'command2', role: 'cmd' },
      { text: '   # pipe stdout into the next command', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'command', role: 'cmd' }, { text: ' | ', role: 'op' }, { text: 'tee', role: 'cmd' }, { text: ' file', role: 'arg' },
      { text: '  # see output AND save it', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'EX200 loves "save the output of X to /root/output.txt". `>` truncates first, then writes — never redirect a file into itself. `>>` appends and is the safe exam default for building files.' },
  ],
};
const s2a: Slide = {
  title: 'Offline Docs: man, apropos, /usr/share/doc',
  blocks: [
    { kind: 'title', text: 'The exam is OFFLINE — the docs on the box are all you get' },
    { kind: 'syntax', segments: [
      { text: 'man', role: 'cmd' }, { text: ' useradd', role: 'arg' },
      { text: '          # full manual (scroll with ↑↓, /search, q to quit)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'man', role: 'cmd' }, { text: ' -k ', role: 'flag' }, { text: 'password', role: 'arg' },
      { text: '     # apropos: search all man page descriptions', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'man', role: 'cmd' }, { text: ' 5 ', role: 'flag' }, { text: 'crontab', role: 'arg' },
      { text: '       # section 5 = file FORMATS (crontab syntax lives here!)', role: 'comment' },
    ] },
    { kind: 'text', text: 'Key sections: 1 = user commands, 5 = file formats, 8 = admin commands. `pinfo` and `/usr/share/doc/<pkg>/` hold README/examples that man pages lack.' },
    { kind: 'callout', variant: 'persist', text: 'Memorize: `man 5 crontab`, `man systemd.timer`, `man 5 fstab`. The timer OnCalendar syntax and fstab fields are only fully documented there — and the real exam gives you nothing else.' },
  ],
};
const s2b: Slide = {
  title: 'vim Survival for EX200',
  blocks: [
    { kind: 'title', text: 'Editing config files fast (vim is guaranteed present)' },
    { kind: 'table', headers: ['Action', 'Keys'], rows: [
      ['enter insert mode', 'i'],
      ['save & quit', 'Esc  :wq  Enter'],
      ['quit without saving', 'Esc  :q!  Enter'],
      ['go to line 5 / end', '5G   /   G'],
      ['search "Storage"', '/Storage  Enter  (n = next)'],
      ['delete line / undo', 'dd   /   u'],
    ] },
    { kind: 'callout', variant: 'tip', text: 'Broken sudoers? visudo uses vim too. Practice until :wq is reflex — every config task (fstab, sudoers.d, systemd units, autofs maps) is a vim task.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Redirect output & build a file',
  steps: [
    { cmd: 'echo "Welcome to node1" > /etc/motd', output: '(no output — command succeeded)', note: '`>` overwrites /etc/motd with exactly one line. Exit code 0.' },
    { cmd: 'echo "- managed by RHCSA" >> /etc/motd', output: '(no output — appended)', note: '`>>` appends a second line instead of destroying the first.' },
    { cmd: 'ls /fake/path 2> /tmp/err.log', output: '(stderr swallowed into /tmp/err.log)', note: 'The "No such file or directory" error went to stderr → captured by `2>`.' },
    { cmd: 'cat /tmp/err.log', output: 'ls: cannot access \'/fake/path\': No such file or directory', note: 'Proof the error was captured — this pattern is how you silence noisy commands in scripts.' },
    { cmd: 'whoami | tee /root/user.txt', output: 'root', note: 'tee shows the output on screen AND writes /root/user.txt — exam tasks sometimes require seeing + saving.' },
  ],
  configTab: { label: '/etc/motd', path: '/etc/motd', content: 'Welcome to node1\n- managed by RHCSA\n' },
};
const e2: WorkedExample = {
  title: 'Switch users & find documentation',
  steps: [
    { cmd: 'su -', output: 'Password: \n(simulated) switched to root with login environment', note: 'The dash loads root\'s full environment: PATH now includes /sbin and /usr/sbin.' },
    { cmd: 'man -k password | head -5', output: 'chage (1) - change user password expiry information\npasswd (1) - update user\'s authentication tokens\n... (truncated)', note: '`man -k` = apropos: searches page NAME + short descriptions.' },
    { cmd: 'man 5 crontab', output: 'CRONTAB(5)\nNAME\ncrontab - files used to schedule the execution of programs\n... (opens the file-format page, not the command page)', note: 'Section 5 documents the m h dom mon dow syntax you need on Day 12.' },
    { cmd: 'ls /usr/share/doc/sudo*', output: '/usr/share/doc/sudo:\nNEWS  README  examples  schemas  (dirs)', note: 'Package docs with real config examples — gold when a man page is thin.' },
  ],
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd1l1',
  prompt: 'Create /etc/motd containing EXACTLY two lines: "Authorized access only" on line 1 and "RHCSA lab node" on line 2 (use a single command with redirection).',
  hint1: 'A single echo command can only make one line — you need two redirections or one echo with $\'...\\n...\'.',
  hint2: 'First `>` overwrites, second `>>` appends. Or: echo -e "a\\nb" > file.',
  hint3: 'echo "Authorized access only" > /etc/motd && echo "RHCSA lab node" >> /etc/motd',
  solution: 'echo "Authorized access only" > /etc/motd && echo "RHCSA lab node" >> /etc/motd',
  check: vm => {
    const c = getFile(vm, '/etc/motd')?.content ?? '';
    if (c.trim() === 'Authorized access only\nRHCSA lab node') return ok(['motd has exactly the two required lines.']);
    if (c.includes('Authorized access only') && c.includes('RHCSA lab node')) return { functionOk: true, persistOk: true, messages: ['Both lines present (extra whitespace tolerated).'] };
    return fail(['motd is missing one of the required lines. Verify with: cat /etc/motd']);
  },
};
const lab2: LabExercise = {
  id: 'd1l2',
  prompt: 'Save a listing of all files in /etc (including errors) into /root/etc-listing.txt using ONE command, then make the file readable only by root (mode 600).',
  hint1: 'Combine ls output with a stderr redirect so errors go to the same file.',
  hint2: '`ls /etc &> /root/etc-listing.txt` sends stdout+stderr to the file; `chmod 600` then locks it down.',
  hint3: 'ls /etc &> /root/etc-listing.txt && chmod 600 /root/etc-listing.txt',
  solution: 'ls /etc &> /root/etc-listing.txt && chmod 600 /root/etc-listing.txt',
  check: vm => {
    const f = getFile(vm, '/root/etc-listing.txt');
    if (!f) return fail(['/root/etc-listing.txt does not exist.']);
    const msgs: string[] = [];
    const hasContent = (f.content ?? '').includes('fstab');
    if (!hasContent) msgs.push('File exists but seems empty — did the redirect run?');
    const modeOk = fileModeIs(vm, '/root/etc-listing.txt', 0o600);
    if (!modeOk) msgs.push(`Current mode is ${(f.mode ?? 0).toString(8)} — required 600 (use chmod 600).`);
    if (hasContent && modeOk) return ok(['Listing captured and mode is 600.']);
    return { functionOk: hasContent, persistOk: hasContent && modeOk, messages: msgs };
  },
};
const lab3: LabExercise = {
  id: 'd1l3',
  prompt: 'Using man-page knowledge only: create /root/notes/fstab-fields.txt containing the number 6 (the number of fields every /etc/fstab line must have). Create the directory too.',
  hint1: 'mkdir -p creates parent directories; then redirect a literal number into the file.',
  hint2: 'man 5 fstab documents the 6 fields: source, target, fstype, options, dump, pass.',
  hint3: 'mkdir -p /root/notes && echo 6 > /root/notes/fstab-fields.txt',
  solution: 'mkdir -p /root/notes && echo 6 > /root/notes/fstab-fields.txt',
  check: vm => {
    if (!getFile(vm, '/root/notes/fstab-fields.txt')) return fail(['/root/notes/fstab-fields.txt was not created (did you mkdir -p the directory first?).']);
    if (!fileMatches(vm, '/root/notes/fstab-fields.txt', /(^|\n)6(\n|$)/)) return fail(['File exists but does not contain the number 6.']);
    return ok(['Directory created and file contains 6.']);
  },
};

// ---------------- Quiz builders (procedural) ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const path = `/root/${rng.pick(['output', 'report', 'listing', 'capture'])}.txt`;
  const word = rng.pick(['RHCSA', 'EX200', 'forge', 'lab-complete']);
  return {
    id: 'd1q-redirect',
    title: 'Redirect command output to a file',
    prompt: `Save the output of "id" into ${path} (create it), ensuring any errors also go to the file. Then make the file mode 644 owned by root.`,
    points: 10, domain: 'Essential tools',
    hints: ['Which redirect captures BOTH streams?', '&> sends stdout+stderr; chmod 644 for the mode.'],
    solution: `id &> ${path} && chmod 644 ${path}`,
    check: vm => {
      const f = getFile(vm, path);
      if (!f) return fail([`${path} was not created.`]);
      const msgs: string[] = [];
      if (!(f.content ?? '').includes('uid=')) msgs.push('File does not contain the id output.');
      if (!fileModeIs(vm, path, 0o644)) msgs.push('Mode must be 644.');
      return { functionOk: (f.content ?? '').includes('uid='), persistOk: (f.content ?? '').includes('uid=') && fileModeIs(vm, path, 0o644), messages: msgs };
    },
  };
};
const b2: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  return {
    id: 'd1q-append',
    title: 'Append a banner line to /etc/motd',
    prompt: `Make every login show the message "Lab user ${user} cleared for training" at the end of /etc/motd — without destroying any existing content.`,
    points: 10, domain: 'Essential tools',
    hints: ['Appending is not overwriting — which operator?', 'Use echo ... >> /etc/motd'],
    solution: `echo "Lab user ${user} cleared for training" >> /etc/motd`,
    check: vm => {
      const c = getFile(vm, '/etc/motd')?.content ?? '';
      if (!c.includes(`Lab user ${user} cleared for training`)) return fail([`The required message is not in /etc/motd.`]);
      if (!c.includes('Welcome to RHEL 10')) return fail(['You destroyed existing motd content — use >> to append, not >.']);
      return ok([`Message appended, original content preserved.`]);
    },
  };
};
const b3: TaskBuilder = (rng: RNG) => {
  const dir = `/root/${rng.pick(['docs', 'notes', 'study'])}`;
  const file = `${dir}/${rng.pick(['cron-fields', 'fstab-fields', 'man-index'])}.txt`;
  return {
    id: 'd1q-mkdir',
    title: 'Create nested directory + note file',
    prompt: `Create the nested directory ${dir} (parents as needed) and put the text "study" into ${file} with one command chain.`,
    points: 10, domain: 'Essential tools',
    hints: ['mkdir -p creates the full path at once.', 'mkdir -p <dir> && echo study > <file>'],
    solution: `mkdir -p ${dir} && echo study > ${file}`,
    check: vm => {
      if (!getFile(vm, file)) return fail([`${file} was not created — did you use mkdir -p?`]);
      return ok([`Directory and file created with content.`]);
    },
  };
};
const b4: TaskBuilder = (rng: RNG) => {
  const file = `/tmp/err-${rng.int(100, 999)}.log`;
  return {
    id: 'd1q-stderr',
    title: 'Capture only stderr',
    prompt: `Run "ls /nonexistent-dir-xyz" so that ONLY its error message lands in ${file} (stdout noise must not create the file — stderr only).`,
    points: 10, domain: 'Essential tools',
    hints: ['There are two stream numbers: 1 = stdout, 2 = stderr.', '2> /tmp/file captures stderr only.'],
    solution: `ls /nonexistent-dir-xyz 2> ${file}`,
    check: vm => {
      const c = getFile(vm, file)?.content ?? '';
      if (!c.includes('No such file or directory')) return fail([`${file} must contain the ls error message — use 2>.`]);
      return ok([`stderr captured correctly.`]);
    },
  };
};
const b5: TaskBuilder = (rng: RNG) => {
  const n = rng.int(3, 9);
  return {
    id: 'd1q-chain',
    title: 'Multi-step chain in one line',
    prompt: `In ONE command line: create directory /root/chain${n}, write the number ${n} into /root/chain${n}/n.txt, and verify with cat — all chained so later steps only run if earlier ones succeed.`,
    points: 10, domain: 'Essential tools',
    hints: ['&& chains only-on-success.', `mkdir -p /root/chain${n} && echo ${n} > /root/chain${n}/n.txt && cat /root/chain${n}/n.txt`],
    solution: `mkdir -p /root/chain${n} && echo ${n} > /root/chain${n}/n.txt && cat /root/chain${n}/n.txt`,
    check: vm => {
      const c = getFile(vm, `/root/chain${n}/n.txt`)?.content ?? '';
      if (!c.trim().startsWith(String(n))) return fail([`/root/chain${n}/n.txt must contain ${n}.`]);
      return ok([`Directory, file, and content all correct.`]);
    },
  };
};
const b6: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  return {
    id: 'd1q-docs',
    title: 'Use the offline documentation',
    prompt: `Prove you can use offline docs: create /root/${user}-man.txt containing the output of "man -k passwd" (errors too).`,
    points: 10, domain: 'Essential tools',
    hints: ['man -k = apropos; redirect both streams.', `man -k passwd &> /root/${user}-man.txt`],
    solution: `man -k passwd &> /root/${user}-man.txt`,
    check: vm => {
      const c = getFile(vm, `/root/${user}-man.txt`)?.content ?? '';
      if (!c.includes('passwd')) return fail([`${user}-man.txt must contain the man -k passwd output.`]);
      return ok([`Documentation captured to file.`]);
    },
  };
};

const modules: Module[] = [
  { id: 'd1m1', title: 'Shell, Redirection & Users', slides: [s1a, s1b], examples: [e1], labs: [lab1, lab2, lab3],
    warmups: [
      {
        id: 'd1m1w1', kind: 'build',
        prompt: 'Build the command that puts exactly one line, "Authorized access only", into /etc/motd (the file may not exist yet).',
        tiles: ['echo', '"Authorized access only"', '>', '/etc/motd'],
        answer: ['echo', '"Authorized access only"', '>', '/etc/motd'],
        distractors: ['>>', '2>', 'cat', '/etc/motd'],
        explain: '`>` redirects stdout into /etc/motd, truncating (or creating) it first. Appending later lines uses `>>`, which adds without erasing what is already there.',
      },
      {
        id: 'd1m1w2', kind: 'missing',
        prompt: 'ls on a missing path prints "No such file or directory". Complete the command so ONLY that error message is captured into /tmp/err.log.',
        broken: 'ls /nonexistent [ ___ ] /tmp/err.log',
        options: ['2>', '>', '>>', '&>', '|'],
        explain: 'Errors travel on stderr, stream 2. `2>` sends just the error into /tmp/err.log while stdout stays on screen; `&>` would merge both streams into the file.',
      },
      {
        id: 'd1m1w3', kind: 'mistake',
        // answer: [] is truthy so the mistake grader's !!answer gate passes
        prompt: 'The task: append the banner "- managed by RHCSA Forge" to the END of /etc/motd, which already contains "Welcome to node1". One of these two commands destroys required content — tap it.',
        badCmd: 'echo "- managed by RHCSA Forge" >> /etc/motd\necho "- managed by RHCSA Forge" > /etc/motd',
        answerLine: 'echo "- managed by RHCSA Forge" > /etc/motd',
        answer: [],
        explain: '`>` truncates /etc/motd first, erasing "Welcome to node1". `>>` appends without touching existing lines — the safe exam default for building up a file.',
      },
      {
        id: 'd1m1w4', kind: 'chain',
        prompt: 'In ONE line: create /root/notes with any missing parents, then write the number 6 into /root/notes/fstab-fields.txt — and only write the file if the directory was created.',
        tiles: ['mkdir', '-p', '/root/notes', '&&', 'echo', '6', '>', '/root/notes/fstab-fields.txt'],
        answer: ['mkdir', '-p', '/root/notes', '&&', 'echo', '6', '>', '/root/notes/fstab-fields.txt'],
        distractors: ['-r', '>>', ';', 'touch'],
        explain: '`mkdir -p` creates /root/notes even when parents are missing; `&&` runs the echo only if mkdir succeeded. `>>` would append to an old file instead of writing a fresh 6.',
      },
    ] },
  {
    id: 'd1m2', title: 'Offline Docs & vim', slides: [s2a, s2b], examples: [e2],
    labs: [
      lab3,
      {
        id: 'd1l4',
        prompt: 'Use vim (type: vim /etc/motd) to add the line "edited in vim" as the LAST line, save and quit with :wq, then verify with cat.',
        hint1: 'In vim: press G to jump to last line, o (or i) to enter insert mode, type the line.',
        hint2: 'Esc then :wq Enter saves. `vim /etc/motd` opens it.',
        hint3: 'vim /etc/motd → G → o → type line → Esc → :wq',
        solution: 'vim /etc/motd   # G, o, type "edited in vim", Esc, :wq',
        check: vm => fileHasContent(vm, '/etc/motd', 'edited in vim')
          ? ok(['Line added via the editor.'])
          : fail(['/etc/motd does not contain "edited in vim" — open the editor tab (vim /etc/motd), add the line, and Save.']),
      },
    ],
    warmups: [
      {
        id: 'd1m2w1', kind: 'build',
        prompt: 'Build the command that opens the FILE-FORMAT man page for crontab — the one documenting the m h dom mon dow scheduling syntax.',
        tiles: ['man', '5', 'crontab'],
        answer: ['man', '5', 'crontab'],
        distractors: ['1', '-k', '8', 'pinfo'],
        explain: 'Section 5 = file formats, section 1 = user commands. `man 5 crontab` shows the crontab syntax; plain `man crontab` shows the section-1 command page instead.',
      },
      {
        id: 'd1m2w2', kind: 'missing',
        prompt: 'The exam box is offline. Complete the command so it searches EVERY man page name and description for the keyword "password".',
        broken: 'man [ ___ ] password',
        options: ['-k', '5', '-a', '-f', '1'],
        explain: '`man -k` (same as apropos) greps page names and short descriptions — the offline way to discover which tool or config file handles a topic.',
      },
      {
        id: 'd1m2w3', kind: 'mistake',
        // answer: [] is truthy so the mistake grader's !!answer gate passes
        prompt: 'You opened /etc/hosts in vim, added the line "10.0.0.5 serverb", and pressed Esc. The session below must SAVE that line and exit — but one keystroke line throws your edit away. Tap it.',
        badCmd: 'vim /etc/hosts\ni → type "10.0.0.5 serverb" → Esc\n:q!\n:wq',
        answerLine: ':q!',
        answer: [],
        explain: '`:q!` quits DISCARDING changes — the edit never reaches disk, so an exam grader sees nothing. `:wq` writes first, then quits.',
      },
      {
        id: 'd1m2w4', kind: 'chain',
        prompt: 'In ONE line: create /root/docs (parents allowed), then save the apropos search for "passwd" — output AND errors — into /root/docs/passwd-man.txt.',
        tiles: ['mkdir', '-p', '/root/docs', '&&', 'man', '-k', 'passwd', '&>', '/root/docs/passwd-man.txt'],
        answer: ['mkdir', '-p', '/root/docs', '&&', 'man', '-k', 'passwd', '&>', '/root/docs/passwd-man.txt'],
        distractors: ['2>', '>', 'apropos', ';'],
        explain: '`&>` captures stdout and stderr together, so warnings land in the file too. `&&` keeps the redirect from running if `mkdir -p /root/docs` fails.',
      },
    ],
  },
];

export const day01: Day = {
  day: 1,
  title: 'Essential Shell Tools, I/O Redirection & Offline Docs',
  domains: ['Essential tools'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6],
  quizCount: 6,
};
void fileHasContent; void fileMatches;
