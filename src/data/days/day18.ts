// Day 18 — SELinux II: Port Labels, Booleans & End-to-End httpd Troubleshooting
import type { Day, Module, Slide, WorkedExample, LabExercise, QuizTask, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  ok, fail, fileHasContent, fileCtxIs, seFcontextHas, sePortHas, seBoolPermanentOn,
  svcEnabled, svcActive, pkgInstalled, fwPermanent, fwRuntime,
} from '../../engine/grading';

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'SELinux Port Labels',
  blocks: [
    { kind: 'title', text: 'Services may only bind to labeled ports' },
    { kind: 'text', text: 'SELinux policy labels well-known ports (http_port_t covers 80, 81, 443, 488, 8008, 8009, 8443, 9000). If httpd tries to bind an unlabeled port it gets "Permission denied" — even with the firewall open and Listen set correctly.' },
    { kind: 'syntax', segments: [
      { text: 'semanage', role: 'cmd' }, { text: ' port ', role: 'arg' }, { text: ' -l', role: 'flag' },
      { text: '                # list every port label', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'semanage', role: 'cmd' }, { text: ' port ', role: 'arg' }, { text: ' -a ', role: 'flag' },
      { text: ' -t ', role: 'flag' }, { text: 'http_port_t', role: 'arg' }, { text: ' -p ', role: 'flag' },
      { text: 'tcp', role: 'arg' }, { text: ' 8080', role: 'arg' },
      { text: '   # label a NEW port for httpd', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Task wording', 'Command'], rows: [
      ['"httpd must listen on port 8080"', 'semanage port -a -t http_port_t -p tcp 8080'],
      ['"check which ports ssh may use"', 'semanage port -l | grep ssh'],
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: semanage port -a FAILS with "already defined" if the port is already labeled (e.g. 8443 is already http_port_t). Reading the AVC denial in /var/log/audit/audit.log tells you the port and the type you need.' },
    { kind: 'callout', variant: 'persist', text: 'PERSIST: semanage port changes are written into SELinux policy — they survive reboot automatically. No extra flag needed.' },
  ],
};
const s1b: Slide = {
  title: 'SELinux Booleans',
  blocks: [
    { kind: 'title', text: 'Toggles that bend policy without rewriting it' },
    { kind: 'text', text: 'Booleans are on/off switches inside the policy — e.g. letting httpd make outbound network connections, or serve user home directories. List them, flip them.' },
    { kind: 'syntax', segments: [
      { text: 'getsebool', role: 'cmd' }, { text: ' -a', role: 'flag' },
      { text: '              # list ALL booleans and their current values', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'setsebool', role: 'cmd' }, { text: ' -P ', role: 'flag' }, { text: 'httpd_can_network_connect', role: 'arg' },
      { text: ' on', role: 'arg' },
      { text: '  # -P = persistent', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Boolean', 'What it unlocks'], rows: [
      ['httpd_can_network_connect', 'httpd makes outbound network connections (proxies, APIs)'],
      ['httpd_enable_homedirs', 'httpd serves content from /home'],
      ['ftpd_full_access', 'vsftpd full read/write access'],
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: `setsebool httpd_can_network_connect on` without -P changes the RUNTIME only — it reverts on reboot. The EX200 task "…and it must persist" requires the -P flag.' },
  ],
};
const s2a: Slide = {
  title: 'End-to-End: Custom DocumentRoot',
  blocks: [
    { kind: 'title', text: 'Serve web content from a non-default directory' },
    { kind: 'text', text: 'Default /var/www is already labeled httpd_sys_content_t. A custom docroot like /webdata is NOT — httpd (httpd_t) is denied. The full recipe: install → edit DocumentRoot → semanage fcontext → restorecon → port label if non-standard → firewall → enable service.' },
    { kind: 'code', code: 'dnf install -y httpd\nmkdir -p /webdata && echo "it works" > /webdata/index.html\nvim /etc/httpd/conf/httpd.conf     # DocumentRoot "/webdata"\nsemanage fcontext -a -t httpd_sys_content_t "/webdata(/.*)?"\nrestorecon -Rv /webdata\n' },
    { kind: 'callout', variant: 'trap', text: 'TRAP: editing DocumentRoot alone leaves the files mislabeled → httpd logs "Permission denied" and serves 403. BOTH semanage fcontext AND restorecon -Rv are required — the rule labels nothing until restorecon runs.' },
    { kind: 'callout', variant: 'persist', text: 'PERSIST: the fcontext rule is policy — it survives reboot and relabels, so /webdata stays servable after every boot.' },
  ],
};
const s2b: Slide = {
  title: 'End-to-End: Non-Standard Port + Firewall + Service',
  blocks: [
    { kind: 'title', text: '"httpd must serve on port 8080" — four layers, all graded' },
    { kind: 'code', code: 'vim /etc/httpd/conf/httpd.conf     # Listen 8080 (plus DocumentRoot if asked)\nsemanage port -a -t http_port_t -p tcp 8080    # SELinux layer\nfirewall-cmd --permanent --add-port=8080/tcp   # firewall layer\nfirewall-cmd --reload\nsystemctl enable --now httpd                   # service layer\n' },
    { kind: 'table', headers: ['Layer', 'Persistent command'], rows: [
      ['SELinux port', 'semanage port -a -t http_port_t -p tcp <port>'],
      ['firewalld', 'firewall-cmd --permanent --add-port=<port>/tcp  (+ --reload)'],
      ['service', 'systemctl enable --now httpd'],
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: --permanent alone does NOT open the port in the running firewall — add --reload (or add a runtime rule too). And `systemctl start httpd` without enable loses the task on the reboot check.' },
    { kind: 'callout', variant: 'persist', text: 'PERSIST checklist before you move on: semanage (policy, auto-persistent), firewall-cmd --permanent + --reload, systemctl enable. Verify the trio with sestatus / firewall-cmd --list-ports --permanent / systemctl is-enabled httpd.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Label a port + flip a boolean, permanently',
  steps: [
    { cmd: 'semanage port -l | grep http_port_t', output: 'http_port_t  tcp  80, 81, 443, 488, 8008, 8009, 8443, 9000', note: '8080 is NOT in the list — httpd binding 8080 would be denied.' },
    { cmd: 'semanage port -a -t http_port_t -p tcp 8080', output: '(port 8080/tcp labelled http_port_t)', note: '-a add, -t type, -p protocol. Written to policy → survives reboot.' },
    { cmd: 'getsebool httpd_can_network_connect', output: 'httpd_can_network_connect --> off', note: 'httpd cannot make outbound connections by default.' },
    { cmd: 'setsebool -P httpd_can_network_connect on', output: '(no output)', note: '-P writes the value to policy as well as runtime.' },
    { cmd: 'getsebool httpd_can_network_connect', output: 'httpd_can_network_connect --> on', note: 'On now AND after reboot — without -P only the "on now" half is true.' },
  ],
};
const e2: WorkedExample = {
  title: 'Full httpd troubleshooting run (custom docroot + port 8080)',
  steps: [
    { cmd: 'dnf install -y httpd', output: 'Complete!', note: 'Also creates /etc/httpd with its config tree.' },
    { cmd: 'vim /etc/httpd/conf/httpd.conf', output: '(editor — set: DocumentRoot "/webdata" and Listen 8080)', note: 'Two edits: where content lives, and which port to listen on.' },
    { cmd: 'semanage fcontext -a -t httpd_sys_content_t "/webdata(/.*)?"', output: '(fcontext rule added)', note: 'Policy rule for the custom docroot.' },
    { cmd: 'restorecon -Rv /webdata', output: 'Relabeled /webdata ... to httpd_sys_content_t', note: 'Without this step httpd logs Permission denied (403).' },
    { cmd: 'semanage port -a -t http_port_t -p tcp 8080', output: '(port 8080/tcp labelled http_port_t)', note: 'SELinux layer for the non-standard port.' },
    { cmd: 'firewall-cmd --permanent --add-port=8080/tcp && firewall-cmd --reload', output: 'success\nsuccess', note: '--permanent + --reload: open now AND after reboot.' },
    { cmd: 'systemctl enable --now httpd', output: '(simulated) httpd enabled and started', note: 'enable for reboot-persistence, --now to serve immediately.' },
  ],
  configTab: {
    label: '/etc/httpd/conf/httpd.conf',
    path: '/etc/httpd/conf/httpd.conf',
    content: 'Listen 8080\nDocumentRoot "/webdata"\n<Directory "/webdata">\n    Require all granted\n</Directory>\n',
  },
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd18l1',
  prompt: 'Label TCP port 8080 as http_port_t so httpd may bind it, then confirm with semanage port -l.',
  hint1: 'semanage port with -a, -t and -p.',
  hint2: 'semanage port -a -t http_port_t -p tcp 8080',
  hint3: 'semanage port -a -t http_port_t -p tcp 8080',
  solution: 'semanage port -a -t http_port_t -p tcp 8080',
  check: vm => sePortHas(vm, 8080, 'tcp', 'http_port_t')
    ? ok(['Port 8080/tcp labeled http_port_t (policy — persistent).'])
    : fail(['Port not labeled: semanage port -a -t http_port_t -p tcp 8080']),
};
const lab2: LabExercise = {
  id: 'd18l2',
  prompt: 'Enable the SELinux boolean httpd_can_network_connect PERSISTENTLY (it must still be on after reboot).',
  hint1: 'setsebool flips it; which flag makes it stick?',
  hint2: 'getsebool -a lists; setsebool -P <name> on persists.',
  hint3: 'setsebool -P httpd_can_network_connect on',
  solution: 'setsebool -P httpd_can_network_connect on',
  check: vm => seBoolPermanentOn(vm, 'httpd_can_network_connect')
    ? ok(['Boolean on and permanent.'])
    : fail(['Not permanent — the -P flag is required: setsebool -P httpd_can_network_connect on']),
};
const lab3: LabExercise = {
  id: 'd18l3',
  prompt: 'TRAP DRILL: the boolean ftpd_full_access is on RIGHT NOW but only at runtime — a reboot will turn it off. Make the current "on" survive reboot.',
  hint1: 'setsebool with the same value plus the persistence flag.',
  hint2: 'setsebool -P ftpd_full_access on',
  hint3: 'setsebool -P ftpd_full_access on',
  solution: 'setsebool -P ftpd_full_access on',
  setup: vm => { vm.selinux.booleans['ftpd_full_access'] = { runtime: true, permanent: false }; },
  check: vm => seBoolPermanentOn(vm, 'ftpd_full_access') && vm.selinux.booleans['ftpd_full_access'].runtime
    ? ok(['Runtime value now mirrored into policy — survives reboot.'])
    : fail(['Still runtime-only. Run: setsebool -P ftpd_full_access on']),
};
const lab4: LabExercise = {
  id: 'd18l4',
  prompt: 'Install the Apache HTTP Server, then make sure the web server is running AND will start on every boot.',
  hint1: 'dnf install httpd, then one systemctl command does both.',
  hint2: 'systemctl enable --now httpd',
  hint3: 'dnf install -y httpd && systemctl enable --now httpd',
  solution: 'dnf install -y httpd && systemctl enable --now httpd',
  check: vm => (pkgInstalled(vm, 'httpd') && svcEnabled(vm, 'httpd') && svcActive(vm, 'httpd'))
    ? ok(['httpd installed, running, enabled.'])
    : fail(['Need: dnf install -y httpd && systemctl enable --now httpd']),
};
const lab5: LabExercise = {
  id: 'd18l5',
  prompt: 'httpd is installed. Configure it to serve content from /webdata (edit DocumentRoot in /etc/httpd/conf/httpd.conf), and label /webdata so httpd can actually read it — durably.',
  hint1: 'DocumentRoot "/webdata" in the config; quote the fcontext pattern "/webdata(/.*)?".',
  hint2: 'semanage fcontext -a -t httpd_sys_content_t + restorecon -Rv.',
  hint3: 'vim /etc/httpd/conf/httpd.conf → DocumentRoot "/webdata"\nsemanage fcontext -a -t httpd_sys_content_t "/webdata(/.*)?" && restorecon -Rv /webdata',
  solution: 'vim /etc/httpd/conf/httpd.conf   # DocumentRoot "/webdata"\nsemanage fcontext -a -t httpd_sys_content_t "/webdata(/.*)?"\nrestorecon -Rv /webdata',
  setup: vm => {
    vm.installed.push('httpd');
    vm.services['httpd'] = { enabled: false, active: false, masked: false };
    vm.files['/webdata'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
    vm.files['/webdata/index.html'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '<h1>webdata</h1>\n' };
    vm.files['/etc/httpd/conf/httpd.conf'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '# httpd.conf\nDocumentRoot "/var/www/html"\n' };
  },
  configFiles: [{ path: '/etc/httpd/conf/httpd.conf', content: '# httpd.conf\nDocumentRoot "/var/www/html"\n' }],
  check: vm => {
    const conf = fileHasContent(vm, '/etc/httpd/conf/httpd.conf', 'DocumentRoot "/webdata"');
    const rule = seFcontextHas(vm, '/webdata(/.*)?', 'httpd_sys_content_t');
    const ctx = fileCtxIs(vm, '/webdata/index.html', 'httpd_sys_content_t');
    if (conf && rule && ctx) return ok(['DocumentRoot set, policy rule added, labels applied.']);
    if (!conf) return fail(['/etc/httpd/conf/httpd.conf must contain DocumentRoot "/webdata".']);
    if (ctx && !rule) return fail(['Label present but not policy-backed (chcon?) — add semanage fcontext.']);
    if (rule && !ctx) return fail(['Rule added but not applied — restorecon -Rv /webdata.']);
    return fail(['Label /webdata durably: semanage fcontext + restorecon.']);
  },
};
const lab6: LabExercise = {
  id: 'd18l6',
  prompt: 'Finish the stack: httpd must serve on TCP port 9090 end-to-end — SELinux label for the port, permanent firewall rule, and the service enabled + running.',
  hint1: 'Three layers: semanage port, firewall-cmd --permanent (+ --reload), systemctl enable --now.',
  hint2: 'semanage port -a -t http_port_t -p tcp 9090',
  hint3: 'semanage port -a -t http_port_t -p tcp 9090\nfirewall-cmd --permanent --add-port=9090/tcp && firewall-cmd --reload\nsystemctl enable --now httpd',
  solution: 'semanage port -a -t http_port_t -p tcp 9090\nfirewall-cmd --permanent --add-port=9090/tcp && firewall-cmd --reload\nsystemctl enable --now httpd',
  setup: vm => {
    vm.installed.push('httpd');
    vm.services['httpd'] = { enabled: false, active: false, masked: false };
  },
  check: vm => {
    const port = sePortHas(vm, 9090, 'tcp', 'http_port_t');
    const fw = fwPermanent(vm, 'port', '9090/tcp');
    const svc = svcEnabled(vm, 'httpd') && svcActive(vm, 'httpd');
    if (port && fw && svc) return ok(['SELinux port, firewall, and service all set persistently.']);
    const msgs: string[] = [];
    if (!port) msgs.push('Port 9090 not labeled for httpd (semanage port -a -t http_port_t -p tcp 9090).');
    if (!fw) msgs.push('Firewall missing permanent 9090/tcp (firewall-cmd --permanent --add-port=9090/tcp, then --reload).');
    if (!svc) msgs.push('httpd must be enabled AND running (systemctl enable --now httpd).');
    return { functionOk: port && fw, persistOk: port && fw && svc, messages: msgs };
  },
};

// ---------------- Quiz builders ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const port = rng.port();
  return {
    id: 'd18q-port',
    title: 'Label a non-standard port for httpd',
    prompt: `httpd is configured to Listen ${port}, but fails to start with "Permission denied". Fix the SELinux layer so httpd may bind TCP ${port}.`,
    points: 10, domain: 'SELinux',
    hints: ['Check the existing labels: semanage port -l | grep http.', 'semanage port -a -t http_port_t -p tcp <port>'],
    solution: `semanage port -a -t http_port_t -p tcp ${port}`,
    check: (pre, post) => sePortHas(post, port, 'tcp', 'http_port_t')
      ? ok([`Port ${port}/tcp labeled http_port_t — policy, so it survives reboot.`])
      : fail([`Port ${port} still unlabeled: semanage port -a -t http_port_t -p tcp ${port}`]),
  };
};
const b2: TaskBuilder = (rng: RNG) => {
  const bool = rng.pick(['httpd_can_network_connect', 'httpd_enable_homedirs', 'ftpd_full_access']);
  const blurb: Record<string, string> = {
    httpd_can_network_connect: 'make outbound network connections',
    httpd_enable_homedirs: 'serve content from user home directories',
    ftpd_full_access: 'get full read/write file access',
  };
  return {
    id: 'd18q-bool',
    title: 'Persistent boolean for a service',
    prompt: `A service is blocked by SELinux policy and needs to ${blurb[bool]}. Enable the appropriate SELinux boolean so it survives reboot.`,
    points: 10, domain: 'SELinux',
    hints: [`Find the switch: getsebool -a | grep ${bool.split('_')[0]}.`, 'setsebool -P <boolean> on'],
    solution: `setsebool -P ${bool} on`,
    check: (pre, post) => {
      const perm = post.selinux.booleans[bool]?.permanent === true;
      const run = post.selinux.booleans[bool]?.runtime === true;
      if (perm && run) return ok([`${bool} on and permanent.`]);
      if (run && !perm) return fail([`${bool} on at runtime only — reverts on reboot. setsebool -P is required.`]);
      return fail([`${bool} not enabled: setsebool -P ${bool} on`]);
    },
  };
};
const b3: TaskBuilder = (rng: RNG) => {
  const docroot = rng.filePath('/var/www');
  const pattern = `${docroot}(/.*)?`;
  return {
    id: 'd18q-docroot',
    title: 'Custom DocumentRoot + durable labeling',
    prompt: `httpd must serve content from ${docroot}. Set DocumentRoot in /etc/httpd/conf/httpd.conf and label the tree httpd_sys_content_t so it survives reboot AND relabels.`,
    points: 10, domain: 'SELinux',
    hints: ['Edit DocumentRoot "<dir>" in the config.', 'semanage fcontext -a -t httpd_sys_content_t "<dir>(/.*)?" then restorecon -Rv.'],
    solution: `sed -i 's|DocumentRoot "/var/www/html"|DocumentRoot "${docroot}"|' /etc/httpd/conf/httpd.conf\nsemanage fcontext -a -t httpd_sys_content_t "${pattern}"\nrestorecon -Rv ${docroot}`,
    setup: vm => {
      vm.installed.push('httpd');
      vm.services['httpd'] = { enabled: false, active: false, masked: false };
      vm.files[docroot] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
      vm.files[`${docroot}/index.html`] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'page\n' };
      vm.files['/etc/httpd/conf/httpd.conf'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '# httpd.conf\nDocumentRoot "/var/www/html"\n' };
    },
    configFiles: [{ path: '/etc/httpd/conf/httpd.conf', content: '# httpd.conf\nDocumentRoot "/var/www/html"\n' }],
    check: (pre, post) => {
      const conf = fileHasContent(post, '/etc/httpd/conf/httpd.conf', `DocumentRoot "${docroot}"`);
      const rule = seFcontextHas(post, pattern, 'httpd_sys_content_t');
      const ctx = fileCtxIs(post, `${docroot}/index.html`, 'httpd_sys_content_t');
      if (conf && rule && ctx) return ok(['DocumentRoot set; labeling policy-backed and applied.']);
      if (!conf) return fail([`httpd.conf must contain DocumentRoot "${docroot}".`]);
      if (ctx && !rule) return fail(['Label applied but no fcontext rule — lost on relabel.']);
      if (rule && !ctx) return fail(['Rule added but files not relabeled — restorecon -Rv.']);
      return fail(['Both the config edit and semanage+restorecon are required.']);
    },
  };
};
const b4: TaskBuilder = (rng: RNG) => {
  const port = rng.port();
  return {
    id: 'd18q-firewall',
    title: 'Open the port in firewalld, permanently',
    prompt: `SELinux already allows TCP ${port} for httpd. Open ${port}/tcp in firewalld so the rule ALSO survives reboot, and make sure the running firewall picks it up.`,
    points: 10, domain: 'Firewall',
    hints: ['--permanent alone does not affect the running firewall.', 'firewall-cmd --permanent --add-port=... then --reload.'],
    solution: `firewall-cmd --permanent --add-port=${port}/tcp && firewall-cmd --reload`,
    check: (pre, post) => {
      const perm = fwPermanent(post, 'port', `${port}/tcp`);
      const run = fwRuntime(post, 'port', `${port}/tcp`);
      if (perm && run) return ok([`Port ${port}/tcp open permanently and live.`]);
      if (perm && !run) return fail(['Permanent rule added but never loaded — run firewall-cmd --reload.']);
      if (run && !perm) return fail(['Runtime only — the rule dies on reboot. Add --permanent.']);
      return fail([`No firewall rule for ${port}/tcp.`]);
    },
  };
};
const b5: TaskBuilder = (rng: RNG) => {
  const port = rng.port();
  const docroot = rng.filePath('/var/www');
  const pattern = `${docroot}(/.*)?`;
  return {
    id: 'd18q-full',
    title: 'End-to-end httpd on a custom port/docroot',
    prompt: `Full troubleshooting task: httpd must serve ${docroot} on TCP ${port} and survive reboot. That means: DocumentRoot edited, docroot labeled (policy + apply), port labeled for SELinux, permanent firewall rule, and the service enabled + running.`,
    points: 10, domain: 'SELinux',
    hints: ['Layers in order: config file → semanage fcontext + restorecon → semanage port → firewall-cmd --permanent + --reload → systemctl enable --now.', 'Quote the pattern; use -p tcp for the port.'],
    solution: `sed -i 's|DocumentRoot "/var/www/html"|DocumentRoot "${docroot}"|' /etc/httpd/conf/httpd.conf\nsemanage fcontext -a -t httpd_sys_content_t "${pattern}" && restorecon -Rv ${docroot}\nsemanage port -a -t http_port_t -p tcp ${port}\nfirewall-cmd --permanent --add-port=${port}/tcp && firewall-cmd --reload\nsystemctl enable --now httpd`,
    setup: vm => {
      vm.services['httpd'] = { enabled: false, active: false, masked: false };
      vm.files[docroot] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
      vm.files[`${docroot}/index.html`] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'page\n' };
      vm.files['/etc/httpd/conf/httpd.conf'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '# httpd.conf\nListen 80\nDocumentRoot "/var/www/html"\n' };
    },
    configFiles: [{ path: '/etc/httpd/conf/httpd.conf', content: '# httpd.conf\nListen 80\nDocumentRoot "/var/www/html"\n' }],
    check: (pre, post) => {
      const msgs: string[] = [];
      const conf = fileHasContent(post, '/etc/httpd/conf/httpd.conf', `DocumentRoot "${docroot}"`);
      if (!conf) msgs.push(`DocumentRoot "${docroot}" not set in httpd.conf.`);
      const rule = seFcontextHas(post, pattern, 'httpd_sys_content_t');
      const ctx = fileCtxIs(post, `${docroot}/index.html`, 'httpd_sys_content_t');
      if (!rule) msgs.push('fcontext rule missing (semanage fcontext -a).');
      if (!ctx) msgs.push('Labels not applied (restorecon -Rv).');
      const portOk = sePortHas(post, port, 'tcp', 'http_port_t');
      if (!portOk) msgs.push(`Port ${port} not SELinux-labeled (semanage port -a -t http_port_t -p tcp ${port}).`);
      const fw = fwPermanent(post, 'port', `${port}/tcp`);
      if (!fw) msgs.push('Firewall permanent rule missing.');
      const svc = svcEnabled(post, 'httpd') && svcActive(post, 'httpd');
      if (!svc) msgs.push('httpd not enabled+running (systemctl enable --now httpd).');
      const allOk = conf && rule && ctx && portOk && fw && svc;
      return allOk ? ok(['All six layers correct and reboot-proof.']) : { functionOk: conf && rule && ctx && portOk, persistOk: allOk, messages: msgs };
    },
  };
};
const b6: TaskBuilder = (rng: RNG) => {
  return {
    id: 'd18q-service',
    title: 'Install + enable + start httpd',
    prompt: 'Install the Apache HTTP Server and make sure it starts immediately and on every boot.',
    points: 10, domain: 'Services',
    hints: ['dnf install httpd.', 'systemctl enable --now httpd'],
    solution: 'dnf install -y httpd && systemctl enable --now httpd',
    check: (pre, post) => (pkgInstalled(post, 'httpd') && svcEnabled(post, 'httpd') && svcActive(post, 'httpd'))
      ? ok(['httpd installed, enabled, running.'])
      : fail(['Need dnf install -y httpd && systemctl enable --now httpd']),
  };
};
const b7: TaskBuilder = (rng: RNG) => {
  const docroot = rng.filePath('/var/www');
  const pattern = `${docroot}(/.*)?`;
  return {
    id: 'd18q-403',
    title: 'Diagnose the 403 from a custom docroot',
    prompt: `httpd runs but returns 403 for content in ${docroot}. The audit log shows an httpd_t denial on the files. Fix the SELinux labeling so httpd can read the tree — permanently.`,
    points: 10, domain: 'SELinux',
    hints: ['A denial on file TYPE = wrong label, not permissions.', 'semanage fcontext -a -t httpd_sys_content_t + restorecon -Rv.'],
    solution: `semanage fcontext -a -t httpd_sys_content_t "${pattern}" && restorecon -Rv ${docroot}`,
    setup: vm => {
      vm.files[docroot] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
      vm.files[`${docroot}/index.html`] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'page\n' };
    },
    check: (pre, post) => {
      const rule = seFcontextHas(post, pattern, 'httpd_sys_content_t');
      const ctx = fileCtxIs(post, `${docroot}/index.html`, 'httpd_sys_content_t');
      if (rule && ctx) return ok(['Labels corrected via policy — durable.']);
      if (ctx && !rule) return fail(['Label fixed but not policy-backed — survives this boot, not a relabel.']);
      return fail([`Expected semanage fcontext -a -t httpd_sys_content_t "${pattern}" + restorecon -Rv ${docroot}`]);
    },
  };
};

const modules: Module[] = [
  { id: 'd18m1', title: 'Ports & Booleans', slides: [s1a, s1b], examples: [e1], labs: [lab1, lab2, lab3],
    warmups: [
      {
        id: 'd18m1w1', kind: 'build',
        prompt: 'httpd must be able to bind TCP port 8142. Build the command that labels that port for httpd — permanently.',
        tiles: ['semanage', 'port', '-a', '-t', 'http_port_t', '-p', 'tcp', '8142'],
        answer: ['semanage', 'port', '-a', '-t', 'http_port_t', '-p', 'tcp', '8142'],
        distractors: ['-m', 'udp', 'setsebool', 'firewall-cmd', '8081'],
        explain: '`semanage port -a -t http_port_t -p tcp 8142` adds the port to the http_port_t label inside SELinux policy — persistent on its own, no extra flag needed. `-p tcp` matters because the same number can carry a different label for udp, and an unlabeled port gives httpd "Permission denied" even with the firewall open.',
      },
      {
        id: 'd18m1w2', kind: 'missing',
        prompt: 'httpd must serve content from /home AND keep that ability after reboot. Complete the command.',
        broken: 'setsebool [ ___ ] httpd_enable_homedirs on',
        options: ['-P', '-a', '-t', '--permanent', '-p'],
        explain: '`-P` writes the boolean value into SELinux policy as well as the runtime — without it the change reverts at reboot and the persistence check fails. `--permanent` is a firewall-cmd flag, not a setsebool option; `-a` belongs to getsebool (list all).',
      },
      {
        id: 'd18m1w3', kind: 'mistake',
        prompt: 'Task: httpd may make outbound network connections NOW and after every reboot. One of these two commands fails the "after reboot" half — tap it.',
        badCmd: 'getsebool httpd_can_network_connect\nsetsebool httpd_can_network_connect on',
        answerLine: 'setsebool httpd_can_network_connect on',
        explain: 'Without `-P` the boolean changes runtime only — reboot flips it back to off and the grader sees the old value. `setsebool -P httpd_can_network_connect on` writes policy and runtime together, satisfying both checks.',
      },
      {
        id: 'd18m1w4', kind: 'chain',
        prompt: 'In ONE line: list every port labeled for http services, then — if the grep matched — report whether httpd may make outbound network connections.',
        tiles: ['semanage', 'port', '-l', '|', 'grep', 'http', '&&', 'getsebool', 'httpd_can_network_connect'],
        answer: ['semanage', 'port', '-l', '|', 'grep', 'http', '&&', 'getsebool', 'httpd_can_network_connect'],
        distractors: ['-a', '||', 'semanage -l', 'setsebool'],
        explain: '`semanage port -l | grep http` shows every port httpd may bind — reading it FIRST avoids the `-a` failure "already defined" on ports like 8443 that are labeled out of the box. `&&` runs the boolean check only when the grep succeeded.',
      },
    ] },
  { id: 'd18m2', title: 'End-to-end httpd troubleshooting', slides: [s2a, s2b], examples: [e2], labs: [lab4, lab5, lab6],
    warmups: [
      {
        id: 'd18m2w1', kind: 'build',
        prompt: 'Build the ONE line that opens TCP port 8080 in firewalld so it works right now AND after the next reboot.',
        tiles: ['firewall-cmd', '--permanent', '--add-port=8080/tcp', '&&', 'firewall-cmd', '--reload'],
        answer: ['firewall-cmd', '--permanent', '--add-port=8080/tcp', '&&', 'firewall-cmd', '--reload'],
        distractors: ['--add-service=http', '--runtime-to-permanent', '--add-port=8080', 'systemctl restart firewalld'],
        explain: '`--permanent` writes the rule to disk and `--reload` loads it into the RUNNING firewall. A runtime-only rule vanishes at reboot; a permanent rule without reload is not live now — you need both halves for both grading axes.',
      },
      {
        id: 'd18m2w2', kind: 'missing',
        prompt: 'httpd serves 403 from the custom docroot /webdata. Complete the semanage rule that gives the tree the type httpd is allowed to read.',
        broken: 'semanage fcontext -a -t [ ___ ] "/webdata(/.*)?"',
        options: ['httpd_sys_content_t', 'httpd_sys_script_exec_t', 'default_t', 'admin_home_t', 'var_www_t'],
        explain: 'Files under a custom docroot need `httpd_sys_content_t` so the httpd_t process domain may read them; default_t or admin_home_t produce "Permission denied" and a 403. `httpd_sys_script_exec_t` is for CGI executables, not static content.',
      },
      {
        id: 'd18m2w3', kind: 'mistake',
        prompt: 'Finishing the stack for httpd on port 8080: SELinux port label is already done. One of these three commands breaks persistence — tap it.',
        badCmd: 'firewall-cmd --add-port=8080/tcp\nsystemctl enable --now httpd\nrestorecon -Rv /webdata',
        answerLine: 'firewall-cmd --add-port=8080/tcp',
        explain: 'Without `--permanent` the firewall rule lives only in the runtime — the reboot rebuilds firewalld from the permanent config and the port closes again, scoring zero on the persistence check. Exam-correct: `firewall-cmd --permanent --add-port=8080/tcp && firewall-cmd --reload`.',
      },
      {
        id: 'd18m2w4', kind: 'chain',
        prompt: 'In ONE line: confirm the custom fcontext rule for /webdata is recorded in policy (grep the local rule file), then — only if found — relabel the whole tree to match.',
        tiles: ['grep', 'webdata', '/etc/selinux/targeted/contexts/files/file_contexts.local', '&&', 'restorecon', '-Rv', '/webdata'],
        answer: ['grep', 'webdata', '/etc/selinux/targeted/contexts/files/file_contexts.local', '&&', 'restorecon', '-Rv', '/webdata'],
        distractors: ['/etc/passwd', 'chcon', '||', 'ls -Z'],
        explain: '`semanage fcontext -a` stores local rules in file_contexts.local under /etc/selinux/targeted — grepping it proves the rule is in policy, not just applied by hand. Then `restorecon -Rv /webdata` stamps the type onto every existing file, which is what makes the docroot servable.',
      },
    ] },
];

export const day18: Day = {
  day: 18,
  title: 'SELinux II: Port Labels, Booleans & End-to-End Troubleshooting',
  domains: ['SELinux', 'Firewall', 'Services'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6, b7],
  quizCount: 8,
};
