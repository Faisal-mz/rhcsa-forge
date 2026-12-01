// Day 19 — Bash Shell Scripting for EX200
// NOTE: the simulator's bash support is limited (no `bash script` execution),
// so every lab/task validates the SCRIPT FILE CONTENT (shebang, args, control
// flow) with regex checks instead of executing it. Write scripts via the
// editor (vim) or plain echo for literal text.
import type { Day, Module, Slide, WorkedExample, LabExercise, QuizTask, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  ok, fail, fileHasContent, fileMatches, fileModeIs,
} from '../../engine/grading';

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'Script Anatomy: Shebang + Executable',
  blocks: [
    { kind: 'title', text: 'The two things every script needs before it runs' },
    { kind: 'text', text: 'Line 1 is the shebang: it names the interpreter. Without it, the kernel guesses (badly). The file also needs execute permission — chmod +x — otherwise ./script fails with "Permission denied".' },
    { kind: 'code', code: '#!/bin/bash\n# everything after the shebang is run by bash\n' },
    { kind: 'syntax', segments: [
      { text: 'chmod', role: 'cmd' }, { text: ' +x ', role: 'flag' }, { text: '/root/script.sh', role: 'arg' },
      { text: '     # or chmod 755 — needed for ./script.sh', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: './script.sh', role: 'cmd' },
      { text: '                # run it (cwd is not in PATH!)', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Element', 'Meaning'], rows: [
      ['#!/bin/bash', 'interpreter directive — MUST be line 1'],
      ['chmod +x', 'adds execute bit (u/g/o)'],
      ['# comment', 'rest of line ignored'],
      ['./name.sh', 'execute from current directory'],
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: writing the script but forgetting chmod +x is the #1 lost point on EX200 scripting tasks. The shebang must also be the VERY first line — a blank line or comment above it breaks it.' },
    { kind: 'callout', variant: 'persist', text: 'Scripts live on disk — they persist across reboot by default. Grading focuses on: shebang present, execute bit set, required logic visible.' },
  ],
};
const s1b: Slide = {
  title: 'Arguments, Exit Codes & Command Substitution',
  blocks: [
    { kind: 'title', text: 'The special variables EX200 scripts always use' },
    { kind: 'table', headers: ['Variable', 'Meaning'], rows: [
      ['$1, $2, $3…', 'first, second, third positional argument'],
      ['$#', 'number of arguments passed'],
      ['$@', 'ALL arguments (loop over them)'],
      ['$?', 'exit code of the LAST command (0 = success)'],
      ['$(command)', 'command substitution — output becomes a value'],
    ] },
    { kind: 'syntax', segments: [
      { text: 'echo', role: 'cmd' }, { text: ' "first arg was $1, got $# args"', role: 'arg' },
      { text: '   # inside double quotes vars expand', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'NOW=$(date)', role: 'plain' },
      { text: '              # capture output into a variable', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'if ', role: 'op' }, { text: ' [ ', role: 'op' }, { text: '"$#" -eq 0', role: 'arg' }, { text: ' ]', role: 'op' },
      { text: '; ', role: 'op' }, { text: 'then', role: 'op' }, { text: ' echo "usage…"', role: 'arg' }, { text: '; ', role: 'op' }, { text: 'fi', role: 'op' },
      { text: '   # guard: no args → usage + exit 1', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: `[ "$#" -eq 0 ]` needs the SPACES inside the brackets and quotes around variables — `[ $#=0 ]` is a syntax error. -eq compares NUMBERS, == (or = inside [ ]) compares STRINGS.' },
  ],
};
const s2a: Slide = {
  title: 'Conditionals: if / elif / else / fi',
  blocks: [
    { kind: 'title', text: 'Decisions inside scripts' },
    { kind: 'code', code: 'if [ -f /etc/passwd ]; then\n  echo "file exists"\nelif [ -d /etc ]; then\n  echo "dir exists"\nelse\n  echo "neither"\n  exit 1\nfi\n' },
    { kind: 'table', headers: ['Test', 'True when…'], rows: [
      ['-f file', 'regular file exists'],
      ['-d dir', 'directory exists'],
      ['-z "$var"', 'string is EMPTY (zero length)'],
      ['-n "$var"', 'string is non-empty'],
      ['$a -eq $b', 'numbers equal'],
      ['"$a" == "$b"', 'strings equal'],
    ] },
    { kind: 'syntax', segments: [
      { text: 'if', role: 'op' }, { text: ' [ ', role: 'op' }, { text: '-z "$1"', role: 'arg' }, { text: ' ]', role: 'op' },
      { text: '; then', role: 'op' }, { text: ' exit 1', role: 'arg' }, { text: '; fi', role: 'op' },
      { text: '   # classic arg-check: first arg missing → quit', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: every if needs its closing fi, and the brackets need spaces on BOTH sides. `[ -f file ]` works; `[-f file]` does not. Unquoted empty variables also explode: use "$1".' },
  ],
};
const s2b: Slide = {
  title: 'Loops: for over files, while read lines',
  blocks: [
    { kind: 'title', text: 'The two exam loops' },
    { kind: 'code', code: '# for: iterate over a list (files, words, args)\nfor f in /data/*.log; do\n  echo "found $f"\ndone\n\n# while read: process a file LINE BY LINE (handles spaces)\nwhile read user; do\n  useradd "$user"\ndone < /root/users.txt\n' },
    { kind: 'syntax', segments: [
      { text: 'for', role: 'op' }, { text: ' u ', role: 'arg' }, { text: ' in', role: 'op' }, { text: ' $(cat users.txt)', role: 'arg' },
      { text: '; ', role: 'op' }, { text: 'do', role: 'op' }, { text: ' useradd "$u"', role: 'arg' }, { text: '; ', role: 'op' }, { text: 'done', role: 'op' },
      { text: '   # alternative form', role: 'comment' },
    ] },
    { kind: 'text', text: 'Classic EX200 prompts: "create the users listed in /root/users.txt", "for each .conf file in /etc/backups do X", "script takes a username as $1 and reports whether it exists".' },
    { kind: 'callout', variant: 'trap', text: 'TRAP: `for u in $(cat file)` splits on ALL whitespace; `while read` keeps whole lines. For batch user creation either works, but `done < file` (input redirect) is the pattern examiners expect for line-based files — and it must be `done`, not `fi`.' },
    { kind: 'callout', variant: 'persist', text: 'On the simulator, scripts are graded by INSPECTION (shebang, chmod, control-flow keywords) — the same artifacts the real exam environment checks when the script is actually executed.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'A positional-argument script with arg checking',
  steps: [
    { cmd: 'vim /root/greet.sh', output: '(editor opens — type the script below)', note: 'Shebang on line 1, then the logic.' },
    { cmd: 'chmod +x /root/greet.sh', output: '(no output)', note: 'Without this, ./greet.sh → Permission denied.' },
    { cmd: './greet.sh alice', output: 'Hello alice, you passed 1 argument(s)', note: '$1 = alice, $# = 1.' },
    { cmd: './greet.sh', output: 'Usage: ./greet.sh NAME', note: 'The [ -z "$1" ] guard fired and exited 1 — good defensive scripting.' },
    { cmd: 'echo $?', output: '1', note: 'The usage branch exited with 1 — $? lets other tools detect the failure.' },
  ],
  configTab: {
    label: '/root/greet.sh',
    path: '/root/greet.sh',
    content: '#!/bin/bash\nif [ -z "$1" ]; then\n  echo "Usage: $0 NAME"\n  exit 1\nfi\necho "Hello $1, you passed $# argument(s)"\n',
  },
};
const e2: WorkedExample = {
  title: 'Batch-create users from a file (two loop styles)',
  steps: [
    { cmd: 'printf "andrew\\nmaria\\npriya\\n" > /root/users.txt', output: '(no output)', note: 'One username per line — the exam provides such a file.' },
    { cmd: 'vim /root/batchadd.sh', output: '(editor opens — type the script below)', note: 'while read loop: one line = one user.' },
    { cmd: 'chmod +x /root/batchadd.sh', output: '(no output)', note: 'Make it executable.' },
    { cmd: './batchadd.sh /root/users.txt', output: '(simulated) users andrew, maria, priya created with home dirs', note: '$1 is the file to read; the loop feeds it into useradd.' },
  ],
  configTab: {
    label: '/root/batchadd.sh',
    path: '/root/batchadd.sh',
    content: '#!/bin/bash\nif [ -z "$1" ]; then\n  echo "Usage: $0 userfile"\n  exit 1\nfi\nwhile read user; do\n  useradd -m "$user"\ndone < "$1"\n',
  },
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd19l1',
  prompt: 'Create an executable script /root/first.sh that starts with a proper shebang and prints the text "forge ready" when run.',
  hint1: 'Line 1 must be #!/bin/bash — nothing above it.',
  hint2: 'Open the editor (vim /root/first.sh), type the two lines, save, then chmod +x.',
  hint3: 'vim /root/first.sh → "#!/bin/bash\\necho \\"forge ready\\"" → :wq → chmod +x /root/first.sh',
  solution: 'vim /root/first.sh   # type script, :wq\nchmod +x /root/first.sh',
  configFiles: [{ path: '/root/first.sh', content: '' }],
  check: vm => {
    const shebang = fileHasContent(vm, '/root/first.sh', '#!/bin/bash');
    const body = fileMatches(vm, '/root/first.sh', /echo\s+.*forge ready|forge ready/);
    const exe = fileModeIs(vm, '/root/first.sh', 0o755);
    if (shebang && body && exe) return ok(['Shebang on line 1, echo present, executable.']);
    const msgs: string[] = [];
    if (!shebang) msgs.push('Missing #!/bin/bash as the first line.');
    if (!body) msgs.push('The script must echo "forge ready".');
    if (!exe) msgs.push('Not executable — chmod +x /root/first.sh.');
    return { functionOk: shebang && body, persistOk: shebang && body && exe, messages: msgs };
  },
};
const lab2: LabExercise = {
  id: 'd19l2',
  prompt: 'Write /root/args.sh: it must use the FIRST positional argument ($1) and command substitution $() (e.g. greet the user returned by `whoami` passed as an argument). Make it executable.',
  hint1: 'Reference $1 somewhere in the script body.',
  hint2: 'A line like: echo "hello $1, host=$(hostname)" satisfies both requirements.',
  hint3: 'vim /root/args.sh → "#!/bin/bash\\necho \\"hello $1, host=$(hostname)\\"" → :wq → chmod +x /root/args.sh',
  solution: 'vim /root/args.sh   # #!/bin/bash + echo using $1 and $(...)\nchmod +x /root/args.sh',
  configFiles: [{ path: '/root/args.sh', content: '' }],
  check: vm => {
    const shebang = fileHasContent(vm, '/root/args.sh', '#!/bin/bash');
    const arg = fileMatches(vm, '/root/args.sh', /\$1|\$\{1\}/);
    const subst = fileMatches(vm, '/root/args.sh', /\$\(/);
    const exe = fileModeIs(vm, '/root/args.sh', 0o755);
    const msgs: string[] = [];
    if (!shebang) msgs.push('Missing #!/bin/bash shebang.');
    if (!arg) msgs.push('No use of $1 (first positional argument).');
    if (!subst) msgs.push('No command substitution $() found.');
    if (!exe) msgs.push('Not executable — chmod +x /root/args.sh.');
    return shebang && arg && subst && exe
      ? ok(['Shebang, $1, $() and the execute bit all present.'])
      : { functionOk: shebang && arg && subst, persistOk: shebang && arg && subst && exe, messages: msgs };
  },
};
const lab3: LabExercise = {
  id: 'd19l3',
  prompt: 'Write /root/check.sh: if NO argument was passed ($# is zero) it must print a usage message and exit with a non-zero status. Use an if statement with a test on $#. Make it executable.',
  hint1: 'The guard: if [ "$#" -eq 0 ]; then ... exit 1; fi',
  hint2: 'Spaces inside [ ], quotes around "$#", and the closing fi.',
  hint3: 'vim /root/check.sh → "#!/bin/bash\\nif [ \\"$#\\" -eq 0 ]; then echo \\"Usage: $0 arg\\"; exit 1; fi" → :wq → chmod +x /root/check.sh',
  solution: 'vim /root/check.sh   # #!/bin/bash + if [ "$#" -eq 0 ] guard\nchmod +x /root/check.sh',
  configFiles: [{ path: '/root/check.sh', content: '' }],
  check: vm => {
    const shebang = fileHasContent(vm, '/root/check.sh', '#!/bin/bash');
    const count = fileMatches(vm, '/root/check.sh', /\$\#/);
    const cond = fileMatches(vm, '/root/check.sh', /if\s+\[.*\]\s*;?\s*then/);
    const exe = fileModeIs(vm, '/root/check.sh', 0o755);
    const msgs: string[] = [];
    if (!shebang) msgs.push('Missing #!/bin/bash shebang.');
    if (!count) msgs.push('No reference to $# (argument count).');
    if (!cond) msgs.push('No if [...] then construct found.');
    if (!exe) msgs.push('Not executable — chmod +x /root/check.sh.');
    return shebang && count && cond && exe
      ? ok(['Arg-count guard script looks correct and executable.'])
      : { functionOk: shebang && count && cond, persistOk: shebang && count && cond && exe, messages: msgs };
  },
};
const lab4: LabExercise = {
  id: 'd19l4',
  prompt: 'Write /root/batchadd.sh: create every user listed (one per line) in /root/users.txt using a for loop and useradd. Make it executable. (The simulator grades the file contents, not execution.)',
  hint1: 'for u in $(cat /root/users.txt); do ...; done',
  hint2: 'Inside the loop: useradd "$u" (add -m for home dirs).',
  hint3: 'vim /root/batchadd.sh → "#!/bin/bash\\nfor u in $(cat /root/users.txt); do useradd -m \\"$u\\"; done" → :wq → chmod +x',
  solution: 'vim /root/batchadd.sh   # for u in $(cat /root/users.txt); do useradd -m "$u"; done\nchmod +x /root/batchadd.sh',
  setup: vm => {
    vm.files['/root/users.txt'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'andrew\nmaria\npriya\n' };
  },
  configFiles: [{ path: '/root/batchadd.sh', content: '' }],
  check: vm => {
    const shebang = fileHasContent(vm, '/root/batchadd.sh', '#!/bin/bash');
    const loop = fileMatches(vm, '/root/batchadd.sh', /for\s+\w+\s+in\s+.*users\.txt/);
    const add = fileMatches(vm, '/root/batchadd.sh', /useradd\s+/);
    const done = fileMatches(vm, '/root/batchadd.sh', /\bdone\b/);
    const exe = fileModeIs(vm, '/root/batchadd.sh', 0o755);
    const msgs: string[] = [];
    if (!shebang) msgs.push('Missing #!/bin/bash shebang.');
    if (!loop) msgs.push('No for-loop reading /root/users.txt.');
    if (!add) msgs.push('No useradd call inside the loop.');
    if (!done) msgs.push('Loop not closed with done.');
    if (!exe) msgs.push('Not executable — chmod +x /root/batchadd.sh.');
    return shebang && loop && add && done && exe
      ? ok(['Batch user-creation loop verified by inspection.'])
      : { functionOk: shebang && loop && add && done, persistOk: shebang && loop && add && done && exe, messages: msgs };
  },
};
const lab5: LabExercise = {
  id: 'd19l5',
  prompt: 'Write /root/lineadd.sh using the OTHER loop style: `while read` with input redirection from /root/users.txt, calling useradd for each line. Make it executable.',
  hint1: 'while read u; do ...; done < /root/users.txt',
  hint2: 'The file is fed with `<` AFTER the closing done.',
  hint3: 'vim /root/lineadd.sh → "#!/bin/bash\\nwhile read u; do useradd -m \\"$u\\"; done < /root/users.txt" → :wq → chmod +x',
  solution: 'vim /root/lineadd.sh   # while read u; do useradd -m "$u"; done < /root/users.txt\nchmod +x /root/lineadd.sh',
  setup: vm => {
    vm.files['/root/users.txt'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'tom\nhana\ndiego\n' };
  },
  configFiles: [{ path: '/root/lineadd.sh', content: '' }],
  check: vm => {
    const shebang = fileHasContent(vm, '/root/lineadd.sh', '#!/bin/bash');
    const loop = fileMatches(vm, '/root/lineadd.sh', /while\s+read\s+\w+/);
    const add = fileMatches(vm, '/root/lineadd.sh', /useradd\s+/);
    const redir = fileMatches(vm, '/root/lineadd.sh', /done\s*<\s*\/root\/users\.txt/);
    const exe = fileModeIs(vm, '/root/lineadd.sh', 0o755);
    const msgs: string[] = [];
    if (!shebang) msgs.push('Missing #!/bin/bash shebang.');
    if (!loop) msgs.push('No `while read` loop found.');
    if (!add) msgs.push('No useradd call inside the loop.');
    if (!redir) msgs.push('Loop must be fed with: done < /root/users.txt');
    if (!exe) msgs.push('Not executable — chmod +x /root/lineadd.sh.');
    return shebang && loop && add && redir && exe
      ? ok(['while-read loop with input redirect verified.'])
      : { functionOk: shebang && loop && add && redir, persistOk: shebang && loop && add && redir && exe, messages: msgs };
  },
};
const lab6: LabExercise = {
  id: 'd19l6',
  prompt: 'Write /root/safeget.sh: it takes a file path as $1 and must (a) check with an if/[ ] test whether the file exists (-f) or the directory exists (-d), and (b) do something sensible in each branch. Make it executable.',
  hint1: 'if [ -f "$1" ]; then ... elif [ -d "$1" ]; then ... fi',
  hint2: 'Any branches count — e.g. echo "file" vs echo "dir", or exit 1 in else.',
  hint3: 'vim /root/safeget.sh → "#!/bin/bash\\nif [ -f \\"$1\\" ]; then echo file; elif [ -d \\"$1\\" ]; then echo dir; else exit 1; fi" → :wq → chmod +x',
  solution: 'vim /root/safeget.sh   # if [ -f "$1" ] ... elif [ -d "$1" ] ... fi\nchmod +x /root/safeget.sh',
  configFiles: [{ path: '/root/safeget.sh', content: '' }],
  check: vm => {
    const shebang = fileHasContent(vm, '/root/safeget.sh', '#!/bin/bash');
    const testF = fileMatches(vm, '/root/safeget.sh', /\[\s+-f\s+|<f\s+"/) || fileMatches(vm, '/root/safeget.sh', /-f\s+\$1|-\s*f\s+"\$1"/) || fileMatches(vm, '/root/safeget.sh', /-f\s+/);
    const cond = fileMatches(vm, '/root/safeget.sh', /if\s+\[/);
    const fin = fileMatches(vm, '/root/safeget.sh', /\bfi\b/);
    const arg = fileMatches(vm, '/root/safeget.sh', /\$1|\$\{1\}/);
    const exe = fileModeIs(vm, '/root/safeget.sh', 0o755);
    const msgs: string[] = [];
    if (!shebang) msgs.push('Missing #!/bin/bash shebang.');
    if (!cond) msgs.push('No if [...] construct found.');
    if (!testF) msgs.push('No -f (or -d) file test inside [ ].');
    if (!fin) msgs.push('if not closed with fi.');
    if (!arg) msgs.push('No use of $1.');
    if (!exe) msgs.push('Not executable — chmod +x /root/safeget.sh.');
    return shebang && cond && testF && fin && arg && exe
      ? ok(['File-existence conditional verified.'])
      : { functionOk: shebang && cond && testF && fin && arg, persistOk: shebang && cond && testF && fin && arg && exe, messages: msgs };
  },
};

// ---------------- Quiz builders ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const path = `/root/${rng.pick(['setup', 'run', 'start'])}-${rng.name('task')}.sh`;
  return {
    id: 'd19q-shebang',
    title: 'Executable script with shebang',
    prompt: `Create the script ${path} that starts with #!/bin/bash and echoes "done". Make it executable (mode 755). Grading inspects the file contents and mode.`,
    points: 10, domain: 'Scripting',
    hints: ['Shebang must be line 1 — nothing above it.', 'chmod 755 sets rwxr-xr-x.'],
    solution: `echo -e '#!/bin/bash\\necho done' > ${path} && chmod 755 ${path}`,
    check: (pre, post) => {
      const she = fileHasContent(pre, path, '#!/bin/bash');
      const body = fileMatches(pre, path, /echo\s+/);
      const mode = fileModeIs(pre, path, 0o755);
      const persist = fileHasContent(post, path, '#!/bin/bash') && fileModeIs(post, path, 0o755);
      if (she && body && mode) return ok(['Shebang, echo, and mode 755 verified.']);
      const msgs: string[] = [];
      if (!she) msgs.push('Missing #!/bin/bash on line 1.');
      if (!body) msgs.push('No echo statement found.');
      if (!mode) msgs.push('Mode is not 755 — chmod 755.');
      return { functionOk: she && body && mode, persistOk: persist, messages: msgs };
    },
  };
};
const b2: TaskBuilder = (rng: RNG) => {
  const path = `/root/${rng.pick(['greet', 'report'])}.sh`;
  return {
    id: 'd19q-posargs',
    title: 'Script using positional arguments',
    prompt: `Write ${path} (executable) that uses the first positional argument ($1) and prints the total number of arguments ($#).`,
    points: 10, domain: 'Scripting',
    hints: ['$1 is the first arg; $# is how many were passed.', 'echo "hello $1 ($# args)" is enough.'],
    solution: `echo -e '#!/bin/bash\\necho "hello $1 ($# args)"' > ${path} && chmod +x ${path}`,
    check: (pre, post) => {
      const she = fileHasContent(pre, path, '#!/bin/bash');
      const a1 = fileMatches(pre, path, /\$1|\$\{1\}/);
      const cnt = fileMatches(pre, path, /\$\#/);
      const mode = fileModeIs(pre, path, 0o755);
      const persist = fileHasContent(post, path, '#!/bin/bash') && fileModeIs(post, path, 0o755);
      if (she && a1 && cnt && mode) return ok(['$1 and $# both used; executable.']);
      const msgs: string[] = [];
      if (!she) msgs.push('Missing shebang.');
      if (!a1) msgs.push('No $1 usage found.');
      if (!cnt) msgs.push('No $# usage found.');
      if (!mode) msgs.push('Not executable (mode 755 required).');
      return { functionOk: she && a1 && cnt && mode, persistOk: persist, messages: msgs };
    },
  };
};
const b3: TaskBuilder = (rng: RNG) => {
  const path = `/root/argcheck-${rng.int(10, 99)}.sh`;
  return {
    id: 'd19q-argcheck',
    title: 'Arg-checking script',
    prompt: `Write ${path} (executable): if it receives no arguments it must print a usage message and exit 1 — implemented with an if/[ ] test on $#.`,
    points: 10, domain: 'Scripting',
    hints: ['if [ "$#" -eq 0 ]; then echo "Usage: $0 <arg>"; exit 1; fi', 'Spaces inside [ ], close with fi.'],
    solution: `echo -e '#!/bin/bash\\nif [ "$#" -eq 0 ]; then echo Usage; exit 1; fi' > ${path} && chmod +x ${path}`,
    check: (pre, post) => {
      const she = fileHasContent(pre, path, '#!/bin/bash');
      const cnt = fileMatches(pre, path, /\$\#/);
      const cond = fileMatches(pre, path, /if\s+\[.*\]\s*;?\s*then/);
      const ex = fileMatches(pre, path, /\bexit\s+1\b/);
      const mode = fileModeIs(pre, path, 0o755);
      const persist = fileHasContent(post, path, '#!/bin/bash') && fileModeIs(post, path, 0o755);
      const okAll = she && cnt && cond && ex && mode;
      if (okAll) return ok(['Guard clause verified: if on $#, exit 1, executable.']);
      const msgs: string[] = [];
      if (!she) msgs.push('Missing shebang.');
      if (!cnt) msgs.push('No $# test.');
      if (!cond) msgs.push('No if [...] then construct.');
      if (!ex) msgs.push('No `exit 1` in the guard.');
      if (!mode) msgs.push('Not executable.');
      return { functionOk: she && cnt && cond && ex, persistOk: persist, messages: msgs };
    },
  };
};
const b4: TaskBuilder = (rng: RNG) => {
  const users = [rng.user(), rng.user(), rng.user()];
  const list = `/root/${rng.pick(['students', 'members', 'staff'])}.txt`;
  const script = `/root/add-${rng.pick(['users', 'accounts'])}.sh`;
  return {
    id: 'd19q-batchusers',
    title: 'Batch-create users from a file',
    prompt: `The file ${list} contains one username per line (${users.join(', ')}). Write the executable script ${script} that reads it and runs useradd for each user (use a for loop or while read loop).`,
    points: 10, domain: 'Scripting',
    hints: ['for u in $(cat FILE); do useradd "$u"; done', 'or: while read u; do useradd "$u"; done < FILE'],
    solution: `echo -e '#!/bin/bash\\nwhile read u; do useradd -m "$u"; done < ${list}' > ${script} && chmod +x ${script}`,
    setup: vm => { vm.files[list] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: users.join('\n') + '\n' }; },
    check: (pre, post) => {
      const she = fileHasContent(pre, script, '#!/bin/bash');
      const loop = fileMatches(pre, script, /for\s+\w+\s+in|while\s+read\s+\w+/);
      const add = fileMatches(pre, script, /useradd\s+/);
      const mode = fileModeIs(pre, script, 0o755);
      const persist = fileHasContent(post, script, '#!/bin/bash') && fileModeIs(post, script, 0o755);
      const okAll = she && loop && add && mode;
      if (okAll) return ok(['Batch user-creation script verified.']);
      const msgs: string[] = [];
      if (!she) msgs.push('Missing shebang.');
      if (!loop) msgs.push('No for/while-read loop over the file.');
      if (!add) msgs.push('No useradd call.');
      if (!mode) msgs.push('Not executable.');
      return { functionOk: she && loop && add, persistOk: persist, messages: msgs };
    },
  };
};
const b5: TaskBuilder = (rng: RNG) => {
  const dir = `/data/${rng.name('logs')}`;
  const path = `/root/clean-${rng.int(10, 99)}.sh`;
  return {
    id: 'd19q-forfiles',
    title: 'for loop over files',
    prompt: `Write the executable script ${path} that uses a for loop to iterate over files in ${dir} (glob) and echoes each filename.`,
    points: 10, domain: 'Scripting',
    hints: ['for f in DIR/*; do echo "$f"; done', 'Close the loop with done.'],
    solution: `echo -e '#!/bin/bash\\nfor f in ${dir}/*; do echo "$f"; done' > ${path} && chmod +x ${path}`,
    check: (pre, post) => {
      const she = fileHasContent(pre, path, '#!/bin/bash');
      const loop = fileMatches(pre, path, /for\s+\w+\s+in\s+\S*/);
      const body = fileMatches(pre, path, /echo\s+/);
      const fin = fileMatches(pre, path, /\bdone\b/);
      const mode = fileModeIs(pre, path, 0o755);
      const persist = fileHasContent(post, path, '#!/bin/bash') && fileModeIs(post, path, 0o755);
      const okAll = she && loop && body && fin && mode;
      if (okAll) return ok(['for-loop over files verified.']);
      const msgs: string[] = [];
      if (!she) msgs.push('Missing shebang.');
      if (!loop) msgs.push('No `for x in ...` loop.');
      if (!body) msgs.push('No echo of the filename.');
      if (!fin) msgs.push('Loop not closed with done.');
      if (!mode) msgs.push('Not executable.');
      return { functionOk: she && loop && body && fin, persistOk: persist, messages: msgs };
    },
  };
};
const b6: TaskBuilder = (rng: RNG) => {
  const path = `/root/backup-${rng.int(10, 99)}.sh`;
  return {
    id: 'd19q-substitution',
    title: 'Command substitution + exit code',
    prompt: `Write the executable script ${path} that captures the output of a command with $( ) into a variable (e.g. NOW=$(date)) and references the exit status $? at least once (e.g. after a command, decide via if [ $? -eq 0 ]).`,
    points: 10, domain: 'Scripting',
    hints: ['VAR=$(command) captures output.', 'if [ $? -eq 0 ]; then echo ok; fi checks the last exit code.'],
    solution: `echo -e '#!/bin/bash\\nNOW=$(date)\\nif [ $? -eq 0 ]; then echo "$NOW ok"; fi' > ${path} && chmod +x ${path}`,
    check: (pre, post) => {
      const she = fileHasContent(pre, path, '#!/bin/bash');
      const subst = fileMatches(pre, path, /\$\(/);
      const code = fileMatches(pre, path, /\$\?|\beq 0\b/);
      const mode = fileModeIs(pre, path, 0o755);
      const persist = fileHasContent(post, path, '#!/bin/bash') && fileModeIs(post, path, 0o755);
      const okAll = she && subst && code && mode;
      if (okAll) return ok(['Command substitution and exit-code handling verified.']);
      const msgs: string[] = [];
      if (!she) msgs.push('Missing shebang.');
      if (!subst) msgs.push('No $( ) substitution.');
      if (!code) msgs.push('No $? / exit-code check.');
      if (!mode) msgs.push('Not executable.');
      return { functionOk: she && subst && code, persistOk: persist, messages: msgs };
    },
  };
};
const b7: TaskBuilder = (rng: RNG) => {
  const path = `/root/exists-${rng.int(10, 99)}.sh`;
  return {
    id: 'd19q-filetest',
    title: 'File-existence conditional',
    prompt: `Write the executable script ${path}: given a path as $1, use an if/[ ] test with -f or -d to report whether it is a file or a directory (else branch allowed).`,
    points: 10, domain: 'Scripting',
    hints: ['if [ -f "$1" ]; then ...; elif [ -d "$1" ]; then ...; fi', 'Remember spaces inside [ ] and the closing fi.'],
    solution: `echo -e '#!/bin/bash\\nif [ -f "$1" ]; then echo file; elif [ -d "$1" ]; then echo dir; fi' > ${path} && chmod +x ${path}`,
    check: (pre, post) => {
      const she = fileHasContent(pre, path, '#!/bin/bash');
      const cond = fileMatches(pre, path, /if\s+\[/);
      const test = fileMatches(pre, path, /(-f|-d)\s+"\$1"|(-f|-d)\s+\$1/);
      const fin = fileMatches(pre, path, /\bfi\b/);
      const mode = fileModeIs(pre, path, 0o755);
      const persist = fileHasContent(post, path, '#!/bin/bash') && fileModeIs(post, path, 0o755);
      const okAll = she && cond && test && fin && mode;
      if (okAll) return ok(['-f/-d conditional on $1 verified.']);
      const msgs: string[] = [];
      if (!she) msgs.push('Missing shebang.');
      if (!cond) msgs.push('No if construct.');
      if (!test) msgs.push('No -f/-d test against $1.');
      if (!fin) msgs.push('if not closed with fi.');
      if (!mode) msgs.push('Not executable.');
      return { functionOk: she && cond && test && fin, persistOk: persist, messages: msgs };
    },
  };
};

const modules: Module[] = [
  { id: 'd19m1', title: 'Script anatomy', slides: [s1a, s1b], examples: [e1], labs: [lab1, lab2, lab3],
    warmups: [
      {
        id: 'd19m1w1', kind: 'build',
        prompt: 'Build the command that gives `/root/backup.sh` read/write/execute for the owner and read/execute for group and others.',
        tiles: ['chmod', '755', '/root/backup.sh'],
        answer: ['chmod', '755', '/root/backup.sh'],
        distractors: ['644', '700', '+r', 'chown'],
        explain: '755 = rwxr-xr-x: the owner can manage the file while everyone else can run it. 644 has no execute bit, so `./backup.sh` fails with "Permission denied" — the most commonly lost point on EX200 scripting tasks.',
      },
      {
        id: 'd19m1w2', kind: 'missing',
        prompt: 'Complete the assignment so the variable NOW holds the OUTPUT of the date command, not the word itself.',
        broken: 'NOW=[ ___ ]',
        options: ['$(date)', 'date', '$date', '${date}', '`date`'],
        explain: '`$(command)` runs the command and substitutes its stdout — that is command substitution. Bare `date` would try to run a command named after the calendar text, and `$date` reads an (empty) variable called date.',
      },
      {
        id: 'd19m1w3', kind: 'mistake',
        prompt: 'You wrote /root/report.sh (shebang first, body correct) but running `./report.sh` prints "Permission denied". One of these three steps is the culprit — tap it.',
        badCmd: 'vim /root/report.sh   # typed #!/bin/bash + body, saved with :wq\nchmod 644 /root/report.sh\n./report.sh',
        answerLine: 'chmod 644 /root/report.sh',
        explain: '644 grants read but NO execute, so the kernel refuses to run the file. `chmod +x` (or 755) sets the execute bit — without it, every dot-slash invocation fails no matter how correct the script body is.',
      },
      {
        id: 'd19m1w4', kind: 'chain',
        prompt: 'In ONE line: write the two-character shebang as line 1 of a new file /root/first.sh, then — only if the write succeeded — make it executable.',
        tiles: ['printf', '"#!/bin/bash\\n"', '>', '/root/first.sh', '&&', 'chmod', '+x', '/root/first.sh'],
        answer: ['printf', '"#!/bin/bash\\n"', '>', '/root/first.sh', '&&', 'chmod', '+x', '/root/first.sh'],
        distractors: ['>>', '||', 'chown', '-r'],
        explain: '`printf` emits the shebang plus a newline so it lands as the very FIRST line — anything above it breaks the interpreter directive. `&&` only chmods when the write worked; without +x, `./first.sh` fails with Permission denied.',
      },
    ] },
  { id: 'd19m2', title: 'Conditionals & loops', slides: [s2a, s2b], examples: [e2], labs: [lab4, lab5, lab6],
    warmups: [
      {
        id: 'd19m2w1', kind: 'build',
        prompt: 'Assemble the exam-style loop: for every username listed in /root/users.txt, create the user WITH a home directory.',
        tiles: ['for', 'u', 'in', '$(cat /root/users.txt)', 'do', 'useradd -m "$u"', 'done'],
        answer: ['for', 'u', 'in', '$(cat /root/users.txt)', 'do', 'useradd -m "$u"', 'done'],
        distractors: ['while', 'read', 'fi', 'esac', 'userdel'],
        explain: '`$(cat /root/users.txt)` expands the file into the loop word list; `do`/`done` bracket the body, and `useradd -m` creates each account with a home directory. Loops close with `done` — `fi` only closes `if`.',
      },
      {
        id: 'd19m2w2', kind: 'missing',
        prompt: 'Complete the line-by-line user-creation loop so it reads each username from /root/users.txt.',
        broken: 'while read user; do useradd -m "$user"; [ ___ ] < /root/users.txt',
        options: ['done', 'fi', 'end', 'exit', 'continue'],
        explain: 'A `while read` loop is closed with `done`, and `< /root/users.txt` redirects the file into the loop so every line becomes `$user` — the pattern examiners expect for processing files line by line. `fi` closes if-statements; `end` is not bash at all.',
      },
      {
        id: 'd19m2w3', kind: 'mistake',
        prompt: 'Requirement: "if an argument WAS supplied, process it". The script below has inverted logic — tap the faulty line.',
        badCmd: '#!/bin/bash\nif [ -z "$1" ]; then\n  echo "Processing $1"\nfi',
        answerLine: 'if [ -z "$1" ]; then',
        explain: '`-z` tests for an EMPTY string, so the body runs exactly when NO argument was passed — "Processing $1" would print an empty name. To detect a supplied argument use `-n "$1"`. Keep the spaces inside `[ ]` and the quotes around variables.',
      },
      {
        id: 'd19m2w4', kind: 'chain',
        prompt: 'In ONE line: make /root/batchadd.sh executable, then — only if that worked — run it from the current directory with /root/users.txt as its first argument.',
        tiles: ['chmod', '+x', '/root/batchadd.sh', '&&', './batchadd.sh', '/root/users.txt'],
        answer: ['chmod', '+x', '/root/batchadd.sh', '&&', './batchadd.sh', '/root/users.txt'],
        distractors: ['||', 'chown', 'sudo', 'done'],
        explain: '`chmod +x` sets the execute bit and `&&` runs the script only if it succeeded. The explicit `./` is required because the current directory is not in PATH, and `/root/users.txt` arrives inside the script as `$1`.',
      },
    ] },
];

export const day19: Day = {
  day: 19,
  title: 'Bash Shell Scripting for EX200',
  domains: ['Scripting', 'Essential tools'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6, b7],
  quizCount: 8,
};
