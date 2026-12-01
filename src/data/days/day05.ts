// Day 5 — Software Management: RPM, DNF & Flatpak (RHEL 10)
import type { Day, Module, Slide, WorkedExample, LabExercise, QuizTask, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  ok, fail, pkgInstalled, flatpakInstalled, flatpakRemote,
} from '../../engine/grading';
import { getFile } from '../../engine/virtualSystem';

// ---------------- Repo-file grader (Day 5) ----------------
function parseRepoFile(vm: import('../../engine/virtualSystem').RhelVM, path: string, repoId: string) {
  const f = getFile(vm, path);
  const c = f?.content ?? '';
  return {
    exists: !!f,
    idOk: new RegExp('^\\[' + repoId + '\\]\\s*$', 'm').test(c),
    baseurlOk: /^baseurl\s*=\s*https?:\/\//m.test(c),
    gpgcheckOk: /^gpgcheck\s*=\s*1\s*$/m.test(c),
    gpgkeyOk: /^gpgkey\s*=\s*https?:\/\//m.test(c),
    enabledOk: !/^enabled\s*=\s*0/m.test(c),
  };
}
function seedRepos(vm: import('../../engine/virtualSystem').RhelVM): void {
  vm.repos['baseos'] = { baseurl: 'https://servera.example.com/BaseOS', enabled: true, gpgcheck: true, gpgkey: 'https://servera.example.com/GPG-KEY' };
  vm.repos['appstream'] = { baseurl: 'https://servera.example.com/AppStream', enabled: true, gpgcheck: true, gpgkey: 'https://servera.example.com/GPG-KEY' };
}

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'Repo Files: /etc/yum.repos.d/*.repo',
  blocks: [
    { kind: 'title', text: 'Every dnf action is defined by .repo files' },
    { kind: 'text', text: 'dnf resolves packages ONLY through repositories listed in /etc/yum.repos.d/*.repo. RHEL 10 ships two: BaseOS (core packages, base system) and AppStream (applications, languages, tools). On the exam you may need to add a local repo before you can install anything.' },
    { kind: 'code', code: '[rhel10-baseos]\nname=RHEL 10 BaseOS\nbaseurl=https://content.example.com/rhel10/BaseOS\ngpgcheck=1\ngpgkey=https://content.example.com/RHEL10-GPG-KEY\nenabled=1' },
    { kind: 'table', headers: ['Directive', 'Meaning'], rows: [
      ['[repo-id]', 'unique section header — dnf ignores the whole file if missing'],
      ['name=', 'human-readable description (shown by dnf repolist)'],
      ['baseurl=', 'direct URL/file:// path to repodata — https:// or file:///'],
      ['gpgcheck=1', 'verify package signatures (EX200 always wants 1)'],
      ['gpgkey=', 'URL/file:// of the signing key, required when gpgcheck=1'],
      ['enabled=1', 'repo active (default is 1 — omit unless disabling)'],
    ] },
    { kind: 'syntax', segments: [
      { text: 'vim', role: 'cmd' }, { text: ' /etc/yum.repos.d/rhel10.repo', role: 'arg' },
      { text: '   # exam repo files are written by editor', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: gpgcheck=1 WITHOUT a gpgkey= line means every transaction fails the signature check — and a missing [repo-id] header means dnf silently ignores the entire file. Check both before running dnf.' },
  ],
};
const s1b: Slide = {
  title: 'dnf Command Anatomy',
  blocks: [
    { kind: 'title', text: 'The verbs EX200 actually asks for' },
    { kind: 'syntax', segments: [
      { text: 'dnf', role: 'cmd' }, { text: ' install', role: 'arg' }, { text: ' rsync', role: 'arg' },
      { text: '      # also remove / update — install persists across reboot', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'dnf', role: 'cmd' }, { text: ' search', role: 'arg' }, { text: ' ftp', role: 'arg' },
      { text: '        # match names AND summaries' , role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'dnf', role: 'cmd' }, { text: ' provides', role: 'arg' }, { text: ' mount.nfs', role: 'arg' },
      { text: ' # which package owns a file/capability?', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'dnf', role: 'cmd' }, { text: ' list installed', role: 'arg' }, { text: ' | ', role: 'op' }, { text: 'grep', role: 'cmd' }, { text: ' http', role: 'arg' },
      { text: '  # inventory check', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'dnf', role: 'cmd' }, { text: ' repolist', role: 'arg' },
      { text: '          # confirm your .repo files were picked up', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'dnf', role: 'cmd' }, { text: ' group install', role: 'arg' }, { text: ' System-Tools', role: 'arg' },
      { text: '  # meta-package groups too', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'persist', text: 'PERSIST: installed packages and .repo files live on disk — they always survive a reboot. The persistence risk is the SERVICE the package provides: dnf installs httpd but leaves it disabled. Pair installs with systemctl enable --now when the task says the service must run.' },
    { kind: 'callout', variant: 'tip', text: 'Exam translations: "install the web server" = dnf install httpd; "which package provides X" = dnf provides X; "make sure packages can be installed from the local repo" = write the .repo file, then dnf repolist to verify.' },
  ],
};
const s2a: Slide = {
  title: 'rpm Query Anatomy',
  blocks: [
    { kind: 'title', text: 'rpm is the low-level truth about packages' },
    { kind: 'syntax', segments: [
      { text: 'rpm', role: 'cmd' }, { text: ' -qa', role: 'flag' },
      { text: '            # list EVERY installed package (name-ver-rel.arch)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'rpm', role: 'cmd' }, { text: ' -q ', role: 'flag' }, { text: 'chrony', role: 'arg' },
      { text: '        # is this exact package installed? (exit code = answer)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'rpm', role: 'cmd' }, { text: ' -qi ', role: 'flag' }, { text: 'chrony', role: 'arg' },
      { text: '        # info: version, size, summary, vendor', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'rpm', role: 'cmd' }, { text: ' -ql ', role: 'flag' }, { text: 'chrony', role: 'arg' },
      { text: '        # list every FILE the package installed', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'rpm', role: 'cmd' }, { text: ' -qf ', role: 'flag' }, { text: '/etc/chrony.conf', role: 'arg' },
      { text: ' # WHICH package owns this file?', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Question on the exam', 'rpm query'], rows: [
      ['Is package X installed?', 'rpm -q X'],
      ['What version of X is installed?', 'rpm -qi X'],
      ['What files did X install?', 'rpm -ql X'],
      ['Which package owns file F?', 'rpm -qf F'],
      ['List all installed packages', 'rpm -qa'],
    ] },
    { kind: 'callout', variant: 'tip', text: 'rpm only reads its own database — it never touches the network. dnf is built on top of rpm: dnf install downloads + resolves, rpm holds the receipt. "Verify package X is installed" tasks can be answered with rpm -q X.' },
  ],
};
const s2b: Slide = {
  title: 'Flatpak: GUI Apps, System-Wide',
  blocks: [
    { kind: 'title', text: 'flatpak remote-add + install — as root, no --user' },
    { kind: 'syntax', segments: [
      { text: 'flatpak', role: 'cmd' }, { text: ' remote-add', role: 'arg' }, { text: ' --if-not-exists', role: 'flag' },
      { text: ' flathub', role: 'arg' }, { text: ' https://flathub.org/repo/flathub.flatpakrepo', role: 'arg' },
      { text: '  # idempotent', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'flatpak', role: 'cmd' }, { text: ' install', role: 'arg' }, { text: ' flathub', role: 'arg' }, { text: ' org.mozilla.firefox', role: 'arg' },
      { text: '  # remote first, then app ID', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'flatpak', role: 'cmd' }, { text: ' list', role: 'arg' },
      { text: '            # installed apps + which remote', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'flatpak', role: 'cmd' }, { text: ' remove', role: 'arg' }, { text: ' org.mozilla.firefox', role: 'arg' },
      { text: ' # uninstall (also: uninstall)', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Check', 'Command'], rows: [
      ['remotes configured (system)', 'flatpak remotes'],
      ['app installed system-wide?', 'flatpak list'],
      ['remove an app', 'flatpak remove <app-id>'],
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: run flatpak AS ROOT and WITHOUT --user. A --user install lands in ~/.local/share/flatpak for one account and fails every grading check that inspects the system installation. EX200 wording "install system-wide for all users" means: root shell, plain `flatpak install flathub <app>`.' },
    { kind: 'callout', variant: 'persist', text: 'PERSIST: remotes (--if-not-exists makes it re-runnable) and installed apps are recorded under /var/lib/flatpak — they persist across reboots just like dnf packages.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Write a repo file, then install from it',
  steps: [
    { cmd: 'vim /etc/yum.repos.d/rhel10.repo', output: '(opened in editor — add the section below, save with :wq)', note: 'The [repo-id] header MUST be the first non-comment line or dnf ignores the file.' },
    { cmd: 'dnf repolist', output: 'repo id        repo name\nrhel10-baseos  https://content.example.com/rhel10/BaseOS\nrhel10-appst…  https://content.example.com/rhel10/AppStream', note: 'If your file is missing here, the header or path is wrong — dnf skips invalid .repo files silently.' },
    { cmd: 'dnf install rsync', output: 'Dependencies resolved.\n===============================================================================\n Package   Architecture  Version        Repository        Size\n===============================================================================\nInstalling:\n rsync     x86_64        1.21.1-1.el10  rhel10-baseos     1.2 M\n===============================================================================\nInstalling Packages:\nComplete!', note: 'Repository column proves the install came from YOUR repo — the graders read the repo id too.' },
    { cmd: 'rpm -q rsync', output: 'rsync-1.21.1-1.el10.x86_64', note: 'rpm confirms the receipt; exit code 0 = installed. This state survives reboot.' },
  ],
  configTab: {
    label: '/etc/yum.repos.d/rhel10.repo', path: '/etc/yum.repos.d/rhel10.repo',
    content: '[rhel10-baseos]\nname=RHEL 10 BaseOS\nbaseurl=https://content.example.com/rhel10/BaseOS\ngpgcheck=1\ngpgkey=https://content.example.com/RHEL10-GPG-KEY\nenabled=1\n\n[rhel10-appstream]\nname=RHEL 10 AppStream\nbaseurl=https://content.example.com/rhel10/AppStream\ngpgcheck=1\ngpgkey=https://content.example.com/RHEL10-GPG-KEY\nenabled=1\n',
  },
};
const e2: WorkedExample = {
  title: 'dnf query workflow: search, provides, list, group',
  steps: [
    { cmd: 'dnf search ftp', output: 'vsftpd : Very Secure Ftp Daemon\nsamba : Server and Client software to interoperate with Windows', note: 'search matches names AND summaries — "the FTP server package" = vsftpd.' },
    { cmd: 'dnf provides mount.nfs', output: 'nfs-utils-1.21.1-1.el10.x86_64 : NFS utilities and supporting clients and daemons', note: 'provides answers "which package gives me this file/command" — the exam phrase is "locate the package that provides X".' },
    { cmd: 'dnf install nfs-utils', output: 'Dependencies resolved.\nInstalling:\n nfs-utils  x86_64  1.21.1-1.el10  baseos  1.2 M\nInstalling Packages:\nwarning: nfs-server is not enabled — run systemctl enable --now nfs-server\nComplete!', note: 'Notice the warning: the package is in but the service is NOT enabled — persistence gap you must close if asked.' },
    { cmd: 'dnf group install System-Tools', output: 'Group installed: System-Tools', note: 'Groups are meta-packages; `dnf group install <group>` works like install for group ids.' },
  ],
};
const e3: WorkedExample = {
  title: 'rpm queries on a live system',
  steps: [
    { cmd: 'rpm -q chrony', output: 'chrony-1.21.1-1.el10.x86_64', note: 'Name-Version-Release.Arch. Exit code 0 = installed; "package chrony is not installed" = exit 1.' },
    { cmd: 'rpm -ql chrony', output: '/etc/chrony.conf\n/usr/bin/chronyc\n/usr/lib/systemd/system/chronyd.service', note: 'Every file that package owns — perfect for finding config paths a task hints at.' },
    { cmd: 'rpm -qf /etc/chrony.conf', output: 'file /etc/chrony.conf: owned by package \'setup\'', note: 'Reverse lookup: given a mystery file, find its owning package.' },
    { cmd: 'rpm -qa', output: 'kernel-3.0.2-1.el10.x86_64\nsystemd-2.4.6-1.el10.x86_64\ndnf-1.21.1-1.el10.x86_64\n... (truncated)', note: 'Full inventory — pipe into grep/wc when tasks say "how many packages" or "confirm X is present".' },
  ],
};
const e4: WorkedExample = {
  title: 'Flatpak: system-wide, root, no --user',
  steps: [
    { cmd: 'flatpak remote-add --if-not-exists flathub https://flathub.org/repo/flathub.flatpakrepo', output: '[flathub] added as system remote', note: '--if-not-exists makes the command safe to re-run; omitting it after the first run errors harmlessly, but the flag is exam-best-practice.' },
    { cmd: 'flatpak remotes', output: 'flathub    https://flathub.org/repo/ system', note: 'The `system` column proves it is a SYSTEM-WIDE remote (root, no --user).' },
    { cmd: 'flatpak install flathub org.mozilla.firefox', output: 'Installing: org.mozilla.firefox\n[######                ]  Downloading…\nInstalled: org.mozilla.firefox', note: 'remote first, application ID second. As root this is system-wide for every user.' },
    { cmd: 'flatpak list', output: 'org.mozilla.firefox    system    flathub', note: 'Verify installation — grader checks the app id is registered system-wide.' },
    { cmd: 'flatpak remove org.mozilla.firefox', output: 'Uninstalled: org.mozilla.firefox', note: 'Clean removal — same id you used to install. `flatpak uninstall` is an alias.' },
  ],
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd5l1',
  prompt: 'Create the repository file /etc/yum.repos.d/rhel10.repo that defines a repo id "rhel10-baseos" with baseurl https://servera.example.com/BaseOS, gpgcheck=1, gpgkey https://servera.example.com/GPG-KEY, and enabled=1. Verify with `dnf repolist`.',
  hint1: 'Every .repo file needs the [repo-id] section header first — dnf ignores the file without it.',
  hint2: 'Directives use the form key=value: baseurl=, gpgcheck=1, gpgkey=, enabled=1.',
  hint3: 'echo "[rhel10-baseos]" > /etc/yum.repos.d/rhel10.repo && echo "baseurl=https://servera.example.com/BaseOS" >> /etc/yum.repos.d/rhel10.repo && echo "gpgcheck=1" >> /etc/yum.repos.d/rhel10.repo && echo "gpgkey=https://servera.example.com/GPG-KEY" >> /etc/yum.repos.d/rhel10.repo && echo "enabled=1" >> /etc/yum.repos.d/rhel10.repo  (or write it in vim)',
  solution: 'printf is not available here — either chain echo > / >> lines or use vim /etc/yum.repos.d/rhel10.repo with:\n[rhel10-baseos]\nbaseurl=https://servera.example.com/BaseOS\ngpgcheck=1\ngpgkey=https://servera.example.com/GPG-KEY\nenabled=1',
  check: vm => {
    if (!getFile(vm, '/etc/yum.repos.d/rhel10.repo')) return fail(['/etc/yum.repos.d/rhel10.repo was not created.']);
    const r = parseRepoFile(vm, '/etc/yum.repos.d/rhel10.repo', 'rhel10-baseos');
    const msgs: string[] = [];
    if (!r.idOk) msgs.push('The [rhel10-baseos] section header is missing or malformed.');
    if (!r.baseurlOk) msgs.push('baseurl=https://servera.example.com/BaseOS is missing.');
    if (!r.gpgcheckOk) msgs.push('gpgcheck=1 is missing (must be exactly 1, not commented).');
    if (!r.gpgkeyOk) msgs.push('gpgkey=https://servera.example.com/GPG-KEY is missing — gpgcheck=1 fails without it.');
    if (!r.enabledOk) msgs.push('enabled=0 was found — the repo is disabled.');
    return r.idOk && r.baseurlOk && r.gpgcheckOk && r.gpgkeyOk && r.enabledOk
      ? ok(['Repo file complete and enabled.', 'Verify with: dnf repolist'])
      : { functionOk: r.idOk && r.baseurlOk, persistOk: r.idOk && r.baseurlOk && r.gpgcheckOk && r.gpgkeyOk && r.enabledOk, messages: msgs };
  },
};
const lab2: LabExercise = {
  id: 'd5l2',
  prompt: 'The repos are already configured. Install the rsync package with dnf and confirm the installed version with rpm.',
  hint1: 'One verb installs: dnf install <package>.',
  hint2: 'rpm -q rsync returns name-version-release.arch and exit code 0 when installed.',
  hint3: 'dnf install rsync && rpm -q rsync',
  solution: 'dnf install rsync && rpm -q rsync',
  setup: vm => seedRepos(vm),
  check: vm => {
    if (!pkgInstalled(vm, 'rsync')) return fail(['rsync is not installed — run: dnf install rsync']);
    return ok(['rsync installed via dnf.', 'Package installs persist across reboot — no further action needed.']);
  },
};
const lab3: LabExercise = {
  id: 'd5l3',
  prompt: 'A task says: "install the package that provides the automount daemon". Use dnf provides to find it, then install the package.',
  hint1: 'dnf provides <capability> matches against package-provided files and services.',
  hint2: 'automount is provided by autofs — the exam never names the package for you.',
  hint3: 'dnf provides automount && dnf install autofs',
  solution: 'dnf provides automount && dnf install autofs',
  setup: vm => seedRepos(vm),
  check: vm => pkgInstalled(vm, 'autofs')
    ? ok(['autofs installed — the package providing automount.'])
    : fail(['autofs is not installed. First run `dnf provides automount` to identify it, then `dnf install autofs`.']),
};

const lab4: LabExercise = {
  id: 'd5l4',
  prompt: 'Add the Flathub remote system-wide: run `flatpak remote-add --if-not-exists flathub https://flathub.org/repo/flathub.flatpakrepo` (as root, NO --user), then confirm it is a system remote with `flatpak remotes`.',
  hint1: 'You are root in this shell — do not add --user anywhere.',
  hint2: '--if-not-exists keeps the command safe when the remote already exists.',
  hint3: 'flatpak remote-add --if-not-exists flathub https://flathub.org/repo/flathub.flatpakrepo',
  solution: 'flatpak remote-add --if-not-exists flathub https://flathub.org/repo/flathub.flatpakrepo && flatpak remotes',
  check: vm => {
    if (!flatpakRemote(vm, 'flathub')) return fail(['The flathub remote is not configured — run: flatpak remote-add --if-not-exists flathub https://flathub.org/repo/flathub.flatpakrepo']);
    return ok(['flathub registered as a system-wide remote.', 'Remotes persist across reboot.']);
  },
};
const lab5: LabExercise = {
  id: 'd5l5',
  prompt: 'Install the Firefox app from Flathub SYSTEM-WIDE: `flatpak install flathub org.mozilla.firefox` — as root, without --user. Verify with `flatpak list`.',
  hint1: 'The exam trap is --user: it installs only for your account and grading fails.',
  hint2: 'Command order: flatpak install <remote> <app-id>.',
  hint3: 'flatpak install flathub org.mozilla.firefox && flatpak list',
  solution: 'flatpak install flathub org.mozilla.firefox && flatpak list',
  setup: vm => { if (!vm.flatpakRemotes.includes('flathub')) vm.flatpakRemotes.push('flathub'); },
  check: vm => {
    if (!flatpakRemote(vm, 'flathub')) return fail(['flathub remote missing — add it first (flatpak remote-add --if-not-exists …).']);
    if (!flatpakInstalled(vm, 'org.mozilla.firefox')) return fail(['org.mozilla.firefox is not installed system-wide. Run as root WITHOUT --user: flatpak install flathub org.mozilla.firefox']);
    return ok(['org.mozilla.firefox installed system-wide from flathub.']);
  },
};
const lab6: LabExercise = {
  id: 'd5l6',
  prompt: 'The previous admin left a Firefox flatpak installed. Remove it and install org.gimp.gimp from flathub instead (system-wide, as root).',
  hint1: 'flatpak remove <app-id> uninstalls; then install the new app the same way as before.',
  hint2: 'Order matters for grading: remove first, then `flatpak install flathub org.gimp.gimp`.',
  hint3: 'flatpak remove org.mozilla.firefox && flatpak install flathub org.gimp.gimp',
  solution: 'flatpak remove org.mozilla.firefox && flatpak install flathub org.gimp.gimp',
  setup: vm => {
    if (!vm.flatpakRemotes.includes('flathub')) vm.flatpakRemotes.push('flathub');
    if (!vm.flatpakInstalled.includes('org.mozilla.firefox')) vm.flatpakInstalled.push('org.mozilla.firefox');
  },
  check: vm => {
    const msgs: string[] = [];
    const firefoxGone = !flatpakInstalled(vm, 'org.mozilla.firefox');
    const gimpIn = flatpakInstalled(vm, 'org.gimp.gimp');
    if (!firefoxGone) msgs.push('org.mozilla.firefox is still installed — run: flatpak remove org.mozilla.firefox');
    if (!gimpIn) msgs.push('org.gimp.gimp was not installed system-wide: flatpak install flathub org.gimp.gimp');
    return firefoxGone && gimpIn ? ok(['Firefox removed, GIMP installed system-wide.']) : { functionOk: gimpIn, persistOk: gimpIn && firefoxGone, messages: msgs };
  },
};

// ---------------- Quiz builders (procedural) ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const repoId = `${rng.pick(['exam', 'local', 'mirror', 'rhel10'])}-${rng.pick(['baseos', 'appstream'])}`;
  const path = `/etc/yum.repos.d/${repoId}.repo`;
  const host = rng.pick(['content.example.com', 'servera.example.com', 'mirror.lab.example.com', 'packages.rhce.local']);
  const section = rng.pick(['BaseOS', 'AppStream']);
  return {
    id: 'd5q-repo',
    title: 'Create a dnf repository file',
    prompt: `Configure a new repository: create ${path} with section [${repoId}], baseurl https://${host}/${section}, gpgcheck=1, and gpgkey https://${host}/GPG-KEY. It must be enabled.`,
    points: 10, domain: 'Software management',
    hints: [
      'The file must start with the [repo-id] header or dnf ignores it.',
      'Directives: baseurl=, gpgcheck=1, gpgkey= — one per line, no spaces around =.',
      `echo "[${repoId}]" > ${path} && echo "baseurl=https://${host}/${section}" >> ${path} && echo "gpgcheck=1" >> ${path} && echo "gpgkey=https://${host}/GPG-KEY" >> ${path} && echo "enabled=1" >> ${path}`,
    ],
    solution: `echo "[${repoId}]" > ${path} && echo "baseurl=https://${host}/${section}" >> ${path} && echo "gpgcheck=1" >> ${path} && echo "gpgkey=https://${host}/GPG-KEY" >> ${path} && echo "enabled=1" >> ${path} && dnf repolist`,
    check: (pre, post) => {
      const rPre = parseRepoFile(pre, path, repoId);
      const rPost = parseRepoFile(post, path, repoId);
      const good = (r: ReturnType<typeof parseRepoFile>) => r.idOk && r.baseurlOk && r.gpgcheckOk && r.gpgkeyOk && r.enabledOk;
      if (!rPre.exists) return fail([`${path} was not created.`]);
      const msgs: string[] = [];
      if (!rPre.idOk) msgs.push(`Missing or malformed [${repoId}] header.`);
      if (!rPre.baseurlOk) msgs.push('baseurl=https://… is missing.');
      if (!rPre.gpgcheckOk) msgs.push('gpgcheck=1 is missing or commented.');
      if (!rPre.gpgkeyOk) msgs.push('gpgkey= line is missing — required with gpgcheck=1.');
      if (!rPre.enabledOk) msgs.push('enabled=0 found — the repo must be enabled.');
      if (good(rPre) && !good(rPost)) return { functionOk: true, persistOk: false, messages: ['Repo file did not survive reboot — files written outside /etc/yum.repos.d are lost.'] };
      return good(rPre) ? ok([`Repo file ${path} is complete, enabled, and persists across reboot.`])
        : { functionOk: rPre.idOk && rPre.baseurlOk, persistOk: good(rPre), messages: msgs };
    },
  };
};
const b2: TaskBuilder = (rng: RNG) => {
  const pkg = rng.pick(['httpd', 'vsftpd', 'nfs-utils', 'autofs', 'cockpit', 'mariadb-server', 'tuned', 'rsync', 'mod_ssl', 'chrony']);
  return {
    id: 'd5q-install',
    title: 'Install a package with dnf',
    prompt: `The repository files are already configured. Install the ${pkg} package.`,
    points: 10, domain: 'Software management',
    hints: ['One command installs packages from the configured repos.', `dnf install ${pkg}`],
    solution: `dnf install ${pkg}`,
    setup: vm => seedRepos(vm),
    check: (pre, post) => {
      if (!pkgInstalled(pre, pkg)) return fail([`${pkg} is not installed. Run: dnf install ${pkg}`]);
      if (!pkgInstalled(post, pkg)) return { functionOk: true, persistOk: false, messages: [`${pkg} did not survive reboot — packages installed via dnf always persist; re-install may be required.`] };
      return ok([`${pkg} installed via dnf and present after reboot.`]);
    },
  };
};
const b3: TaskBuilder = (rng: RNG) => {
  const pkg = rng.pick(['httpd', 'vsftpd', 'autofs', 'cockpit', 'mariadb-server', 'rsync']);
  return {
    id: 'd5q-remove',
    title: 'Remove an unneeded package',
    prompt: `The ${pkg} package is no longer required on this system. Remove it cleanly.`,
    points: 10, domain: 'Software management',
    hints: ['The remove verb uninstalls an installed package.', `dnf remove ${pkg}`],
    solution: `dnf remove ${pkg}`,
    setup: vm => { if (!vm.installed.includes(pkg)) vm.installed.push(pkg); },
    check: (pre, post) => {
      if (pkgInstalled(pre, pkg)) return fail([`${pkg} is still installed. Run: dnf remove ${pkg}`]);
      if (pkgInstalled(post, pkg)) return { functionOk: true, persistOk: false, messages: [`${pkg} reappeared after reboot — remove it permanently.`] };
      return ok([`${pkg} removed and still absent after reboot.`]);
    },
  };
};
const b4: TaskBuilder = (rng: RNG) => {
  const group = rng.pick(['System-Tools', 'Development-Tools']);
  return {
    id: 'd5q-group',
    title: 'Install a package group',
    prompt: `Install the package group "${group.replace('-', ' ')}" using dnf.`,
    points: 10, domain: 'Software management',
    hints: ['Groups have their own verb — install, not groupinstall.', `dnf group install ${group}`],
    solution: `dnf group install ${group}`,
    setup: vm => seedRepos(vm),
    check: (pre, post) => {
      if (!pre.installed.includes(group)) return fail([`The group was not installed. Run: dnf group install ${group}`]);
      if (!post.installed.includes(group)) return { functionOk: true, persistOk: false, messages: ['Group install did not persist — run it again as root.'] };
      return ok([`Package group ${group} installed and persistent.`]);
    },
  };
};
const b5: TaskBuilder = (rng: RNG) => {
  const remote = rng.pick(['flathub', 'flathub-beta', 'gnome-apps', 'fedora-apps']);
  const url = rng.pick(['https://flathub.org/repo/flathub.flatpakrepo', 'https://dl.flathub.org/repo/flathub.flatpakrepo', 'https://flatpak.example.com/repo/apps.flatpakrepo']);
  return {
    id: 'd5q-flatpak-remote',
    title: 'Register a flatpak remote (system-wide)',
    prompt: `As root, register the flatpak remote "${remote}" from ${url}. Make the command idempotent so it can be re-run safely. Do NOT use --user.`,
    points: 10, domain: 'Software management',
    hints: ['The idempotence flag is --if-not-exists.', 'remote-add order: flatpak remote-add --if-not-exists <name> <url>'],
    solution: `flatpak remote-add --if-not-exists ${remote} ${url}`,
    check: (pre, post) => {
      if (!flatpakRemote(pre, remote)) return fail([`Remote "${remote}" is not registered. Run: flatpak remote-add --if-not-exists ${remote} ${url}`]);
      if (!flatpakRemote(post, remote)) return { functionOk: true, persistOk: false, messages: ['The remote disappeared after reboot — it must be registered system-wide (as root, no --user).'] };
      return ok([`Remote "${remote}" registered system-wide and persists.`]);
    },
  };
};
const b6: TaskBuilder = (rng: RNG) => {
  const app = rng.pick(['org.mozilla.firefox', 'org.gimp.gimp', 'org.libreoffice.LibreOffice', 'org.videolan.VLC', 'org.kde.kdenlive', 'org.inkscape.Inkscape']);
  return {
    id: 'd5q-flatpak-install',
    title: 'Install a flatpak application system-wide',
    prompt: `The flathub remote is already registered. Install ${app} from it SYSTEM-WIDE (as root, no --user) and verify with flatpak list.`,
    points: 10, domain: 'Software management',
    hints: ['The --user flag is the classic trap: it installs for one user only.', 'flatpak install <remote> <app-id> — as root this is system-wide.'],
    solution: `flatpak install flathub ${app} && flatpak list`,
    setup: vm => { if (!vm.flatpakRemotes.includes('flathub')) vm.flatpakRemotes.push('flathub'); },
    check: (pre, post) => {
      if (!flatpakRemote(pre, 'flathub')) return fail(['The flathub remote vanished — re-add it: flatpak remote-add --if-not-exists flathub https://flathub.org/repo/flathub.flatpakrepo']);
      if (!flatpakInstalled(pre, app)) return fail([`${app} is not installed system-wide. Run: flatpak install flathub ${app}  (as root, WITHOUT --user)`]);
      if (!flatpakInstalled(post, app)) return { functionOk: true, persistOk: false, messages: [`${app} was a --user install and did not survive reboot system-wide — repeat the install as root without --user.`] };
      return ok([`${app} installed system-wide and persists across reboot.`]);
    },
  };
};
const b7: TaskBuilder = (rng: RNG) => {
  const app = rng.pick(['org.mozilla.firefox', 'org.videolan.VLC', 'org.kde.kdenlive', 'org.inkscape.Inkscape']);
  return {
    id: 'd5q-flatpak-remove',
    title: 'Remove a flatpak application',
    prompt: `${app} was installed system-wide by a previous admin. Uninstall it with flatpak while keeping the flathub remote intact.`,
    points: 10, domain: 'Software management',
    hints: ['flatpak remove <app-id> (or: flatpak uninstall <app-id>).', 'Only remove the app — the remote must stay.'],
    solution: `flatpak remove ${app}`,
    setup: vm => {
      if (!vm.flatpakRemotes.includes('flathub')) vm.flatpakRemotes.push('flathub');
      if (!vm.flatpakInstalled.includes(app)) vm.flatpakInstalled.push(app);
    },
    check: (pre, post) => {
      if (flatpakInstalled(pre, app)) return fail([`${app} is still installed. Run: flatpak remove ${app}`]);
      if (!flatpakRemote(pre, 'flathub')) return { functionOk: true, persistOk: false, messages: ['You removed the flathub remote too — only the app should be removed.'] };
      if (flatpakInstalled(post, app)) return { functionOk: true, persistOk: false, messages: [`${app} reappeared after reboot — remove it again.`] };
      return ok([`${app} removed; flathub remote preserved.`]);
    },
  };
};
const b8: TaskBuilder = (rng: RNG) => {
  const pair = rng.pick([
    ['httpd', 'mod_ssl'], ['nfs-utils', 'autofs'], ['cockpit', 'rsync'],
    ['mariadb-server', 'tuned'], ['vsftpd', 'mod_ssl'], ['rsync', 'tar'],
  ]);
  return {
    id: 'd5q-two-install',
    title: 'Install two packages in one transaction',
    prompt: `Install BOTH the ${pair[0]} and ${pair[1]} packages in a single dnf command.`,
    points: 10, domain: 'Software management',
    hints: ['dnf install accepts multiple package names separated by spaces.', `dnf install ${pair[0]} ${pair[1]}`],
    solution: `dnf install ${pair[0]} ${pair[1]}`,
    setup: vm => seedRepos(vm),
    check: (pre, post) => {
      const missing = pair.filter(p => !pkgInstalled(pre, p));
      if (missing.length) return fail([`Not installed yet: ${missing.join(', ')}. Run: dnf install ${pair[0]} ${pair[1]}`]);
      const gone = pair.filter(p => !pkgInstalled(post, p));
      if (gone.length) return { functionOk: true, persistOk: false, messages: [`${gone.join(', ')} did not survive reboot — install again as root.`] };
      return ok([`${pair[0]} and ${pair[1]} installed and persistent.`]);
    },
  };
};

const modules: Module[] = [
  { id: 'd5m1', title: 'DNF & Repo Files', slides: [s1a, s1b], examples: [e1, e2], labs: [lab1, lab2, lab3],
    warmups: [
      {
        id: 'd5m1w1', kind: 'build',
        prompt: 'Build the command that installs the rsync package from the configured repositories.',
        tiles: ['dnf', 'install', 'rsync'],
        answer: ['dnf', 'install', 'rsync'],
        distractors: ['remove', 'provides', 'repolist', 'rpm -q'],
        explain: '`dnf install` resolves dependencies from the repos in /etc/yum.repos.d/ and records the package in the rpm database — installed packages survive reboot.',
      },
      {
        id: 'd5m1w2', kind: 'chain',
        prompt: 'In ONE line: create /etc/yum.repos.d/rhel10.repo starting with the section header [rhel10-baseos], then append the line baseurl=https://servera.example.com/BaseOS without erasing the header.',
        tiles: ['echo', '"[rhel10-baseos]"', '>', '/etc/yum.repos.d/rhel10.repo', '&&', 'echo', '"baseurl=https://servera.example.com/BaseOS"', '>>', '/etc/yum.repos.d/rhel10.repo'],
        answer: ['echo', '"[rhel10-baseos]"', '>', '/etc/yum.repos.d/rhel10.repo', '&&', 'echo', '"baseurl=https://servera.example.com/BaseOS"', '>>', '/etc/yum.repos.d/rhel10.repo'],
        distractors: ['gpgcheck=1', 'dnf repolist', '<<', 'dnf install'],
        explain: 'The FIRST line of a .repo file must be the [repo-id] header — dnf silently ignores the whole file without it. `>` creates the file with the header; `>>` appends each directive without truncating.',
      },
      {
        id: 'd5m1w3', kind: 'missing',
        prompt: 'You need to know WHICH package supplies the command mount.nfs. Complete the dnf command that answers this.',
        broken: 'dnf [ ___ ] mount.nfs',
        options: ['provides', 'search', 'list', 'install', 'info'],
        explain: '`dnf provides FILE` finds the package that owns a file or capability (mount.nfs comes from nfs-utils). `search` only matches package names and summaries.',
      },
      {
        id: 'd5m1w4', kind: 'mistake',
        // answer: [] is truthy so the mistake grader's !!answer gate passes
        prompt: 'You are building /etc/yum.repos.d/rhel10.repo line by line: first the [rhel10-baseos] header, then gpgcheck=1. One line silently destroys your repo file — tap it.',
        badCmd: 'echo "[rhel10-baseos]" > /etc/yum.repos.d/rhel10.repo\necho "gpgcheck=1" > /etc/yum.repos.d/rhel10.repo\necho "gpgkey=https://servera.example.com/GPG-KEY" >> /etc/yum.repos.d/rhel10.repo',
        answerLine: 'echo "gpgcheck=1" > /etc/yum.repos.d/rhel10.repo',
        answer: [],
        explain: 'That `>` truncates the file, erasing the [rhel10-baseos] header — and a repo file without its section header is ignored by dnf entirely. Every line after the first must use `>>` to append.',
      },
    ] },
  { id: 'd5m2', title: 'RPM & Flatpak', slides: [s2a, s2b], examples: [e3, e4], labs: [lab4, lab5, lab6],
    warmups: [
      {
        id: 'd5m2w1', kind: 'build',
        prompt: 'Build the rpm command that answers: WHICH installed package owns the file /etc/chrony.conf?',
        tiles: ['rpm', '-qf', '/etc/chrony.conf'],
        answer: ['rpm', '-qf', '/etc/chrony.conf'],
        distractors: ['-ql', '-qi', '-qa', 'dnf provides'],
        explain: '`-qf FILE` does the reverse lookup file → package. `-ql` lists the files a package installed and `-qi` shows its version/vendor info — three different questions.',
      },
      {
        id: 'd5m2w2', kind: 'missing',
        prompt: 'Complete the command so it registers the flathub remote system-wide AND can be re-run safely even if the remote already exists.',
        broken: 'flatpak remote-add [ ___ ] flathub https://flathub.org/repo/flathub.flatpakrepo',
        options: ['--if-not-exists', '--user', '--app', '--from', '--assumeyes'],
        explain: '`--if-not-exists` makes remote-add idempotent — re-running it does not error. `--user` would register the remote only for your account instead of system-wide.',
      },
      {
        id: 'd5m2w3', kind: 'mistake',
        // answer: [] is truthy so the mistake grader's !!answer gate passes
        prompt: 'The task: install Firefox for ALL users on the system. One command below installs it only for your own account and fails the grading check — tap it.',
        badCmd: 'flatpak install --user flathub org.mozilla.firefox\nflatpak install flathub org.mozilla.firefox\nflatpak list',
        answerLine: 'flatpak install --user flathub org.mozilla.firefox',
        answer: [],
        explain: '`--user` installs into ~/.local/share/flatpak for one account. As root WITHOUT --user the app lands system-wide under /var/lib/flatpak, which is what EX200 graders inspect.',
      },
      {
        id: 'd5m2w4', kind: 'chain',
        prompt: 'In ONE line: ask rpm for chrony\'s detailed info (version, vendor), then list every file the package installed — the listing should run only if the package is really installed.',
        tiles: ['rpm', '-qi', 'chrony', '&&', 'rpm', '-ql', 'chrony'],
        answer: ['rpm', '-qi', 'chrony', '&&', 'rpm', '-ql', 'chrony'],
        distractors: ['-qf', '-qa', ';', 'dnf list installed'],
        explain: '`-qi` shows version/vendor/summary info; `-ql` lists every file the package owns. `&&` means the file listing only runs if the first query confirmed the package exists (exit 0).',
      },
    ] },
];

export const day05: Day = {
  day: 5,
  title: 'Software Management: RPM, DNF & Flatpak (RHEL 10)',
  domains: ['Software management', 'Manage software repositories'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6, b7, b8],
  quizCount: 8,
};
