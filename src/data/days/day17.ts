// Day 17 — SELinux I: Modes & File/Process Contexts
import type { Day, Module, Slide, WorkedExample, LabExercise, QuizTask, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  ok, fail, fileHasContent, fileCtxIs, seFcontextHas,
} from '../../engine/grading';
import { getFile } from '../../engine/virtualSystem';

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'SELinux Modes: getenforce, setenforce, sestatus',
  blocks: [
    { kind: 'title', text: 'Three modes, two levers — know which is which' },
    { kind: 'text', text: 'SELinux has three modes: Enforcing (denies + logs), Permissive (logs only, allows everything) and Disabled. EX200 constantly asks you to "run with SELinux in permissive mode" — you must know whether they mean runtime or persistent.' },
    { kind: 'syntax', segments: [
      { text: 'getenforce', role: 'cmd' },
      { text: '               # prints Enforcing | Permissive | Disabled', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'setenforce', role: 'cmd' }, { text: ' 1', role: 'arg' },
      { text: '              # 1=Enforcing, 0=Permissive — RUNTIME ONLY', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'sestatus', role: 'cmd' },
      { text: '               # shows Current mode AND Mode from config file', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Question', 'Answer with'], rows: [
      ['mode right now?', 'getenforce'],
      ['mode + config + policy status?', 'sestatus'],
      ['flip mode until reboot?', 'setenforce 0 / setenforce 1'],
      ['flip mode forever?', 'edit /etc/selinux/config (SELINUX=...)'],
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: `setenforce 0` is runtime ONLY — after a reboot the mode reverts to whatever /etc/selinux/config says. If the task says "persistently" or "after every reboot", setenforce alone scores zero.' },
  ],
};
const s1b: Slide = {
  title: 'Persistent Mode: /etc/selinux/config',
  blocks: [
    { kind: 'title', text: 'Editing the config file (no setenforce flag does this)' },
    { kind: 'code', code: '# /etc/selinux/config\nSELINUX=enforcing      ← enforcing | permissive | disabled\nSELINUXTYPE=targeted   ← policy flavor (leave alone)\n' },
    { kind: 'text', text: 'There is no command-line switch that writes this file — use the editor: `vim /etc/selinux/config`, change the SELINUX= line, save. The change takes effect at next boot; combine with `setenforce` if you also need the current runtime to match immediately.' },
    { kind: 'syntax', segments: [
      { text: 'vim', role: 'cmd' }, { text: ' /etc/selinux/config', role: 'arg' },
      { text: '   # change SELINUX=permissive — survives reboot', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP pair: task says "permissive" → check with sestatus whether they ALSO want it after reboot. Safe exam pattern: `setenforce 0` for now + SELINUX=permissive in /etc/selinux/config. Never set SELINUX=disabled on the exam.' },
    { kind: 'callout', variant: 'persist', text: 'PERSIST: /etc/selinux/config is the ONLY thing the bootloader reads at boot. `sestatus` "Mode from config file" is your ground truth for what happens after reboot.' },
  ],
};
const s2a: Slide = {
  title: 'Contexts: ls -Z, ps -eZ, cp vs mv',
  blocks: [
    { kind: 'title', text: 'Every process and file wears a label' },
    { kind: 'syntax', segments: [
      { text: 'ls', role: 'cmd' }, { text: ' -Z ', role: 'flag' }, { text: '/web', role: 'arg' },
      { text: '        # last column = context: user:role:type:s0', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'ps', role: 'cmd' }, { text: ' -eZ', role: 'flag' },
      { text: '            # process labels — httpd runs as httpd_t', role: 'comment' },
    ] },
    { kind: 'text', text: 'The TYPE (third field, e.g. httpd_sys_content_t) is what policy rules compare: a process type can only touch file types policy allows. Wrong type = "Permission denied" even with chmod 777.' },
    { kind: 'table', headers: ['Command', 'Context of the new file'], rows: [
      ['cp src dst', 'FRESH default context of DESTINATION (relabels!)'],
      ['mv src dst', 'KEEPS the source context (just a rename)'],
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: cp gives the copy the default context of the DESTINATION dir; mv drags the OLD context along. Moving web content from a home dir into a docroot with mv leaves it user_home_t → httpd gets denied. Fix with restorecon (or semanage fcontext + restorecon).' },
  ],
};
const s2b: Slide = {
  title: 'Fixing Contexts: semanage fcontext + restorecon (and chcon)',
  blocks: [
    { kind: 'title', text: 'The durable two-step vs the quick one-step' },
    { kind: 'syntax', segments: [
      { text: 'semanage', role: 'cmd' }, { text: ' fcontext ', role: 'arg' }, { text: ' -a ', role: 'flag' },
      { text: ' -t ', role: 'flag' }, { text: 'httpd_sys_content_t', role: 'arg' },
      { text: ' \'/web(/.*)?\'', role: 'arg' },
      { text: '   # add a POLICY rule', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'restorecon', role: 'cmd' }, { text: ' -Rv ', role: 'flag' }, { text: '/web', role: 'arg' },
      { text: '      # APPLY the policy to existing files', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'chcon', role: 'cmd' }, { text: ' -t ', role: 'flag' }, { text: 'httpd_sys_content_t', role: 'arg' },
      { text: ' /web/index.html', role: 'arg' },
      { text: '  # quick relabel, NOT policy', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'TRAP: semanage fcontext -a writes a rule but relabels NOTHING until you run restorecon -R. And chcon works instantly but is LOST on the next relabel (restorecon -R, or boot after /.autorelabel) — for graded persistence, always use semanage + restorecon.' },
    { kind: 'callout', variant: 'persist', text: 'PERSIST: the semanage fcontext rule lives in SELinux policy — it survives reboot AND relabels. restorecon just applies it; the pair together is the durable answer.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Switch modes: runtime vs persistent',
  steps: [
    { cmd: 'getenforce', output: 'Enforcing', note: 'Current runtime mode.' },
    { cmd: 'setenforce 0', output: '(no output)', note: 'Runtime → Permissive. Works instantly, but reverts to config at next boot.' },
    { cmd: 'sestatus', output: 'SELinux status: enabled\nCurrent mode: permissive\nMode from config file: enforcing', note: 'The mismatch is the trap: runtime=permissive, config=enforcing → reboot returns to enforcing.' },
    { cmd: 'vim /etc/selinux/config', output: '(editor opens — change SELINUX=enforcing to SELINUX=permissive)', note: 'This is the persistent change; there is no CLI flag that writes this file.' },
    { cmd: 'sestatus', output: 'Current mode: permissive\nMode from config file: permissive', note: 'Now runtime and config agree — mode survives reboot.' },
  ],
  configTab: {
    label: '/etc/selinux/config',
    path: '/etc/selinux/config',
    content: 'SELINUX=permissive\nSELINUXTYPE=targeted\n',
  },
};
const e2: WorkedExample = {
  title: 'Label a custom web root the durable way',
  steps: [
    { cmd: 'ls -Z /web/index.html', output: '-rw-r--r--. root root unconfined_u:object_r:default_t:s0 /web/index.html', note: 'default_t — httpd_t cannot read this; httpd returns 403/Permission denied.' },
    { cmd: 'semanage fcontext -a -t httpd_sys_content_t "/web(/.*)?"', output: '(fcontext rule added for /web(/.*)? — httpd_sys_content_t)', note: 'Adds a POLICY rule for /web and everything below it. The pattern is regex-like; quote it.' },
    { cmd: 'restorecon -Rv /web', output: 'Relabeled /web from default_t to httpd_sys_content_t\nRelabeled /web/index.html from default_t to httpd_sys_content_t', note: 'Applies the rule to files that already exist. -R recursive, -v verbose.' },
    { cmd: 'ls -Z /web/index.html', output: '-rw-r--r--. root root unconfined_u:object_r:httpd_sys_content_t:s0 /web/index.html', note: 'Correct type. Because it is policy (not chcon), it survives reboot and relabels.' },
  ],
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd17l1',
  prompt: 'Report the current SELinux runtime mode, then switch the system to Permissive for RIGHT NOW (this session only — no persistence required).',
  hint1: 'One command reads the mode, one flips it.',
  hint2: 'setenforce 0 → Permissive (runtime only).',
  hint3: 'getenforce && setenforce 0',
  solution: 'getenforce && setenforce 0',
  check: vm => vm.selinux.runtime === 'Permissive'
    ? ok(['Runtime mode is now Permissive (runtime only).'])
    : fail(['Runtime mode is still Enforcing — run: setenforce 0']),
};
const lab2: LabExercise = {
  id: 'd17l2',
  prompt: 'Make SELinux run in permissive mode PERSISTENTLY: the mode must be permissive right now AND still permissive after a reboot.',
  hint1: 'Two changes: runtime (setenforce) and config (editor).',
  hint2: 'setenforce 0 AND edit /etc/selinux/config so SELINUX=permissive.',
  hint3: 'setenforce 0 && vim /etc/selinux/config   # set SELINUX=permissive',
  solution: 'setenforce 0 && vim /etc/selinux/config   # SELINUX=permissive',
  configFiles: [{ path: '/etc/selinux/config', content: 'SELINUX=enforcing\nSELINUXTYPE=targeted\n' }],
  check: vm => {
    const cfg = fileHasContent(vm, '/etc/selinux/config', 'SELINUX=permissive');
    const run = vm.selinux.runtime === 'Permissive';
    if (cfg && run) return ok(['Permissive now (runtime) and after reboot (config).']);
    if (cfg && !run) return fail(['Config updated, but current runtime is still Enforcing — also run setenforce 0.']);
    if (!cfg && run) return fail(['Runtime is permissive but /etc/selinux/config still says enforcing — it will revert on reboot.']);
    return fail(['Neither runtime nor config is permissive. setenforce 0 + edit /etc/selinux/config.']);
  },
};
const lab3: LabExercise = {
  id: 'd17l3',
  prompt: 'TRAP DRILL: this system was switched to permissive with setenforce 0 only — config still says enforcing. A reboot is coming; make sure the system stays permissive WITHOUT changing how it runs right now.',
  hint1: 'setenforce is already done — the fix lives entirely in /etc/selinux/config.',
  hint2: 'vim /etc/selinux/config → SELINUX=permissive. Leave runtime alone.',
  hint3: 'vim /etc/selinux/config   # SELINUX=permissive',
  solution: 'vim /etc/selinux/config   # set SELINUX=permissive',
  setup: vm => {
    vm.selinux.runtime = 'Permissive';
    vm.selinux.config = 'enforcing';
    vm.files['/etc/selinux/config'].content = 'SELINUX=enforcing\nSELINUXTYPE=targeted\n';
  },
  configFiles: [{ path: '/etc/selinux/config', content: 'SELINUX=enforcing\nSELINUXTYPE=targeted\n' }],
  check: vm => (fileHasContent(vm, '/etc/selinux/config', 'SELINUX=permissive') && vm.selinux.runtime === 'Permissive')
    ? ok(['Config now permissive; runtime untouched — reboot keeps permissive.'])
    : fail(['/etc/selinux/config must read SELINUX=permissive (and runtime must stay Permissive).']),
};
const lab4: LabExercise = {
  id: 'd17l4',
  prompt: 'A web server must serve files from /web. Create /web and /web/index.html, then label the whole tree httpd_sys_content_t the DURABLE way (policy rule + relabel), so the labels survive reboot and relabels.',
  hint1: 'Two commands, in order: semanage fcontext -a (policy), restorecon -R (apply).',
  hint2: 'Pattern: "/web(/.*)?" with -t httpd_sys_content_t. Quote the pattern.',
  hint3: 'semanage fcontext -a -t httpd_sys_content_t "/web(/.*)?" && restorecon -Rv /web',
  solution: 'mkdir -p /web && echo "hello" > /web/index.html\nsemanage fcontext -a -t httpd_sys_content_t "/web(/.*)?"\nrestorecon -Rv /web',
  setup: vm => {
    vm.files['/web'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
    vm.files['/web/index.html'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '<h1>forge</h1>\n' };
  },
  check: vm => {
    const rule = seFcontextHas(vm, '/web(/.*)?', 'httpd_sys_content_t');
    const ctx = fileCtxIs(vm, '/web/index.html', 'httpd_sys_content_t');
    if (rule && ctx) return ok(['Policy rule added and files relabeled — durable across reboot/relabel.']);
    if (ctx && !rule) return fail(['Labels look right but no fcontext rule exists (chcon?) — it will be lost on relabel. Use semanage fcontext -a.']);
    if (rule && !ctx) return fail(['Rule added but not applied — run restorecon -Rv /web.']);
    return fail(['Neither rule nor label present: semanage fcontext -a -t httpd_sys_content_t "/web(/.*)?" then restorecon -Rv /web']);
  },
};
const lab5: LabExercise = {
  id: 'd17l5',
  prompt: 'TRAP DRILL: /root/web/index.html is labeled admin_home_t. MOVE it to /web/ (mv) and then make it servable by httpd durably. Observe what mv did to the context — mv does NOT relabel!',
  hint1: 'After mv, ls -Z /web would show the OLD admin_home_t context still attached.',
  hint2: 'Fix = semanage fcontext rule for /web + restorecon.',
  hint3: 'mkdir -p /web && mv /root/web/index.html /web/index.html && semanage fcontext -a -t httpd_sys_content_t "/web(/.*)?" && restorecon -Rv /web',
  solution: 'mkdir -p /web\nmv /root/web/index.html /web/index.html\nsemanage fcontext -a -t httpd_sys_content_t "/web(/.*)?"\nrestorecon -Rv /web',
  setup: vm => {
    vm.files['/root/web'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
    vm.files['/root/web/index.html'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: '<h1>moved</h1>\n', selinux: 'admin_home_t:s0' };
  },
  check: vm => {
    const moved = !!getFile(vm, '/web/index.html');
    const ctx = fileCtxIs(vm, '/web/index.html', 'httpd_sys_content_t');
    const rule = seFcontextHas(vm, '/web(/.*)?', 'httpd_sys_content_t');
    if (moved && ctx) return ok(['Moved, relabeled, and the fix is durable.']);
    if (moved && !ctx) return fail(['File moved but still carries admin_home_t — mv preserves context. Fix with semanage fcontext + restorecon -Rv /web.']);
    return fail(['/web/index.html does not exist — did the mv succeed?']);
  },
};
const lab6: LabExercise = {
  id: 'd17l6',
  prompt: 'Quick relabel: use chcon to give /web/index.html the type httpd_sys_content_t right now (fast path — you will learn its weakness in the quiz).',
  hint1: 'chcon -t TYPE file changes the context in place.',
  hint2: 'chcon -t httpd_sys_content_t /web/index.html',
  hint3: 'chcon -t httpd_sys_content_t /web/index.html',
  solution: 'chcon -t httpd_sys_content_t /web/index.html',
  setup: vm => {
    vm.files['/web'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
    vm.files['/web/index.html'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'hi\n' };
  },
  check: vm => fileCtxIs(vm, '/web/index.html', 'httpd_sys_content_t')
    ? ok(['Context changed (remember: chcon does not survive a relabel).'])
    : fail(['Context not applied — chcon -t httpd_sys_content_t /web/index.html']),
};

// ---------------- Quiz builders ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const mode = rng.pick(['permissive', 'enforcing']);
  const runtime = mode === 'permissive' ? 'Permissive' : 'Enforcing';
  return {
    id: 'd17q-mode',
    title: 'Persistent SELinux mode change',
    prompt: `Ensure SELinux runs in ${mode} mode BOTH right now AND after every reboot.`,
    points: 10, domain: 'SELinux',
    hints: ['setenforce handles "right now".', '/etc/selinux/config handles "after reboot" — edit SELINUX= line.'],
    solution: `setenforce ${mode === 'permissive' ? 0 : 1} && vim /etc/selinux/config   # SELINUX=${mode}`,
    check: (pre, post) => {
      const cfg = fileHasContent(post, '/etc/selinux/config', `SELINUX=${mode}`);
      const run = pre.selinux.runtime === runtime;
      if (cfg && run) return ok([`Runtime and config both ${mode} — survives reboot.`]);
      if (cfg && !run) return fail([`Config is right but runtime is not ${mode} — also run setenforce.`]);
      if (!cfg && run) return fail([`Runtime is ${mode} but config still says ${pre.selinux.config} — reverts on reboot.`]);
      return fail([`Neither runtime nor /etc/selinux/config is set to ${mode}.`]);
    },
  };
};
const b2: TaskBuilder = (rng: RNG) => {
  const dir = `/${rng.pick(['web', 'site', 'htmlapp'])}${rng.int(1, 9)}`;
  const file = `${dir}/index.html`;
  const pattern = `${dir}(/.*)?`;
  return {
    id: 'd17q-fcontext',
    title: 'Durable context for a custom directory',
    prompt: `The directory ${dir} contains web content that httpd must read. Give the entire tree the type httpd_sys_content_t so the labeling survives reboot AND a full filesystem relabel.`,
    points: 10, domain: 'SELinux',
    hints: ['semanage fcontext -a writes the rule; restorecon applies it.', `Pattern: "${pattern}"`],
    solution: `semanage fcontext -a -t httpd_sys_content_t "${pattern}" && restorecon -Rv ${dir}`,
    setup: vm => {
      vm.files[dir] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
      vm.files[file] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'page\n' };
    },
    check: (pre, post) => {
      const rule = seFcontextHas(post, pattern, 'httpd_sys_content_t');
      const ctx = fileCtxIs(post, file, 'httpd_sys_content_t');
      if (rule && ctx) return ok(['Rule in policy and label applied — durable.']);
      if (ctx && !rule) return fail(['File labeled but no policy rule (chcon only) — lost on relabel.']);
      if (rule && !ctx) return fail(['Rule added but not applied — restorecon -Rv missing.']);
      return fail([`Expected semanage fcontext -a -t httpd_sys_content_t "${pattern}" + restorecon -Rv ${dir}`]);
    },
  };
};
const b3: TaskBuilder = (rng: RNG) => {
  const bool = rng.pick(['httpd_can_network_connect', 'ftpd_full_access', 'httpd_enable_homedirs', 'httpd_can_network_relay']);
  return {
    id: 'd17q-bool',
    title: 'Persistent SELinux boolean',
    prompt: `Enable the SELinux boolean ${bool} so it stays enabled after reboot.`,
    points: 10, domain: 'SELinux',
    hints: ['getsebool -a lists booleans.', 'setsebool -P makes the change permanent (without -P it reverts on reboot).'],
    solution: `setsebool -P ${bool} on`,
    check: (pre, post) => {
      const perm = post.selinux.booleans[bool]?.permanent === true;
      const run = post.selinux.booleans[bool]?.runtime === true;
      if (perm && run) return ok([`${bool} on, permanently.`]);
      if (run && !perm) return fail([`${bool} is on at runtime only — it reverts on reboot. Use setsebool -P.`]);
      return fail([`${bool} is not on: setsebool -P ${bool} on`]);
    },
  };
};
const b4: TaskBuilder = (rng: RNG) => {
  const port = rng.port();
  return {
    id: 'd17q-port',
    title: 'SELinux port label',
    prompt: `httpd needs to listen on TCP port ${port}. Label the port so SELinux allows it (type http_port_t).`,
    points: 10, domain: 'SELinux',
    hints: ['semanage port -l lists labelled ports.', 'semanage port -a -t http_port_t -p tcp <port>'],
    solution: `semanage port -a -t http_port_t -p tcp ${port}`,
    check: (pre, post) => post.selinux.ports.some(p => p.port === port && p.proto === 'tcp' && p.type === 'http_port_t')
      ? ok([`Port ${port}/tcp labelled http_port_t (policy — survives reboot).`])
      : fail([`Port ${port} not labelled: semanage port -a -t http_port_t -p tcp ${port}`]),
  };
};
const b5: TaskBuilder = (rng: RNG) => {
  const dir = `/srv/${rng.pick(['webroot', 'app'])}${rng.int(1, 9)}`;
  const file = `${dir}/index.html`;
  const pattern = `${dir}(/.*)?`;
  return {
    id: 'd17q-cp-mv-trap',
    title: 'cp/mv context trap + durable fix',
    prompt: `The file /root/staging/index.html (labeled admin_home_t) must end up at ${file} with type httpd_sys_content_t, durably (survives reboot and relabels). Move it with mv, observe the trap, and fix the labeling the policy way.`,
    points: 10, domain: 'SELinux',
    hints: ['mv preserves the source context — the file arrives wrong.', 'semanage fcontext -a -t httpd_sys_content_t + restorecon.'],
    solution: `mkdir -p ${dir} && mv /root/staging/index.html ${file}\nsemanage fcontext -a -t httpd_sys_content_t "${pattern}"\nrestorecon -Rv ${dir}`,
    setup: vm => {
      vm.files['/root/staging'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
      vm.files['/root/staging/index.html'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'page\n', selinux: 'admin_home_t:s0' };
    },
    check: (pre, post) => {
      const there = !!post.files[file];
      const rule = seFcontextHas(post, pattern, 'httpd_sys_content_t');
      const ctx = fileCtxIs(post, file, 'httpd_sys_content_t');
      if (there && rule && ctx) return ok(['Moved and durably relabeled.']);
      if (there && ctx && !rule) return fail(['Label fixed but no policy rule — a relabel would undo it.']);
      if (there && !ctx) return fail(['mv kept admin_home_t — apply semanage fcontext + restorecon.']);
      return fail([`${file} does not exist.`]);
    },
  };
};
const b6: TaskBuilder = (rng: RNG) => {
  const dir = `/opt/${rng.pick(['site', 'webapp'])}${rng.int(1, 9)}`;
  const file = `${dir}/index.html`;
  const pattern = `${dir}(/.*)?`;
  return {
    id: 'd17q-chcon-vs-policy',
    title: 'Wrong-context file in a custom docroot',
    prompt: `A previous admin used chcon on ${file} and then ran a relabel — the label was lost. Restore type httpd_sys_content_t on ${file} so it survives future relabels.`,
    points: 10, domain: 'SELinux',
    hints: ['chcon is not the durable answer.', 'Rule + apply: semanage fcontext -a, then restorecon.'],
    solution: `semanage fcontext -a -t httpd_sys_content_t "${pattern}" && restorecon -Rv ${dir}`,
    setup: vm => {
      vm.files[dir] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
      vm.files[file] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'page\n' };
    },
    check: (pre, post) => {
      const rule = seFcontextHas(post, pattern, 'httpd_sys_content_t');
      const ctx = fileCtxIs(post, file, 'httpd_sys_content_t');
      if (rule && ctx) return ok(['Policy rule + applied label — relabel-proof.']);
      if (ctx && !rule) return fail(['chcon alone is not relabel-proof — add the semanage fcontext rule.']);
      return fail([`Label not restored: semanage fcontext -a -t httpd_sys_content_t "${pattern}" + restorecon -Rv ${dir}`]);
    },
  };
};
const b7: TaskBuilder = (rng: RNG) => {
  const mode = rng.pick(['permissive']) as 'permissive';
  return {
    id: 'd17q-runtime-only',
    title: 'Diagnose a mode that "won\'t stick"',
    prompt: `A teammate ran setenforce 0 and complains the system is enforcing again after every reboot. Make permissive stick permanently while keeping the CURRENT runtime permissive too.`,
    points: 10, domain: 'SELinux',
    hints: ['The boot reads /etc/selinux/config — that file is still enforcing.', 'setenforce 0 + edit SELINUX= line.'],
    solution: 'setenforce 0 && sed -i \'s/SELINUX=enforcing/SELINUX=permissive/\' /etc/selinux/config',
    setup: vm => {
      vm.selinux.runtime = 'Enforcing';
      vm.selinux.config = 'enforcing';
      vm.files['/etc/selinux/config'].content = 'SELINUX=enforcing\nSELINUXTYPE=targeted\n';
    },
    configFiles: [{ path: '/etc/selinux/config', content: 'SELINUX=enforcing\nSELINUXTYPE=targeted\n' }],
    check: (pre, post) => {
      const cfg = fileHasContent(post, '/etc/selinux/config', 'SELINUX=permissive');
      const run = pre.selinux.runtime === 'Permissive';
      if (cfg && run) return ok(['Config permissive and runtime permissive — problem solved.']);
      if (cfg && !run) return fail(['Config fixed but runtime is enforcing — also run setenforce 0.']);
      if (!cfg && run) return fail(['Runtime permissive but config unchanged — still reverts every reboot.']);
      return fail(['Make both: setenforce 0 AND SELINUX=permissive in /etc/selinux/config.']);
    },
  };
};

const modules: Module[] = [
  { id: 'd17m1', title: 'Modes', slides: [s1a, s1b], examples: [e1], labs: [lab1, lab2, lab3],
    warmups: [
      {
        id: 'd17m1w1', kind: 'build',
        prompt: 'The config file still reads SELINUX=enforcing. Build the ONE line that makes SELinux permissive right now AND fixes the boot-time mode so the change survives reboot.',
        tiles: ['setenforce', '0', '&&', 'sed', '-i', 's/SELINUX=enforcing/SELINUX=permissive/', '/etc/selinux/config'],
        answer: ['setenforce', '0', '&&', 'sed', '-i', 's/SELINUX=enforcing/SELINUX=permissive/', '/etc/selinux/config'],
        distractors: ['1', '>>', 'grubby', 'chcon'],
        explain: '`setenforce 0` fixes the RUNTIME only; `sed -i` rewrites the SELINUX= line in /etc/selinux/config so the next boot matches. The `&&` keeps the edit from running if the runtime flip failed — together both grading axes are green.',
      },
      {
        id: 'd17m1w2', kind: 'missing',
        prompt: 'Complete the in-place edit that switches /etc/selinux/config from enforcing to permissive without touching any other line of the file.',
        broken: 'sed -i [ ___ ] /etc/selinux/config',
        options: ['s/SELINUX=enforcing/SELINUX=permissive/', 's/enforcing/permissive/', 'SELINUX=permissive', 's/SELINUXTYPE=targeted/SELINUX=permissive/', '/permissive/enforcing/'],
        explain: 'The substitution `s/SELINUX=enforcing/SELINUX=permissive/` targets the exact SELINUX= key. Anchoring on the full key avoids collateral edits (like SELINUXTYPE) — and /etc/selinux/config is the ONLY thing the boot reads, so this is the persistent half of any mode task.',
      },
      {
        id: 'd17m1w3', kind: 'mistake',
        prompt: 'Goal: permissive now and after every reboot. One of these two commands destroys required configuration — tap it.',
        badCmd: 'setenforce 0\necho "SELINUX=permissive" > /etc/selinux/config',
        answerLine: 'echo "SELINUX=permissive" > /etc/selinux/config',
        explain: '`setenforce 0` is fine for runtime, but `>` REPLACES the whole /etc/selinux/config, wiping the `SELINUXTYPE=targeted` line the policy loader needs. Edit the existing SELINUX= line in place (vim, or `sed -i s/.../.../`) so the file stays complete.',
      },
      {
        id: 'd17m1w4', kind: 'chain',
        prompt: 'In ONE line: report the current mode, flip the runtime to Enforcing, then confirm with the tool that shows BOTH runtime and config-file mode.',
        tiles: ['getenforce', '&&', 'setenforce', '1', '&&', 'sestatus'],
        answer: ['getenforce', '&&', 'setenforce', '1', '&&', 'sestatus'],
        distractors: ['0', '||', 'getenforce -a', 'vim'],
        explain: '`getenforce` prints the runtime mode, `setenforce 1` flips it to Enforcing instantly (runtime only), and `sestatus` shows Current mode AND Mode from config file — the mismatch check examiners love. Persistent mode changes must go through /etc/selinux/config.',
      },
    ] },
  { id: 'd17m2', title: 'Contexts', slides: [s2a, s2b], examples: [e2], labs: [lab4, lab5, lab6],
    warmups: [
      {
        id: 'd17m2w1', kind: 'build',
        prompt: 'Build the command that adds a PERSISTENT SELinux policy rule labeling `/web` and everything under it as `httpd_sys_content_t` (do not relabel existing files yet).',
        tiles: ['semanage', 'fcontext', '-a', '-t', 'httpd_sys_content_t', '"/web(/.*)?"'],
        answer: ['semanage', 'fcontext', '-a', '-t', 'httpd_sys_content_t', '"/web(/.*)?"'],
        distractors: ['chcon', '-Rv', 'restorecon', 'semanage port', 'user_home_t'],
        explain: '`semanage fcontext -a` writes the type rule into SELinux policy — it survives reboot AND full relabels. The pattern `/web(/.*)?` covers /web itself plus everything below. `chcon` would relabel once but is erased by the next `restorecon -R` or boot relabel.',
      },
      {
        id: 'd17m2w2', kind: 'missing',
        prompt: 'You already ran `semanage fcontext -a` for /webdata. Complete the command that actually APPLIES the stored rule to the files that exist on disk right now.',
        broken: '[ ___ ] -Rv /webdata',
        options: ['restorecon', 'chcon', 'semanage fcontext', 'matchpathcon', 'fixfiles'],
        explain: '`restorecon -Rv` walks the tree and re-applies the policy default contexts — the semanage rule labels NOTHING until restorecon runs. `chcon -R` would look correct today but is wiped by the next relabel, so it fails persistence grading.',
      },
      {
        id: 'd17m2w3', kind: 'mistake',
        prompt: 'Task: move `/root/site/index.html` (labeled admin_home_t) into `/web/` and make it durably servable by httpd. One of these two commands fails the persistence requirement — tap it.',
        badCmd: 'mv /root/site/index.html /web/index.html\nchcon -t httpd_sys_content_t /web/index.html',
        answerLine: 'chcon -t httpd_sys_content_t /web/index.html',
        explain: '`mv` drags the OLD context along, and `chcon` only patches the current label — the next relabel or `restorecon -R` erase it. The durable pair is `semanage fcontext -a -t httpd_sys_content_t "/web(/.*)?"` followed by `restorecon -Rv /web`.',
      },
      {
        id: 'd17m2w4', kind: 'chain',
        prompt: 'In ONE line: list every process label filtered for httpd, then — if the grep found something — show the SELinux context of the files under `/web`.',
        tiles: ['ps', '-eZ', '|', 'grep', 'httpd', '&&', 'ls', '-Z', '/web'],
        answer: ['ps', '-eZ', '|', 'grep', 'httpd', '&&', 'ls', '-Z', '/web'],
        distractors: ['-e', 'aux', ';', 'chcon'],
        explain: '`ps -eZ` exposes process labels — httpd must run as httpd_t; `ls -Z /web` shows the file type policy will compare against. Policy lets httpd_t read httpd_sys_content_t; ANY other type is denied even with chmod 777, which is why `-Z` diagnosis beats guessing.',
      },
    ] },
];

export const day17: Day = {
  day: 17,
  title: 'SELinux I: Modes & File/Process Contexts',
  domains: ['SELinux'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6, b7],
  quizCount: 8,
};
