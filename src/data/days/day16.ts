// Day 16 — Network Storage: Persistent NFS Mounts & Autofs
import type { Day, Module, Slide, WorkedExample, LabExercise, QuizTask, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  ok, fail, fileHasContent, fileMatches, fstabEntryOk, svcEnabled, svcActive, pkgInstalled,
} from '../../engine/grading';

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'NFS Mounts: Manual Mounting',
  blocks: [
    { kind: 'title', text: 'Mount a network share by hand (EX200: "mount an NFS share")' },
    { kind: 'text', text: 'NFS clients need the nfs-utils package (mount.nfs lives there). The exam server is usually given as a hostname like servera.lab.example.com with an export such as /exports/content. Mount it exactly like a local device — the source is just host:/export.' },
    { kind: 'syntax', segments: [
      { text: 'dnf', role: 'cmd' }, { text: ' install ', role: 'op' }, { text: 'nfs-utils', role: 'arg' },
      { text: '            # one-time: provides mount.nfs + NFS client tools', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'mkdir', role: 'cmd' }, { text: ' -p ', role: 'flag' }, { text: '/mnt/nfs', role: 'arg' },
      { text: '            # the mount point must exist BEFORE mounting', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'mount', role: 'cmd' }, { text: ' -t ', role: 'flag' }, { text: 'nfs', role: 'arg' },
      { text: ' servera:/exports/content', role: 'arg' }, { text: ' /mnt/nfs', role: 'arg' },
      { text: '   # host:/export — the colon is mandatory', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Check', 'Command'], rows: [
      ['is it mounted?', 'mount | grep nfs   /   findmnt /mnt/nfs'],
      ['what does the server export?', 'showmount -e servera'],
      ['unmount', 'umount /mnt/nfs'],
    ] },
    { kind: 'callout', variant: 'tip', text: 'If the mount fails with "No such file or directory" you forgot `mkdir -p`; if it fails with a network/timeout error, verify the export with `showmount -e <server>` (nfs-utils provides it).' },
  ],
};
const s1b: Slide = {
  title: 'Persistent NFS: /etc/fstab + _netdev',
  blocks: [
    { kind: 'title', text: 'A manual mount dies at reboot — fstab makes it survive' },
    { kind: 'text', text: 'Add one line to /etc/fstab with the six classic fields. For network filesystems you MUST include _netdev in the options: it tells systemd "this needs the network up first".' },
    { kind: 'code', code: 'servera:/exports/content  /mnt/nfs  nfs  defaults,_netdev  0 0' },
    { kind: 'table', headers: ['Field', 'Value', 'Why'], rows: [
      ['source', 'servera:/exports/content', 'host:/export — colon separates them'],
      ['mount point', '/mnt/nfs', 'directory must already exist'],
      ['fstype', 'nfs', '(nfs4 also accepted on real RHEL)'],
      ['options', 'defaults,_netdev', '_netdev = wait for network before mounting'],
      ['dump / pass', '0 0', 'never dump; never fsck a network fs'],
    ] },
    { kind: 'syntax', segments: [
      { text: 'mount', role: 'cmd' }, { text: ' -a', role: 'flag' },
      { text: '                    # test your fstab line WITHOUT rebooting (exam pro move)', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: an NFS fstab line WITHOUT _netdev makes systemd try to mount it before the network is up → the boot hangs (or drops to emergency). Always write defaults,_netdev, then prove it with `mount -a` before rebooting.' },
    { kind: 'callout', variant: 'persist', text: 'PERSISTENCE CHECK: a plain `mount -t nfs ...` is runtime-only — after `reboot` it is gone. Only the /etc/fstab entry comes back on boot.' },
  ],
};
const s2a: Slide = {
  title: 'autofs: Direct & Indirect Maps',
  blocks: [
    { kind: 'title', text: 'On-demand mounting: the automounter' },
    { kind: 'text', text: 'autofs mounts a share only when someone accesses the mount point, and unmounts it when idle. Config = a master map snippet in /etc/auto.master.d/*.autofs plus a map file. The snippet line is:  KEY  MAPFILE' },
    { kind: 'code', code: '# /etc/auto.master.d/direct.autofs      (DIRECT map: full paths)\n/-  /etc/auto.direct\n\n# /etc/auto.direct\n/mnt/nfs  -rw  servera:/exports/content\n\n# /etc/auto.master.d/indirect.autofs    (INDIRECT map: parent dir)\n/homes  /etc/auto.homes\n\n# /etc/auto.homes  ->  /homes/<key> mounts <map value>\n' },
    { kind: 'table', headers: ['Map type', 'Key in master snippet', 'Map file keys'], rows: [
      ['direct', '/-', 'absolute path, e.g. /mnt/nfs'],
      ['indirect', 'parent dir, e.g. /homes', 'relative key, e.g. andrew → /homes/andrew'],
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: forgetting the `/-` key for a direct map is the #1 autofs mistake — direct maps MUST use `/-` as the key in the auto.master.d snippet, otherwise the absolute path in the map file matches nothing.' },
  ],
};
const s2b: Slide = {
  title: 'autofs: Wildcard Maps & Enabling the Service',
  blocks: [
    { kind: 'title', text: 'One line automounts EVERY home directory' },
    { kind: 'text', text: 'The * wildcard with & substitution is the classic EX200 task: "all users in a file must have their home directories automounted from an NFS server". In the map file, * is the requested key and & is wherever that key appears in the export path.' },
    { kind: 'code', code: '# /etc/auto.master.d/indirect.autofs\n/homes  /etc/auto.homes\n\n# /etc/auto.homes  — wildcard: /homes/<user> → servera:/shares/<user>\n*  -rw  servera:/shares/&\n' },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' enable --now ', role: 'flag' }, { text: 'autofs', role: 'arg' },
      { text: '   # enable = survive reboot, --now = start immediately', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: autofs installed but NOT enabled (systemctl enable autofs) means nothing automounts after reboot — the exam grades persistence, so `start` alone scores zero. Use enable --now, every time.' },
    { kind: 'callout', variant: 'persist', text: 'PERSIST: after editing any autofs map, `systemctl restart autofs` (or reload) re-reads the maps. Enablement + the map files on disk are what survive a reboot.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Mount an NFS export — manually, then persistently',
  steps: [
    { cmd: 'dnf install -y nfs-utils', output: 'Complete!', note: 'Client tools first — without nfs-utils there is no mount.nfs helper.' },
    { cmd: 'showmount -e servera', output: 'Export list for servera:\n/exports/content *.example.com', note: 'Confirm the exact export path before typing the mount command.' },
    { cmd: 'mkdir -p /mnt/nfs', output: '(no output)', note: 'Mount point must exist; -p avoids errors if it already does.' },
    { cmd: 'mount -t nfs servera:/exports/content /mnt/nfs', output: '(mounted servera:/exports/content on /mnt/nfs type nfs)', note: 'Runtime-only mount — works now, gone after reboot.' },
    { cmd: 'echo "servera:/exports/content  /mnt/nfs  nfs  defaults,_netdev  0 0" >> /etc/fstab', output: '(no output)', note: 'The persistent line. _netdev is the field that prevents the boot-hang trap.' },
    { cmd: 'mount -a && findmnt /mnt/nfs', output: 'TARGET   SOURCE                        FSTYPE OPTIONS\n/mnt/nfs servera:/exports/content      nfs    rw,relatime,...', note: 'mount -a validates fstab WITHOUT a reboot — if it mounts cleanly, the boot will too.' },
  ],
  configTab: {
    label: '/etc/fstab',
    path: '/etc/fstab',
    content: '# /etc/fstab\n# Created by RHCSA Forge\n\nservera:/exports/content  /mnt/nfs  nfs  defaults,_netdev  0 0\n',
  },
};
const e2: WorkedExample = {
  title: 'autofs: indirect wildcard map for home directories + enable',
  steps: [
    { cmd: 'dnf install -y autofs', output: 'Complete!', note: 'Installs the automounter and its autofs.service unit.' },
    { cmd: 'echo "/homes  /etc/auto.homes" > /etc/auto.master.d/indirect.autofs', output: '(no output)', note: 'Master snippet: key /homes (parent dir) points to the map file. Files ending in .autofs here are read via the +dir:/etc/auto.master.d line in auto.master.' },
    { cmd: 'echo "*  -rw  servera:/shares/&" > /etc/auto.homes', output: '(no output)', note: 'Wildcard map: accessing /homes/andrew mounts servera:/shares/andrew with -rw.' },
    { cmd: 'systemctl enable --now autofs', output: '(simulated) autofs enabled and started', note: 'enable = persistence across reboot; --now = active immediately. Without enable, nothing automounts after reboot.' },
    { cmd: 'ls /homes/andrew', output: '(triggers automount on access; directory appears)', note: 'autofs mounts on ACCESS, not at boot — /homes looks empty until a key is touched.' },
  ],
  configTab: {
    label: '/etc/auto.homes',
    path: '/etc/auto.homes',
    content: '*  -rw  servera:/shares/&\n',
  },
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd16l1',
  prompt: 'Install the NFS client tools and manually mount the export servera:/exports/tools on /mnt/nfs (create the mount point). This mount only needs to work right now.',
  hint1: 'Two commands: install the package, then mount with -t nfs.',
  hint2: 'mkdir -p /mnt/nfs first — the mount point must exist.',
  hint3: 'dnf install -y nfs-utils && mkdir -p /mnt/nfs && mount -t nfs servera:/exports/tools /mnt/nfs',
  solution: 'dnf install -y nfs-utils && mkdir -p /mnt/nfs && mount -t nfs servera:/exports/tools /mnt/nfs',
  check: vm => {
    const msgs: string[] = [];
    const pkg = pkgInstalled(vm, 'nfs-utils');
    if (!pkg) msgs.push('nfs-utils is not installed (dnf install nfs-utils).');
    const mnt = vm.activeMounts['/mnt/nfs'];
    if (!mnt || mnt.fstype !== 'nfs') msgs.push('/mnt/nfs is not an active nfs mount (mount -t nfs servera:/exports/tools /mnt/nfs).');
    return pkg && mnt && mnt.fstype === 'nfs' ? ok(['nfs-utils installed and share mounted manually.']) : { functionOk: pkg, persistOk: false, messages: msgs };
  },
};
const lab2: LabExercise = {
  id: 'd16l2',
  prompt: 'Make the NFS share servera:/exports/content mount PERSISTENTLY on /mnt/nfs: add the /etc/fstab entry so it survives reboot (hint: the boot must not hang waiting for the network).',
  hint1: 'Append one line to /etc/fstab with six fields.',
  hint2: 'The options field must contain _netdev — defaults,_netdev.',
  hint3: 'echo "servera:/exports/content  /mnt/nfs  nfs  defaults,_netdev  0 0" >> /etc/fstab',
  solution: 'echo "servera:/exports/content  /mnt/nfs  nfs  defaults,_netdev  0 0" >> /etc/fstab',
  setup: vm => { vm.files['/mnt'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 }; vm.files['/mnt/nfs'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 }; },
  check: vm => fstabEntryOk(vm, '/mnt/nfs', { fstype: 'nfs', srcRe: /^servera:\/exports\/content$/, needsOpts: ['_netdev'] })
    ? ok(['fstab entry correct: nfs, with _netdev — safe across reboots.'])
    : fail(['Missing or wrong fstab line. Expected: servera:/exports/content /mnt/nfs nfs defaults,_netdev 0 0']),
};
const lab3: LabExercise = {
  id: 'd16l3',
  prompt: 'A previous admin mounted /mnt/shared and added an fstab entry — but WITHOUT the option that keeps the boot from hanging on the network. Fix the /etc/fstab entry so /mnt/shared is a safe, persistent NFS mount.',
  hint1: 'cat /etc/fstab and find the nfs line — compare its options to defaults,_netdev.',
  hint2: 'Use the editor (vim /etc/fstab) to change the options field, then mount -a to verify.',
  hint3: 'vim /etc/fstab → make the line read: serverb:/exports/shared  /mnt/shared  nfs  defaults,_netdev  0 0',
  solution: 'vim /etc/fstab   # add _netdev to the nfs line, save, then: mount -a',
  setup: vm => {
    vm.files['/mnt/shared'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
    const f = vm.files['/etc/fstab'];
    f.content = (f.content ?? '') + 'serverb:/exports/shared  /mnt/shared  nfs  defaults  0 0\n';
    vm.activeMounts['/mnt/shared'] = { source: 'serverb:/exports/shared', fstype: 'nfs', opts: 'defaults' };
  },
  configFiles: [{ path: '/etc/fstab', content: '# /etc/fstab\n# Created by RHCSA Forge\nserverb:/exports/shared  /mnt/shared  nfs  defaults  0 0\n' }],
  check: vm => {
    const good = fstabEntryOk(vm, '/mnt/shared', { fstype: 'nfs', needsOpts: ['_netdev'] });
    if (good) return ok(['_netdev added — the boot will no longer wait on the network.']);
    if (fileHasContent(vm, '/etc/fstab', '/mnt/shared')) return fail(['Entry exists but _netdev is still missing from the options.']);
    return fail(['The /etc/fstab entry for /mnt/shared is gone — restore it WITH _netdev.']);
  },
};
const lab4: LabExercise = {
  id: 'd16l4',
  prompt: 'Configure a DIRECT autofs map: accessing /mnt/autonfs must automount servera:/exports/data. Install autofs, create the master snippet and map file, then enable and start the service.',
  hint1: 'Direct maps use the special key /- in the /etc/auto.master.d snippet.',
  hint2: 'Map file line format: <absolute path>  <options>  <location> — e.g. /mnt/autonfs -rw servera:/exports/data.',
  hint3: 'echo "/-  /etc/auto.direct" > /etc/auto.master.d/direct.autofs && echo "/mnt/autonfs  -rw  servera:/exports/data" > /etc/auto.direct && systemctl enable --now autofs',
  solution: 'dnf install -y autofs\necho "/-  /etc/auto.direct" > /etc/auto.master.d/direct.autofs\necho "/mnt/autonfs  -rw  servera:/exports/data" > /etc/auto.direct\nsystemctl enable --now autofs',
  check: vm => {
    const msgs: string[] = [];
    const master = fileHasContent(vm, '/etc/auto.master.d/direct.autofs', '/-') && fileHasContent(vm, '/etc/auto.master.d/direct.autofs', '/etc/auto.direct');
    const map = fileHasContent(vm, '/etc/auto.direct', '/mnt/autonfs') && fileHasContent(vm, '/etc/auto.direct', 'servera:/exports/data');
    const svc = svcEnabled(vm, 'autofs') && svcActive(vm, 'autofs');
    if (!master) msgs.push('/etc/auto.master.d/direct.autofs must point the /- key at /etc/auto.direct.');
    if (!map) msgs.push('/etc/auto.direct must map /mnt/autonfs to servera:/exports/data.');
    if (!svc) msgs.push('autofs must be enabled AND started (systemctl enable --now autofs).');
    return master && map && svc ? ok(['Direct map configured and autofs enabled.']) : { functionOk: master && map, persistOk: svc, messages: msgs };
  },
};
const lab5: LabExercise = {
  id: 'd16l5',
  prompt: 'Configure an INDIRECT wildcard autofs map so that EVERY user\'s home at /rhome/<user> is automounted from servera:/rhome/<user> (read-write). Then make sure it comes back after reboot.',
  hint1: 'Indirect map: the master snippet key is the PARENT directory /rhome.',
  hint2: 'In the map file use the * wildcard with & substitution: * -rw servera:/rhome/&.',
  hint3: 'echo "/rhome  /etc/auto.rhome" > /etc/auto.master.d/indirect.autofs && echo "*  -rw  servera:/rhome/&" > /etc/auto.rhome && systemctl enable --now autofs',
  solution: 'echo "/rhome  /etc/auto.rhome" > /etc/auto.master.d/indirect.autofs\necho "*  -rw  servera:/rhome/&" > /etc/auto.rhome\nsystemctl enable --now autofs',
  check: vm => {
    const msgs: string[] = [];
    const master = fileHasContent(vm, '/etc/auto.master.d/indirect.autofs', '/rhome');
    const map = fileMatches(vm, '/etc/auto.rhome', /^\s*\*\s+-rw\s+servera:\/rhome\/&\s*$/m);
    const svc = svcEnabled(vm, 'autofs');
    if (!master) msgs.push('Master snippet must associate /rhome with a map file in /etc/auto.master.d/indirect.autofs.');
    if (!map) msgs.push('/etc/auto.rhome must contain the wildcard line: * -rw servera:/rhome/&');
    if (!svc) msgs.push('autofs is not enabled — it will not automount after reboot (systemctl enable autofs).');
    return master && map && svc ? ok(['Wildcard indirect map in place and autofs enabled.']) : { functionOk: master && map, persistOk: svc, messages: msgs };
  },
};
const lab6: LabExercise = {
  id: 'd16l6',
  prompt: 'The autofs maps below already exist on this system, but the previous admin only ever STARTED the service — reboot killed it. Fix the persistence problem.',
  hint1: 'systemctl start alone does not survive reboot — which subcommand does?',
  hint2: 'systemctl enable autofs (you can combine with --now).',
  hint3: 'systemctl enable --now autofs',
  solution: 'systemctl enable --now autofs',
  setup: vm => {
    vm.files['/etc/auto.master.d/direct.autofs'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '/-  /etc/auto.direct\n' };
    vm.files['/etc/auto.direct'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '/mnt/autonfs  -rw  servera:/exports/data\n' };
    vm.services['autofs'] = { enabled: false, active: true, masked: false };
  },
  check: vm => (svcEnabled(vm, 'autofs') && svcActive(vm, 'autofs'))
    ? ok(['autofs enabled — it will automount after every reboot.'])
    : fail(['autofs must be both enabled and running: systemctl enable --now autofs']),
};

// ---------------- Quiz builders ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const target = rng.mountPath();
  const host = rng.pick(['servera', 'serverb', 'serverc']) + rng.pick(['.lab.example.com', '.example.com', '']);
  const exportPath = `/exports/${rng.pick(['content', 'tools', 'data', 'common'])}`;
  return {
    id: 'd16q-nfs-fstab',
    title: 'Persistent NFS mount via /etc/fstab',
    prompt: `Configure ${host}:${exportPath} to mount PERSISTENTLY on ${target}. The mount must survive a reboot without delaying boot while the network comes up.`,
    points: 10, domain: 'Storage',
    hints: ['Create the mount point, then append one fstab line.', 'The options field needs defaults,_netdev for network filesystems.'],
    solution: `mkdir -p ${target} && echo "${host}:${exportPath}  ${target}  nfs  defaults,_netdev  0 0" >> /etc/fstab && mount -a`,
    check: (pre, post) => {
      const now = fstabEntryOk(pre, target, { fstype: 'nfs', srcRe: new RegExp('^' + host + ':' + exportPath + '$'), needsOpts: ['_netdev'] });
      const after = fstabEntryOk(post, target, { fstype: 'nfs', srcRe: new RegExp('^' + host + ':' + exportPath + '$'), needsOpts: ['_netdev'] });
      if (after && now) return ok([`fstab entry correct and reboot-safe (mounted again after reboot).`]);
      if (now && !after) return fail(['Entry worked but did not survive reboot — check fstype nfs and _netdev.']);
      return fail([`Missing/wrong fstab line for ${target}: expected ${host}:${exportPath} ${target} nfs defaults,_netdev 0 0`]);
    },
  };
};
const b2: TaskBuilder = (rng: RNG) => {
  const target = `/mnt/${rng.pick(['nfsshare', 'share', 'remote'])}${rng.int(1, 9)}`;
  const host = rng.pick(['servera', 'serverb']);
  return {
    id: 'd16q-nfs-manual',
    title: 'Manual NFS mount (runtime)',
    prompt: `Install the NFS client tools and mount ${host}:/exports/docs on ${target} right now (runtime mount is enough for this task).`,
    points: 10, domain: 'Storage',
    hints: ['Package first: nfs-utils.', 'mkdir -p the target, then mount -t nfs host:/export target.'],
    solution: `dnf install -y nfs-utils && mkdir -p ${target} && mount -t nfs ${host}:/exports/docs ${target}`,
    check: vm => {
      const pkg = pkgInstalled(vm, 'nfs-utils');
      const m = vm.activeMounts[target];
      if (pkg && m && m.fstype === 'nfs' && m.source.startsWith(host + ':/exports/docs')) return ok([`Share mounted on ${target}.`]);
      if (!pkg) return fail(['nfs-utils is not installed.']);
      return fail([`${target} is not mounted as nfs from ${host}:/exports/docs.`]);
    },
  };
};
const b3: TaskBuilder = (rng: RNG) => {
  const dir = `/mnt/auto${rng.int(1, 9)}`;
  const host = rng.pick(['servera', 'serverb', 'serverc']);
  const exp = `/exports/${rng.pick(['apps', 'data', 'media'])}`;
  return {
    id: 'd16q-autofs-direct',
    title: 'Direct autofs map',
    prompt: `Set up a DIRECT autofs map so ${dir} is automounted from ${host}:${exp}. Install autofs, write both the master snippet and the map file, enable and start the service.`,
    points: 10, domain: 'Storage',
    hints: ['Direct maps use the /- key in /etc/auto.master.d/<name>.autofs.', 'Map line: <path> <options> <host:/export>.'],
    solution: `dnf install -y autofs\necho "/-  /etc/auto.direct" > /etc/auto.master.d/direct.autofs\necho "${dir}  -rw  ${host}:${exp}" > /etc/auto.direct\nsystemctl enable --now autofs`,
    check: (pre, post) => {
      const master = fileHasContent(post, '/etc/auto.master.d/direct.autofs', '/-');
      const map = fileHasContent(post, '/etc/auto.direct', dir) && fileHasContent(post, '/etc/auto.direct', `${host}:${exp}`);
      const svc = svcEnabled(post, 'autofs');
      if (master && map && svc) return ok(['Direct map files present and autofs enabled — mounts on demand after reboot.']);
      if (master && map && !svc) return fail(['Maps are correct but autofs is not ENABLED — nothing automounts after reboot.']);
      return fail(['Expected /etc/auto.master.d/direct.autofs ("/- /etc/auto.direct") and /etc/auto.direct with the mapping.']);
    },
  };
};
const b4: TaskBuilder = (rng: RNG) => {
  const key = rng.pick(['homes', 'rhome', 'people']) ;
  const parent = `/${key}`;
  const mapFile = `/etc/auto.${key}.map`;
  const host = rng.pick(['servera', 'serverb']);
  return {
    id: 'd16q-autofs-indirect',
    title: 'Indirect autofs map with wildcard',
    prompt: `Configure autofs so that ${parent}/<username> automounts ${host}:/shares/<username> (read-write) for ANY user, using a wildcard indirect map. Enable the service for persistence.`,
    points: 10, domain: 'Storage',
    hints: ['Master snippet: parent dir as key, map file as value.', 'Wildcard line: * -rw host:/shares/&'],
    solution: `echo "${parent}  ${mapFile}" > /etc/auto.master.d/indirect.autofs\necho "*  -rw  ${host}:/shares/&" > ${mapFile}\nsystemctl enable --now autofs`,
    check: (pre, post) => {
      const master = fileHasContent(post, '/etc/auto.master.d/indirect.autofs', parent);
      const map = fileMatches(post, mapFile, /^\s*\*\s+-rw\s+/m) && fileMatches(post, mapFile, new RegExp(host.replace(/\./g, '\\.') + ':/shares/&'));
      const svc = svcEnabled(post, 'autofs');
      if (master && map && svc) return ok(['Wildcard indirect map configured; autofs enabled.']);
      if (master && map) return fail(['Map files OK but autofs not enabled — persistence failed.']);
      return fail([`Expected ${parent} in /etc/auto.master.d/indirect.autofs and "* -rw ${host}:/shares/&" in ${mapFile}.`]);
    },
  };
};
const b5: TaskBuilder = (rng: RNG) => {
  const host = rng.pick(['servera', 'serverb']);
  return {
    id: 'd16q-autofs-enable',
    title: 'Enable autofs (persistence)',
    prompt: `The autofs master snippet /etc/auto.master.d/indirect.autofs and its map file already exist. The service is running but will NOT come back after reboot. Fix the persistence.`,
    points: 10, domain: 'Storage',
    hints: ['systemctl start is runtime-only.', 'systemctl enable autofs makes it boot-persistent.'],
    solution: 'systemctl enable --now autofs',
    setup: vm => {
      vm.files['/etc/auto.master.d/indirect.autofs'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '/homes  /etc/auto.homes\n' };
      vm.files['/etc/auto.homes'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '*  -rw  servera:/shares/&\n' };
      vm.services['autofs'] = { enabled: false, active: true, masked: false };
    },
    check: (pre, post) => svcEnabled(post, 'autofs') && svcActive(post, 'autofs')
      ? ok(['autofs enabled — automounting survives reboot.'])
      : fail(['autofs must be enabled AND running: systemctl enable --now autofs']),
  };
};
const b6: TaskBuilder = (rng: RNG) => {
  const target = rng.mountPath();
  const host = rng.pick(['servera', 'serverb', 'serverc']) + '.lab.example.com';
  const exp = `/common/${rng.pick(['files', 'docs'])}`;
  return {
    id: 'd16q-nfs-both',
    title: 'Mount NFS now AND persistently',
    prompt: `Mount ${host}:${exp} on ${target} immediately AND make sure it mounts automatically on every boot (without hanging the boot on the network).`,
    points: 10, domain: 'Storage',
    hints: ['Do the runtime mount, then add the fstab line.', 'defaults,_netdev in the options; verify with mount -a.'],
    solution: `dnf install -y nfs-utils && mkdir -p ${target} && mount -t nfs ${host}:${exp} ${target} && echo "${host}:${exp}  ${target}  nfs  defaults,_netdev  0 0" >> /etc/fstab`,
    check: (pre, post) => {
      const live = pre.activeMounts[target] && pre.activeMounts[target].fstype === 'nfs';
      const persist = fstabEntryOk(post, target, { fstype: 'nfs', srcRe: new RegExp('^' + host.replace(/\./g, '\\.') + ':' + exp + '$'), needsOpts: ['_netdev'] });
      if (live && persist) return ok([`Mounted now and re-mounted automatically after reboot.`]);
      if (!live) return fail([`${target} is not mounted right now (mount -t nfs ${host}:${exp} ${target}).`]);
      return fail(['fstab entry missing or missing _netdev — boot-persistence not satisfied.']);
    },
  };
};
const b7: TaskBuilder = (rng: RNG) => {
  const dir = `/mnt/team${rng.int(2, 20)}`;
  const host = rng.pick(['servera', 'serverb']);
  return {
    id: 'd16q-autofs-master-key',
    title: 'autofs master snippet key',
    prompt: `You are told to automount ${host}:/exports/collab at the absolute path ${dir} using autofs. Write the /etc/auto.master.d snippet AND map file with the correct KEY for an absolute path, and enable autofs.`,
    points: 10, domain: 'Storage',
    hints: ['Absolute paths in a map file require a special key in the master snippet — not a directory name.', 'The key is /-.'],
    solution: `echo "/-  /etc/auto.direct" > /etc/auto.master.d/direct.autofs\necho "${dir}  -rw  ${host}:/exports/collab" > /etc/auto.direct\nsystemctl enable --now autofs`,
    check: (pre, post) => {
      const master = fileHasContent(post, '/etc/auto.master.d/direct.autofs', '/-');
      const map = fileHasContent(post, '/etc/auto.direct', dir) && fileHasContent(post, '/etc/auto.direct', `${host}:/exports/collab`);
      const svc = svcEnabled(post, 'autofs');
      return master && map && svc
        ? ok(['Correct /- key used; direct map complete and enabled.'])
        : fail(['Direct maps need "/- <mapfile>" in /etc/auto.master.d/*.autofs and <path> <opts> <host:/export> in the map file, plus systemctl enable autofs.']);
    },
  };
};

const modules: Module[] = [
  { id: 'd16m1', title: 'NFS mounts', slides: [s1a, s1b], examples: [e1], labs: [lab1, lab2, lab3],
    warmups: [
      {
        id: 'd16m1w1', kind: 'build',
        prompt: 'Build the command that mounts the NFS export `serverb:/exports/tools` on `/mnt/tools` right now (runtime only).',
        tiles: ['mount', '-t', 'nfs', 'serverb:/exports/tools', '/mnt/tools'],
        answer: ['mount', '-t', 'nfs', 'serverb:/exports/tools', '/mnt/tools'],
        distractors: ['-a', 'fstab', 'serverb /exports/tools', 'umount'],
        explain: '`mount -t nfs host:/export /mountpoint` attaches the remote share at runtime. The colon between host and export is mandatory — it is what distinguishes an NFS source from a local device, and `mount -a` would only act on /etc/fstab entries.',
      },
      {
        id: 'd16m1w2', kind: 'missing',
        prompt: 'An /etc/fstab line for an NFS share is missing the option that stops the boot from stalling while the network comes up. Complete the options field.',
        broken: 'servera:/exports/content  /mnt/nfs  nfs  defaults, [ ___ ]  0 0',
        options: ['_netdev', 'noauto', 'ro', 'user', 'nofail'],
        explain: '`_netdev` marks the entry as a network filesystem, so systemd waits for the network before mounting it. Without it the boot hangs at the fstab step (or drops to emergency mode) because the share is not reachable yet.',
      },
      {
        id: 'd16m1w3', kind: 'mistake',
        prompt: 'The task: make `servera:/exports/content` a persistent NFS mount on `/mnt/nfs`. One of these two commands is broken — tap it.',
        badCmd: 'echo "servera:/exports/content  /mnt/nfs  nfs  defaults  0 0" >> /etc/fstab\nmount -a',
        answerLine: 'echo "servera:/exports/content  /mnt/nfs  nfs  defaults  0 0" >> /etc/fstab',
        explain: 'The options field `defaults` alone omits `_netdev`, so systemd tries to mount the share before networking is up and the boot stalls. Network filesystems must read `defaults,_netdev`; `mount -a` afterwards is correct for testing the line.',
      },
      {
        id: 'd16m1w4', kind: 'chain',
        prompt: 'In ONE line: create the mount point `/mnt/nfs` (parents allowed), then mount `servera:/exports/content` there as an NFS filesystem — but only if the directory was created.',
        tiles: ['mkdir', '-p', '/mnt/nfs', '&&', 'mount', '-t', 'nfs', 'servera:/exports/content', '/mnt/nfs'],
        answer: ['mkdir', '-p', '/mnt/nfs', '&&', 'mount', '-t', 'nfs', 'servera:/exports/content', '/mnt/nfs'],
        distractors: ['||', ';', 'nfs4', '-a'],
        explain: 'The mount point must exist BEFORE mounting, so `mkdir -p` runs first and `&&` only attempts the mount if it succeeded. `mount -t nfs host:/export /mnt/nfs` is the runtime form — for persistence you would also append a `defaults,_netdev` line to /etc/fstab.',
      },
    ] },
  { id: 'd16m2', title: 'autofs', slides: [s2a, s2b], examples: [e2], labs: [lab4, lab5, lab6],
    warmups: [
      {
        id: 'd16m2w1', kind: 'build',
        prompt: 'Build the ONE line that installs the automounter and then makes it active immediately AND on every future boot.',
        tiles: ['dnf', 'install', '-y', 'autofs', '&&', 'systemctl', 'enable', '--now', 'autofs'],
        answer: ['dnf', 'install', '-y', 'autofs', '&&', 'systemctl', 'enable', '--now', 'autofs'],
        distractors: ['start', 'nfs-utils', 'restart', 'is-active'],
        explain: '`dnf install -y autofs` provides autofs.service; `enable --now` creates the boot symlink and starts it in one shot. Plain `start` alone dies at the next reboot — and the exam grades persistence, so `enable` is mandatory.',
      },
      {
        id: 'd16m2w2', kind: 'missing',
        prompt: 'You are writing the master-map snippet for a DIRECT autofs map (the map file /etc/auto.direct holds absolute paths). Complete the line.',
        broken: 'echo "[ ___ ]  /etc/auto.direct" > /etc/auto.master.d/direct.autofs',
        options: ['/-', '/mnt', '*', '/etc/auto.master.d', '-direct'],
        explain: 'Direct maps MUST use the literal key `/-` in the /etc/auto.master.d snippet — that is the special marker meaning "keys are absolute paths in the map file". Any other key makes the absolute entries in /etc/auto.direct match nothing.',
      },
      {
        id: 'd16m2w3', kind: 'mistake',
        prompt: 'Goal: an INDIRECT wildcard map so `/rhome/<user>` automounts `servera:/rhome/<user>` read-write. One of these two commands is broken — tap it.',
        badCmd: 'echo "/rhome  /etc/auto.rhome" > /etc/auto.master.d/indirect.autofs\necho "/rhome/*  -rw  servera:/rhome/&" > /etc/auto.rhome',
        answerLine: 'echo "/rhome/*  -rw  servera:/rhome/&" > /etc/auto.rhome',
        explain: 'In an INDIRECT map the key column holds the RELATIVE key — `*` for the wildcard — because autofs already knows the parent `/rhome` from the master snippet. The key `/rhome/*` is never requested, so nothing automounts; the line must read `*  -rw  servera:/rhome/&`.',
      },
      {
        id: 'd16m2w4', kind: 'chain',
        prompt: 'In ONE line: write the master snippet tying the parent directory `/rhome` to the map file `/etc/auto.rhome`, then write the wildcard map line that mounts `servera:/rhome/&` read-write.',
        tiles: ['echo', '"/rhome  /etc/auto.rhome"', '>', '/etc/auto.master.d/indirect.autofs', '&&', 'echo', '"*  -rw  servera:/rhome/&"', '>', '/etc/auto.rhome'],
        answer: ['echo', '"/rhome  /etc/auto.rhome"', '>', '/etc/auto.master.d/indirect.autofs', '&&', 'echo', '"*  -rw  servera:/rhome/&"', '>', '/etc/auto.rhome'],
        distractors: ['/-', '>>', 'restart', 'cat'],
        explain: 'The master line maps parent directory → map file; the map line `*  -rw  servera:/rhome/&` substitutes the requested key for `&`. `>` overwrites (safe for fresh files) and `&&` chains the second write. Afterwards `systemctl enable --now autofs` is what makes it survive reboot.',
      },
    ] },
];

export const day16: Day = {
  day: 16,
  title: 'Network Storage: Persistent NFS Mounts & Autofs',
  domains: ['Storage', 'Network services'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6, b7],
  quizCount: 8,
};
