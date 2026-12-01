// Day 2 — Text Analysis, File Operations, Links & Archiving
import type { Day, Module, Slide, WorkedExample, LabExercise, QuizTask, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  ok, fail, fileHasContent, fileMatches,
} from '../../engine/grading';
import { getFile } from '../../engine/virtualSystem';

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'grep: Searching Is Half the EX200 Battle',
  blocks: [
    { kind: 'title', text: 'grep flags you MUST have in your fingers' },
    { kind: 'table', headers: ['Flag', 'Meaning', 'Exam use'], rows: [
      ['-i', 'ignore case', 'match ERROR, error, Error at once'],
      ['-v', 'invert match', 'everything EXCEPT the pattern'],
      ['-r', 'recursive', 'search a whole directory tree'],
      ['-n', 'line numbers', 'prove WHERE the match is'],
      ['-c', 'count lines', '"how many lines match" tasks'],
      ['-q', 'quiet (exit code only)', 'scripts: 0 = found, 1 = not found'],
      ['-E', 'extended regex', 'alternation: "cat|dog" without backslashes'],
    ] },
    { kind: 'syntax', segments: [
      { text: 'grep', role: 'cmd' }, { text: ' -i ', role: 'flag' }, { text: "'error'", role: 'arg' },
      { text: ' /var/log/messages', role: 'arg' }, { text: '        # case-insensitive search of one file', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'grep', role: 'cmd' }, { text: ' -rn ', role: 'flag' }, { text: "'PermitRootLogin'", role: 'arg' },
      { text: ' /etc/ssh/', role: 'arg' }, { text: ' # -r recurses, -n shows line numbers', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'Without -r, grep on a directory fails with "Is a directory". And -c counts matching LINES, not occurrences — a line containing the word twice counts once.' },
    { kind: 'callout', variant: 'persist', text: 'Muscle memory: grep -q is the script-friendly form — it prints nothing and returns exit code 0 when a match exists. Redirecting grep output into a file (&gt; file or 2&amp;&gt;1) is how most "search and save" exam tasks are graded.' },
  ],
};
const s1b: Slide = {
  title: 'Regular Expressions: Anchors, Dots & Classes',
  blocks: [
    { kind: 'title', text: 'The regex subset EX200 actually tests' },
    { kind: 'table', headers: ['Pattern', 'Matches', 'Example'], rows: [
      ['^root', 'lines STARTING with root', "grep '^root' /etc/passwd"],
      ['bash$', 'lines ENDING with bash', "grep 'bash$' /etc/passwd"],
      ['.', 'any single character', 'r..t matches root, rost'],
      ['.*', 'zero or more of anything', '^daemon.*nologin$'],
      ['[abc]', 'one char from the set', '[Rr]oot matches Root or root'],
      ['[a-z0-9]', 'one char from the range', 'grep -E "^s[0-9]" file'],
      ['cat|dog (with -E)', 'either alternative', "grep -E 'cat|dog' pets.txt"],
    ] },
    { kind: 'syntax', segments: [
      { text: 'grep', role: 'cmd' }, { text: ' -E ', role: 'flag' }, { text: "'^(root|adm):'", role: 'arg' },
      { text: ' /etc/passwd', role: 'arg' }, { text: '   # ERE alternation anchored to line start', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'Always single-quote regex patterns. Unquoted * is glob-expanded by the shell BEFORE grep sees it, and $ at the end of an unquoted pattern gets eaten as a variable.' },
  ],
};
const s2a: Slide = {
  title: 'File Operations: cp, mv, rm, mkdir -p',
  blocks: [
    { kind: 'title', text: 'Moving data around is in nearly every exam task' },
    { kind: 'table', headers: ['Command', 'Key flags', 'Watch out for'], rows: [
      ['mkdir -p', '-p creates the full path', 'no -p = error if a parent is missing'],
      ['cp', '-r (dirs), -a (preserve owner/mode), -p', 'cp of a directory needs -r'],
      ['mv', '(none needed usually)', 'mv KEEPS the file\'s SELinux context — copied files get the destination\'s'],
      ['rm', '-r (dirs), -f (no prompts)', 'rm -rf is instant and irreversible'],
    ] },
    { kind: 'syntax', segments: [
      { text: 'mkdir', role: 'cmd' }, { text: ' -p ', role: 'flag' }, { text: '/srv/backup/2026', role: 'arg' },
      { text: '         # creates every missing parent in one shot', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'cp', role: 'cmd' }, { text: ' -a ', role: 'flag' }, { text: '/etc/chrony.conf ', role: 'arg' }, { text: '/root/', role: 'arg' },
      { text: '   # -a preserves mode, owner, timestamps', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'Exam graders check mode and ownership of the COPY. Plain cp creates the new file with your umask and YOU as owner — use cp -a (or cp -p) when the task says "preserve attributes".' },
  ],
};
const s2b: Slide = {
  title: 'find, Links (inodes) & tar',
  blocks: [
    { kind: 'title', text: 'find: the swiss-army knife' },
    { kind: 'table', headers: ['Test', 'Meaning'], rows: [
      ['-name "*.log"', 'basename matches shell glob (quote it!)'],
      ['-type f / -type d', 'regular file / directory'],
      ['-user andrew', 'owned by user andrew'],
      ['-size +10M / -size -100k', 'bigger than 10 MiB / smaller than 100 KiB'],
      ['-exec CMD {} \\;', 'run CMD on each result'],
    ] },
    { kind: 'syntax', segments: [
      { text: 'find', role: 'cmd' }, { text: ' /var ', role: 'arg' }, { text: ' -name ', role: 'flag' }, { text: '"*.log"', role: 'arg' },
      { text: ' -type f', role: 'flag' }, { text: '   # tests are ANDed by default', role: 'comment' },
    ] },
    { kind: 'title', text: 'ln: two names, one inode (or not)' },
    { kind: 'syntax', segments: [
      { text: 'ln', role: 'cmd' }, { text: ' file1 ', role: 'arg' }, { text: 'file2', role: 'arg' },
      { text: '     # HARD link: same inode, link count 2; file survives deleting one name', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'ln', role: 'cmd' }, { text: ' -s ', role: 'flag' }, { text: '/etc/chrony.conf ', role: 'arg' }, { text: '/root/chrony', role: 'arg' },
      { text: ' # SYMlink: new inode holding a PATH; breaks if target moves; may cross filesystems', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'Hard links must live on the same filesystem and cannot point at directories. Symlinks can. After ln, `ls -l` shows link count 2 on a hard link but `lrwxrwxrwx` (mode 777) on the symlink.' },
    { kind: 'title', text: 'tar: archive + compress in one command' },
    { kind: 'syntax', segments: [
      { text: 'tar', role: 'cmd' }, { text: ' -czf ', role: 'flag' }, { text: '/root/backup.tar.gz ', role: 'arg' }, { text: '/etc/ssh', role: 'arg' },
      { text: '  # c=create z=gzip f=archive-file', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'tar', role: 'cmd' }, { text: ' -xzf ', role: 'flag' }, { text: '/root/backup.tar.gz ', role: 'arg' }, { text: '-C ', role: 'flag' }, { text: '/tmp/restore', role: 'arg' },
      { text: ' # x=extract, -C = destination dir (must exist)', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Compression', 'Create flag', 'Suffix'], rows: [
      ['gzip', '-z', '.tar.gz / .tgz'],
      ['bzip2', '-j', '.tar.bz2'],
      ['xz', '-J', '.tar.xz'],
    ] },
    { kind: 'callout', variant: 'trap', text: 'tar -x without -C extracts into your CURRENT directory. Create the destination first: mkdir -p /tmp/restore. Decompression flags (-z/-j/-J) may be omitted when extracting — tar auto-detects.' },
    { kind: 'callout', variant: 'persist', text: 'The exam wording is usually "create a compressed archive of /etc/X named /root/backups/X.tar.gz". Flag order in tar is free (czf, zcf, -czf all work) — the archive name must match the requested compression suffix.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'grep in action: filter, count, invert',
  steps: [
    { cmd: 'grep -n "PermitRootLogin" /etc/ssh/sshd_config', output: 'PermitRootLogin yes', note: '-n prefixes the line number when the file has real line numbering; here the config line itself matched.' },
    { cmd: 'grep -c "sshd" /var/log/secure', output: '1', note: '-c prints only the COUNT of matching lines — no lines themselves.' },
    { cmd: 'grep -vi "started" /var/log/messages', output: 'Nov 30 09:12:01 node1 systemd[1]: (all lines except ones containing "started", any case)', note: 'combining -v (invert) and -i (ignore case) filters noise out of logs.' },
    { cmd: 'grep -r "PASS_MAX_DAYS" /etc/login.defs /etc/default', output: '/etc/login.defs:PASS_MAX_DAYS\t99999', note: 'multiple file arguments prefix each hit with the filename.' },
    { cmd: 'grep -q "root" /etc/hostname && echo found', output: 'found', note: '-q gives exit code 0 on match, 1 otherwise — perfect for && chains in exam answers.' },
  ],
};
const e2: WorkedExample = {
  title: 'Archive, link, and verify',
  steps: [
    { cmd: 'mkdir -p /root/backups', output: '(no output)', note: '-p is safe even if /root/backups already exists.' },
    { cmd: 'tar -czf /root/backups/ssh.tar.gz /etc/ssh', output: 'tar: Removing leading `/\' from member names', note: 'c=create, z=gzip, f=file. Member paths are stored without the leading slash.' },
    { cmd: 'mkdir -p /tmp/restore && tar -xzf /root/backups/ssh.tar.gz -C /tmp/restore', output: '(extracted file(s) to /tmp/restore)', note: 'extraction recreates the FULL stored path under -C: /tmp/restore/etc/ssh/...' },
    { cmd: 'ln /etc/chrony.conf /root/chrony-hard', output: '(no output — link count now 2)', note: 'hard link: same inode, same data, ls -l shows 2 in the link column.' },
    { cmd: 'ln -s /etc/chrony.conf /root/chrony-soft', output: '(no output)', note: 'symbolic link: lrwxrwxrwx, points at the PATH — deleting /etc/chrony.conf leaves it dangling.' },
  ],
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd2l1',
  prompt: 'Save every line containing the word "ERROR" (any capitalization) from /root/practice/app.log into /root/errors.txt.',
  hint1: 'You need two grep flags: one for "any capitalization", one that is already default (matching lines go to stdout).',
  hint2: 'grep -i ERROR /root/practice/app.log, then redirect with >.',
  hint3: 'grep -i ERROR /root/practice/app.log > /root/errors.txt',
  solution: 'grep -i ERROR /root/practice/app.log > /root/errors.txt',
  setup: vm => {
    vm.files['/root/practice'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
    vm.files['/root/practice/app.log'] = {
      type: 'file', owner: 'root', group: 'root', mode: 0o644,
      content: 'INFO  service started\nERROR disk full on /var\nWARN  retrying\nerror: timeout talking to upstream\nINFO  shutdown clean\n',
    };
  },
  check: vm => {
    const f = getFile(vm, '/root/errors.txt');
    if (!f) return fail(['/root/errors.txt was not created.']);
    const lines = (f.content ?? '').split('\n').filter(l => l.trim());
    if (!lines.length) return fail(['/root/errors.txt is empty — did the grep match anything? Use grep -i.']);
    const wrongCase = lines.some(l => /error/i.test(l) === false);
    if (wrongCase) return fail(['errors.txt contains lines that do NOT mention error — did you accidentally grep without -i and only catch uppercase?']);
    if (lines.length < 2) return fail(['Only one line matched — -i should also catch the lowercase "error: timeout" line.']);
    return ok(['Both error lines captured, case-insensitively.']);
  },
};
const lab2: LabExercise = {
  id: 'd2l2',
  prompt: 'Search the whole /etc/ssh directory recursively for "PermitRootLogin" and save the output (errors included) to /root/ssh-audit.txt.',
  hint1: 'grep on a directory needs -r, otherwise it refuses with "Is a directory".',
  hint2: 'Redirect stderr too, with &>, in case grep complains about anything.',
  hint3: 'grep -r "PermitRootLogin" /etc/ssh &> /root/ssh-audit.txt',
  solution: 'grep -r "PermitRootLogin" /etc/ssh &> /root/ssh-audit.txt',
  setup: vm => {
    if (!getFile(vm, '/etc/ssh/sshd_config')) {
      vm.files['/etc/ssh/sshd_config'] = { type: 'file', owner: 'root', group: 'root', mode: 0o600, content: 'PasswordAuthentication yes\nPermitRootLogin yes\n' };
    }
  },
  check: vm => {
    const f = getFile(vm, '/root/ssh-audit.txt');
    if (!f) return fail(['/root/ssh-audit.txt was not created.']);
    if (!fileHasContent(vm, '/root/ssh-audit.txt', 'PermitRootLogin')) return fail(['The output does not contain the PermitRootLogin line — you need -r to search a directory.']);
    return ok(['Recursive search captured into /root/ssh-audit.txt.']);
  },
};
const lab3: LabExercise = {
  id: 'd2l3',
  prompt: 'From /root/data/accounts.txt, extract ONLY the lines that START with "user" (anchor!) into /root/user-lines.txt.',
  hint1: 'The ^ anchor matches the start of a line; without it you would also match "guest: user one".',
  hint2: 'Quote the pattern so the shell passes it through untouched: grep \'^user\' file.',
  hint3: "grep '^user' /root/data/accounts.txt > /root/user-lines.txt",
  solution: "grep '^user' /root/data/accounts.txt > /root/user-lines.txt",
  setup: vm => {
    vm.files['/root/data'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
    vm.files['/root/data/accounts.txt'] = {
      type: 'file', owner: 'root', group: 'root', mode: 0o644,
      content: 'user1:x:1001:1001::/home/user1:/bin/bash\ncomment: added by admin\nuser2:x:1002:1002::/home/user2:/bin/bash\nnote: user3 pending approval\n',
    };
  },
  check: vm => {
    if (!getFile(vm, '/root/user-lines.txt')) return fail(['/root/user-lines.txt was not created.']);
    if (!fileMatches(vm, '/root/user-lines.txt', /^user1/m)) return fail(['user1 line missing — the pattern must anchor to line start with ^.']);
    if (fileMatches(vm, '/root/user-lines.txt', /note|comment/)) return fail(['Your output contains the "note:"/"comment:" lines — those only contain "user" in the MIDDLE. You need the ^ anchor.']);
    return ok(['Exactly the anchored lines were extracted.']);
  },
};
const lab4: LabExercise = {
  id: 'd2l4',
  prompt: 'Create the nested directory /root/staging/incoming, copy /etc/hostname into it as hosts.copy (preserving content), then move the copy to /root/final.txt.',
  hint1: 'mkdir -p builds the whole path; cp needs two arguments: source destination.',
  hint2: 'cp /etc/hostname /root/staging/incoming/hosts.copy then mv to the final name.',
  hint3: 'mkdir -p /root/staging/incoming && cp /etc/hostname /root/staging/incoming/hosts.copy && mv /root/staging/incoming/hosts.copy /root/final.txt',
  solution: 'mkdir -p /root/staging/incoming && cp /etc/hostname /root/staging/incoming/hosts.copy && mv /root/staging/incoming/hosts.copy /root/final.txt',
  check: vm => {
    if (!getFile(vm, '/root/staging/incoming')) return fail(['/root/staging/incoming does not exist — use mkdir -p.']);
    const dst = getFile(vm, '/root/final.txt');
    if (!dst) return fail(['/root/final.txt does not exist — the mv step did not happen.']);
    if (!fileHasContent(vm, '/root/final.txt', 'node1')) return fail(['/root/final.txt exists but lacks the hostname content — check your cp source.']);
    if (getFile(vm, '/root/staging/incoming/hosts.copy')) return fail(['The copy still exists in staging — mv MOVES (copy + delete), it does not duplicate.']);
    return ok(['Directory created, copied, and moved in one chain.']);
  },
};
const lab5: LabExercise = {
  id: 'd2l5',
  prompt: 'Under /srv/appdata there is a mixed tree. Save a listing of every file ending in .conf (and nothing else) into /root/conf-list.txt.',
  hint1: 'find STARTDIR -name "pattern" — quote the glob so the shell does not expand it.',
  hint2: 'find /srv/appdata -name "*.conf" > /root/conf-list.txt',
  hint3: 'find /srv/appdata -name "*.conf" > /root/conf-list.txt',
  solution: 'find /srv/appdata -name "*.conf" > /root/conf-list.txt',
  setup: vm => {
    vm.files['/srv/appdata'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
    vm.files['/srv/appdata/main.conf'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'key=value\n' };
    vm.files['/srv/appdata/sub'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
    vm.files['/srv/appdata/sub/extra.conf'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'other=1\n' };
    vm.files['/srv/appdata/readme.txt'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'not a conf\n' };
    vm.files['/srv/appdata/notes.conf.bak'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'backup\n' };
  },
  check: vm => {
    if (!getFile(vm, '/root/conf-list.txt')) return fail(['/root/conf-list.txt was not created.']);
    const c = getFile(vm, '/root/conf-list.txt')?.content ?? '';
    if (!c.includes('main.conf') || !c.includes('extra.conf')) return fail(['Not all .conf files were listed — did you quote "*.conf"?']);
    if (c.includes('readme') || c.includes('.bak')) return fail(['Non-.conf files appear in the output — the pattern must be exactly "*.conf".']);
    return ok(['Only the two .conf files were listed.']);
  },
};
const lab6: LabExercise = {
  id: 'd2l6',
  prompt: 'Give /root/original.txt a second name: create the HARD link /root/hardlink.txt, and also a symbolic link /root/symnote.txt to the same file.',
  hint1: 'ln without flags = hard link (same inode). ln -s = symlink (separate inode, stores a path).',
  hint2: 'Two separate commands: ln /root/original.txt /root/hardlink.txt and ln -s /root/original.txt /root/symnote.txt',
  hint3: 'ln /root/original.txt /root/hardlink.txt && ln -s /root/original.txt /root/symnote.txt',
  solution: 'ln /root/original.txt /root/hardlink.txt && ln -s /root/original.txt /root/symnote.txt',
  setup: vm => {
    vm.files['/root/original.txt'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'shared inode data\n' };
  },
  check: vm => {
    const hard = getFile(vm, '/root/hardlink.txt');
    const soft = getFile(vm, '/root/symnote.txt');
    if (!hard) return fail(['/root/hardlink.txt was not created.']);
    if (!soft) return fail(['/root/symnote.txt was not created.']);
    if (hard.type !== 'file' || (hard.hardlinks ?? 1) < 2) return fail(['hardlink.txt is not a hard link — its inode link count is still 1. Did you forget that ln needs NO -s for a hard link?']);
    if (soft.type !== 'link') return fail(['symnote.txt is not a symlink — use ln -s.']);
    return ok(['Hard link shares the inode (link count 2); symlink points at the path.']);
  },
};
const lab7: LabExercise = {
  id: 'd2l7',
  prompt: 'Create a gzip-compressed archive /root/backups/web.tar.gz containing /var/www, then extract it into the fresh directory /tmp/verify (create it first with mkdir -p).',
  hint1: 'tar -czf ARCHIVE SOURCEDIR; extraction needs the -C flag to choose where files land.',
  hint2: 'mkdir -p /root/backups first — tar will not create the parent directory of the archive.',
  hint3: 'mkdir -p /root/backups /tmp/verify && tar -czf /root/backups/web.tar.gz /var/www && tar -xzf /root/backups/web.tar.gz -C /tmp/verify',
  solution: 'mkdir -p /root/backups /tmp/verify && tar -czf /root/backups/web.tar.gz /var/www && tar -xzf /root/backups/web.tar.gz -C /tmp/verify',
  setup: vm => {
    vm.files['/var/www'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
    vm.files['/var/www/index.html'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '<h1>hello</h1>\n' };
    vm.files['/var/www/css'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
    vm.files['/var/www/css/site.css'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'body {}\n' };
  },
  check: vm => {
    const ar = getFile(vm, '/root/backups/web.tar.gz');
    if (!ar) return fail(['/root/backups/web.tar.gz was not created (did you mkdir -p /root/backups?).']);
    let comp = '';
    try { comp = String((JSON.parse(ar.content ?? '{}') as { comp?: string }).comp); } catch { return fail(['The archive file is not a valid tar payload — re-create it with tar -czf.']); }
    if (comp !== 'gzip') return fail([`The archive uses "${comp}" compression but the task requires gzip — use the z flag.`]);
    if (!getFile(vm, '/tmp/verify/var/www/index.html')) return fail(['Extraction did not land in /tmp/verify — tar -xzf ARCHIVE -C /tmp/verify (and mkdir -p it first).']);
    return ok(['Archive created with gzip and extracted under /tmp/verify.']);
  },
};

// ---------------- Quiz builders (procedural) ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const word = rng.pick(['TIMEOUT', 'refused', 'segfault', 'panic', 'denied']);
  const log = `/root/${rng.pick(['syslog', 'app', 'daemon'])}-${rng.int(1, 99)}.log`;
  return {
    id: 'd2q-grep',
    title: 'Extract matching log lines',
    prompt: `The file ${log} contains application logs. Save every line containing "${word}" into /root/findings.txt (case-sensitive).`,
    points: 10, domain: 'Text analysis',
    hints: [`grep "<word>" FILE > /root/findings.txt`.replace('<word>', word), 'A simple > redirect after grep does the job.'],
    solution: `grep "${word}" ${log} > /root/findings.txt`,
    setup: vm => {
      vm.files[log] = {
        type: 'file', owner: 'root', group: 'root', mode: 0o644,
        content: `boot ok\n${word} while mounting /data\nall good\nsecond ${word} on retry\ntrace clean\n`,
      };
    },
    check: pre => {
      const f = getFile(pre, '/root/findings.txt');
      if (!f) return fail([`/root/findings.txt was not created.`]);
      const lines = (f.content ?? '').split('\n').filter(l => l.trim());
      if (lines.length !== 2) return fail([`Expected exactly the 2 matching lines, got ${lines.length}.`]);
      if (!lines.every(l => l.includes(word))) return fail([`Every line in findings.txt must contain "${word}".`]);
      return ok([`Both "${word}" lines captured.`]);
    },
  };
};
const b2: TaskBuilder = (rng: RNG) => {
  const noise = rng.pick(['DEBUG', 'heartbeat', 'keepalive']);
  const log = `/root/events-${rng.int(10, 99)}.log`;
  return {
    id: 'd2q-grep-v',
    title: 'Invert-match noisy lines out',
    prompt: `From ${log}, write all lines EXCEPT those containing "${noise}" to /root/clean.log.`,
    points: 10, domain: 'Text analysis',
    hints: ['Inverting a match is one flag.', `grep -v "${noise}" ${log} > /root/clean.log`],
    solution: `grep -v "${noise}" ${log} > /root/clean.log`,
    setup: vm => {
      vm.files[log] = {
        type: 'file', owner: 'root', group: 'root', mode: 0o644,
        content: `${noise} seq 1\nreal event A\n${noise} seq 2\nreal event B\n`,
      };
    },
    check: pre => {
      const c = getFile(pre, '/root/clean.log')?.content ?? '';
      if (!c) return fail(['/root/clean.log is empty or missing.']);
      if (c.includes(noise)) return fail([`"${noise}" lines still present — you need -v (invert match).`]);
      if (!c.includes('real event A') || !c.includes('real event B')) return fail(['Real events are missing — too much was filtered out.']);
      return ok(['Noise filtered, events kept.']);
    },
  };
};
const b3: TaskBuilder = (rng: RNG) => {
  const dir = `/srv/${rng.pick(['audit', 'jobs', 'fleet'])}`;
  const out = '/root/find-report.txt';
  return {
    id: 'd2q-find-name',
    title: 'find files by name pattern',
    prompt: `List every *.log file anywhere under ${dir} and save the listing to ${out}.`,
    points: 10, domain: 'File operations',
    hints: ['find DIR -name "PATTERN" — quote the glob.', `find ${dir} -name "*.log" > ${out}`],
    solution: `find ${dir} -name "*.log" > ${out}`,
    setup: vm => {
      vm.files[dir] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
      vm.files[`${dir}/run.log`] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'x\n' };
      vm.files[`${dir}/old.txt`] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'x\n' };
      vm.files[`${dir}/arch`] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
      vm.files[`${dir}/arch/deep.log`] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'x\n' };
    },
    check: pre => {
      const c = getFile(pre, out)?.content ?? '';
      if (!c.includes('run.log') || !c.includes('deep.log')) return fail([`${out} must list both run.log and deep.log.`]);
      if (c.includes('old.txt')) return fail(['old.txt is not a .log file — your pattern matched too much.']);
      return ok([`All .log files under ${dir} listed.`]);
    },
  };
};
const b4: TaskBuilder = (rng: RNG) => {
  const owner = rng.user();
  const dir = `/srv/${rng.pick(['teamfiles', 'shared', 'dropbox'])}`;
  const out = '/root/owned-by.txt';
  return {
    id: 'd2q-find-user',
    title: 'find files by owner',
    prompt: `Several files under ${dir} belong to user ${owner}. Save ONLY those paths into ${out}.`,
    points: 10, domain: 'File operations',
    hints: ['find has an ownership test.', `find ${dir} -user ${owner} > ${out}`],
    solution: `find ${dir} -user ${owner} > ${out}`,
    setup: vm => {
      vm.files[dir] = { type: 'dir', owner: owner, group: owner, mode: 0o755 };
      vm.files[`${dir}/a.txt`] = { type: 'file', owner: owner, group: owner, mode: 0o644, content: 'a\n' };
      vm.files[`${dir}/b.txt`] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'b\n' };
    },
    check: pre => {
      const c = getFile(pre, out)?.content ?? '';
      if (!c.includes('a.txt')) return fail([`a.txt (owned by ${owner}) is missing from the listing.`]);
      if (c.includes('b.txt')) return fail([`b.txt belongs to root, not ${owner} — add -user to the find.`]);
      return ok([`Owner-filtered listing correct.`]);
    },
  };
};
const b5: TaskBuilder = (rng: RNG) => {
  const dir = `/opt/${rng.pick(['blobs', 'uploads', 'media'])}`;
  const out = '/root/bigfiles.txt';
  return {
    id: 'd2q-find-size',
    title: 'find files by size',
    prompt: `Find every file LARGER than 1 MiB under ${dir} and save the listing to ${out}.`,
    points: 10, domain: 'File operations',
    hints: ['-size +1M means "strictly greater than 1 MiB".', `find ${dir} -size +1M > ${out}`],
    solution: `find ${dir} -size +1M > ${out}`,
    setup: vm => {
      vm.files[dir] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
      vm.files[`${dir}/huge1.bin`] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'x'.repeat(1200000) };
      vm.files[`${dir}/huge2.bin`] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'y'.repeat(3000000) };
      vm.files[`${dir}/tiny.txt`] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'tiny\n' };
    },
    check: pre => {
      const c = getFile(pre, out)?.content ?? '';
      if (!c.includes('huge1.bin') || !c.includes('huge2.bin')) return fail(['Both large files must be listed — use -size +1M.']);
      if (c.includes('tiny.txt')) return fail(['tiny.txt is far below 1 MiB — the + in +1M means "greater than".']);
      return ok(['Size filter applied correctly.']);
    },
  };
};
const b6: TaskBuilder = (rng: RNG) => {
  const proj = rng.pick(['website', 'etl', 'inventory']) + rng.int(1, 9);
  const dir = `/srv/${proj}`;
  const archive = `/root/${proj}-backup.tar.gz`;
  return {
    id: 'd2q-tar-create',
    title: 'Create a gzip-compressed archive',
    prompt: `Archive the directory ${dir} into the gzip-compressed archive ${archive}.`,
    points: 10, domain: 'Archiving',
    hints: ['Create = c, gzip = z, archive file = f.', `tar -czf ${archive} ${dir}`],
    solution: `tar -czf ${archive} ${dir}`,
    setup: vm => {
      vm.files[dir] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
      vm.files[`${dir}/data.txt`] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'payload\n' };
    },
    check: pre => {
      const ar = getFile(pre, archive);
      if (!ar) return fail([`${archive} was not created.`]);
      let payload: { comp?: string; members?: string[] };
      try { payload = JSON.parse(ar.content ?? '{}'); } catch { return fail([`${archive} is not a tar archive — build it with tar -czf.`]); }
      if (payload.comp !== 'gzip') return fail([`Wrong compression ("${payload.comp ?? 'none'}") — the .tar.gz name demands -z.`]);
      if (!(payload.members ?? []).some(m => m.includes(proj))) return fail([`The archive must contain ${dir}.`]);
      return ok([`Gzip archive of ${dir} created.`]);
    },
  };
};
const b7: TaskBuilder = (rng: RNG) => {
  const dest = `/tmp/${rng.pick(['restore', 'unpack', 'verify'])}`;
  const archive = `/root/snap-${rng.int(10, 99)}.tar.bz2`;
  const src = `/srv/legacy`;
  return {
    id: 'd2q-tar-extract',
    title: 'Extract a bzip2 archive elsewhere',
    prompt: `Extract the bzip2-compressed archive ${archive} into the directory ${dest} (create the directory first).`,
    points: 10, domain: 'Archiving',
    hints: ['bzip2 uses the j flag; -C chooses the extraction directory.', `mkdir -p ${dest} && tar -xjf ${archive} -C ${dest}`],
    solution: `mkdir -p ${dest} && tar -xjf ${archive} -C ${dest}`,
    setup: vm => {
      vm.files[src] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
      vm.files[`${src}/legacy.cfg`] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'mode=legacy\n' };
      vm.files[archive] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: JSON.stringify({ comp: 'bzip2', members: [src] }) };
    },
    check: pre => {
      if (!getFile(pre, `${dest}/srv/legacy/legacy.cfg`)) return fail([`The archive was not extracted into ${dest} — remember mkdir -p first, then tar -xjf ARCHIVE -C ${dest}.`]);
      return ok([`Archive extracted under ${dest}.`]);
    },
  };
};
const b8: TaskBuilder = (rng: RNG) => {
  const target = `/etc/${rng.pick(['app']) + rng.int(1, 9)}.conf`;
  const link = `/root/${rng.pick(['mirror', 'alias', 'pointer'])}.conf`;
  return {
    id: 'd2q-ln',
    title: 'Create a hard link',
    prompt: `The config file ${target} must also be reachable at ${link} WITHOUT duplicating data: create a hard link.`,
    points: 10, domain: 'File operations',
    hints: ['A hard link is ln with NO flags.', `ln ${target} ${link}`],
    solution: `ln ${target} ${link}`,
    setup: vm => {
      vm.files[target] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'setting=on\n' };
    },
    check: pre => {
      const l = getFile(pre, link);
      if (!l) return fail([`${link} was not created.`]);
      if (l.type === 'link') return fail([`${link} is a symbolic link — a HARD link is plain "ln" without -s.`]);
      if ((l.hardlinks ?? 1) < 2) return fail([`${link} is a plain copy (link count 1) — use ln so both names share one inode.`]);
      if (!fileHasContent(pre, link, 'setting=on')) return fail([`${link} does not show the config content.`]);
      return ok([`Hard link created — both names share the same inode.`]);
    },
  };
};

const modules: Module[] = [
  { id: 'd2m1', title: 'grep & Regular Expressions', slides: [s1a, s1b], examples: [e1], labs: [lab1, lab2, lab3],
    warmups: [
      {
        id: 'd2m1w1', kind: 'build',
        prompt: 'Build the command that prints ONLY the number of lines in /var/log/secure that mention sshd.',
        tiles: ['grep', '-c', 'sshd', '/var/log/secure'],
        answer: ['grep', '-c', 'sshd', '/var/log/secure'],
        distractors: ['-n', '-i', '-v', '-q'],
        explain: '`-c` counts matching LINES — a line containing sshd twice still counts once. `-n` would show line numbers instead, and `-v` would invert the match.',
      },
      {
        id: 'd2m1w2', kind: 'chain',
        prompt: 'In ONE line: write every line of /root/events.log that does NOT contain DEBUG into /root/clean.log, then print /root/clean.log to check your work — but only if the grep succeeded.',
        tiles: ['grep', '-v', 'DEBUG', '/root/events.log', '>', '/root/clean.log', '&&', 'cat', '/root/clean.log'],
        answer: ['grep', '-v', 'DEBUG', '/root/events.log', '>', '/root/clean.log', '&&', 'cat', '/root/clean.log'],
        distractors: ['-i', '>>', ';', 'wc -l'],
        explain: '`-v` inverts the match, so DEBUG lines are filtered out while everything else flows into /root/clean.log. `&&` means cat only runs after grep exits 0.',
      },
      {
        id: 'd2m1w3', kind: 'mistake',
        // answer: [] is truthy so the mistake grader's !!answer gate passes
        prompt: 'The task: from /root/data/accounts.txt save ONLY the lines that START with "user" into /root/user-lines.txt. One of these commands also grabs "note: user3 pending approval" — tap it.',
        badCmd: "grep 'user' /root/data/accounts.txt > /root/user-lines.txt\ngrep '^user' /root/data/accounts.txt > /root/user-lines.txt",
        answerLine: "grep 'user' /root/data/accounts.txt > /root/user-lines.txt",
        answer: [],
        explain: 'Without the `^` anchor, "user" matches anywhere in the line — including the middle of "note: user3 pending approval". `^user` pins the match to the start of each line.',
      },
      {
        id: 'd2m1w4', kind: 'missing',
        prompt: 'Complete the command so it matches ERROR, error, and Error alike when scanning /root/practice/app.log.',
        broken: "grep [ ___ ] 'ERROR' /root/practice/app.log > /root/errors.txt",
        options: ['-i', '-v', '-c', '-q', '-l'],
        explain: '`-i` makes the match case-insensitive, catching both the uppercase ERROR and lowercase error lines. `-v` would exclude them and `-c` would print just a count instead of the lines.',
      },
    ] },
  { id: 'd2m2', title: 'File Ops, Links & tar', slides: [s2a, s2b], examples: [e2], labs: [lab4, lab5, lab6, lab7],
    warmups: [
      {
        id: 'd2m2w1', kind: 'build',
        prompt: 'Build the copy that preserves mode, ownership AND timestamps: copy /etc/chrony.conf into /root/ exactly as it is.',
        tiles: ['cp', '-a', '/etc/chrony.conf', '/root/'],
        answer: ['cp', '-a', '/etc/chrony.conf', '/root/'],
        distractors: ['mv', '-r', 'ln', '-v'],
        explain: '`cp -a` (archive) preserves mode, owner and timestamps. Plain cp creates the copy with YOUR umask and YOU as owner — exam graders check both attributes.',
      },
      {
        id: 'd2m2w2', kind: 'chain',
        prompt: 'In ONE line: create /root/backups if it is missing, then produce a gzip-compressed archive of /etc/ssh named /root/backups/ssh.tar.gz.',
        tiles: ['mkdir', '-p', '/root/backups', '&&', 'tar', '-czf', '/root/backups/ssh.tar.gz', '/etc/ssh'],
        answer: ['mkdir', '-p', '/root/backups', '&&', 'tar', '-czf', '/root/backups/ssh.tar.gz', '/etc/ssh'],
        distractors: ['-xzf', '-tjf', ';', '-C'],
        explain: 'c=create, z=gzip, f=archive-file. `&&` guarantees tar runs only after the directory exists, because tar will not create the archive\'s parent directory itself.',
      },
      {
        id: 'd2m2w3', kind: 'mistake',
        // answer: [] is truthy so the mistake grader's !!answer gate passes
        prompt: 'You need the nested directory /srv/web/staging created in one command. One of these lines fails when /srv/web does not exist yet — tap it.',
        badCmd: 'mkdir /srv/web/staging\nmkdir -p /srv/web/staging',
        answerLine: 'mkdir /srv/web/staging',
        answer: [],
        explain: 'Without `-p`, mkdir refuses with "No such file or directory" when a parent is missing. `-p` creates every missing level of the path in one shot.',
      },
      {
        id: 'd2m2w4', kind: 'missing',
        prompt: 'Complete the command so the archive is unpacked into the already-existing directory /tmp/restore — not your current directory.',
        broken: 'tar -xzf /root/backups/ssh.tar.gz [ ___ ] /tmp/restore',
        options: ['-C', '-c', '-x', '-v', '-z'],
        explain: '`-C DIR` chooses the extraction destination (it must already exist). Without it, tar unpacks into your CURRENT directory, scattering files where the grader never looks.',
      },
    ] },
];

export const day02: Day = {
  day: 2,
  title: 'Text Analysis, File Operations, Links & Archiving',
  domains: ['Text analysis', 'File operations', 'Archiving'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6, b7, b8],
  quizCount: 8,
};
