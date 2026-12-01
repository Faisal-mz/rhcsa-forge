// Day 8 — Systemd Services, Boot Targets & Bootloader Modification
import type { Day, Module, Slide, WorkedExample, LabExercise, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  ok, fail, svcEnabled, svcActive, kernelArgsInclude,
} from '../../engine/grading';
import { getFile } from '../../engine/virtualSystem';

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'systemctl: The Service Control Loop',
  blocks: [
    { kind: 'title', text: 'start / stop / restart / reload / status — and the enable trap' },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' status', role: 'op' }, { text: 'sshd', role: 'arg' },
      { text: '        # is it running? is it enabled? (read this FIRST on exam)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' restart', role: 'op' }, { text: 'sshd', role: 'arg' },
      { text: '       # full stop+start (use after config changes)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' reload', role: 'op' }, { text: 'sshd', role: 'arg' },
      { text: '        # re-read config WITHOUT dropping connections', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' enable --now', role: 'op' }, { text: 'sshd', role: 'arg' },
      { text: '  # enable (boot) AND start (now) in ONE command', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' disable', role: 'op' }, { text: 'sshd', role: 'arg' },
      { text: '       # remove from boot (stays running until reboot)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' mask', role: 'op' }, { text: 'sshd', role: 'arg' },
      { text: '         # symlink to /dev/null — CANNOT be started at all', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'THE classic EX200 trap: `systemctl start httpd` makes it run NOW, but after a reboot it is GONE because it was never enabled. "Ensure the service runs at boot" = enable; "ensure it runs now AND at boot" = enable --now. Verify with `systemctl is-enabled X` and `systemctl is-active X`.' },
  ],
};
const s1b: Slide = {
  title: 'Boot Targets: multi-user vs graphical',
  blocks: [
    { kind: 'title', text: 'systemctl isolate / set-default / get-default' },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' get-default', role: 'op' },
      { text: '      # show what the system boots into', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' set-default', role: 'op' }, { text: ' multi-user.target', role: 'arg' },
      { text: '   # PERSISTENT default boot target', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' isolate', role: 'op' }, { text: ' multi-user.target', role: 'arg' },
      { text: '     # switch RIGHT NOW (like telinit 3)', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Task wording', 'Command'], rows: [
      ['"boot into text mode from now on"', 'systemctl set-default multi-user.target'],
      ['"switch to text mode NOW (no reboot)"', 'systemctl isolate multi-user.target'],
      ['"default boot target is graphical"', 'systemctl set-default graphical.target'],
      ['"check current default"', 'systemctl get-default'],
    ] },
    { kind: 'callout', variant: 'persist', text: '`set-default` writes the /etc/systemd/system/default.target symlink — it survives reboot. `isolate` is runtime-only UNLESS you also set-default. Exam tasks saying "permanently" always mean set-default (or enable).' },
  ],
};

const s2a: Slide = {
  title: 'GRUB2 Kernel Arguments with grubby',
  blocks: [
    { kind: 'title', text: 'The RHEL 10 way: grubby edits the real boot entries' },
    { kind: 'syntax', segments: [
      { text: 'grubby', role: 'cmd' }, { text: ' --update-kernel=ALL', role: 'flag' }, { text: ' --args="systemd.unit=multi-user.target"', role: 'arg' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'grubby', role: 'cmd' }, { text: ' --update-kernel=ALL', role: 'flag' }, { text: ' --remove-args="quiet rhgb"', role: 'arg' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'grubby', role: 'cmd' }, { text: ' --info=ALL', role: 'flag' },
      { text: '              # VERIFY: args="ro crashkernel=... systemd.unit=..."', role: 'comment' },
    ] },
    { kind: 'text', text: 'Kernel args are appended to every boot entry and persist across kernel updates. Common exam asks: force `systemd.unit=multi-user.target` (emergency/text boot), remove `quiet`/`rhgb` to see boot messages, add `iso9660` or custom args.' },
    { kind: 'callout', variant: 'persist', text: 'grubby writes directly into /boot/loader/entries/*.conf (BLS entries) — changes take effect on the NEXT reboot with no grub2-mkconfig needed. Always verify with `grubby --info=ALL | grep args` before moving on.' },
  ],
};
const s2b: Slide = {
  title: 'Alternative: /etc/default/grub + grub2-mkconfig',
  blocks: [
    { kind: 'title', text: 'The classic method (still valid on EX200)' },
    { kind: 'syntax', segments: [
      { text: 'vim', role: 'cmd' }, { text: ' /etc/default/grub', role: 'arg' },
      { text: '   # edit GRUB_CMDLINE_LINUX="... systemd.unit=multi-user.target"', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'grub2-mkconfig', role: 'cmd' }, { text: ' -o /boot/grub2/grub.cfg', role: 'arg' },
      { text: '   # regenerate; on UEFI: -o /boot/grub2/grub.cfg still works via BLS', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Method', 'Files touched', 'Regeneration needed'], rows: [
      ['grubby --update-kernel', '/boot/loader/entries/*.conf', 'none'],
      ['/etc/default/grub + grub2-mkconfig', 'grub env + grub.cfg', 'yes (grub2-mkconfig)'],
    ] },
    { kind: 'callout', variant: 'trap', text: 'Editing /etc/default/grub WITHOUT running `grub2-mkconfig -o /boot/grub2/grub.cfg` changes nothing at boot — the .cfg is what GRUB reads. Either method is accepted on the exam; grubby is faster and cannot be forgotten half-done.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Service lifecycle: start vs enable vs enable --now',
  steps: [
    { cmd: 'systemctl status chronyd', output: '● chronyd.service - NTP client/server\n     Loaded: loaded (/usr/lib/systemd/system/chronyd.service; disabled)\n     Active: inactive (dead)', note: 'disabled AND inactive — a reboot task would need both fixed.' },
    { cmd: 'systemctl start chronyd', output: '(no output — success)', note: 'Running NOW... but "disabled" means it dies at the next reboot. Half the job done.' },
    { cmd: 'systemctl is-enabled chronyd ; systemctl is-active chronyd', output: 'disabled\nactive', note: 'The two-state check. Exam tasks usually demand BOTH states be correct.' },
    { cmd: 'systemctl enable --now chronyd', output: 'Created symlink /etc/systemd/system/multi-user.target.wants/chronyd.service → /usr/lib/systemd/system/chronyd.service.', note: 'enable --now = the one-liner that satisfies both "running" and "enabled".' },
    { cmd: 'systemctl is-enabled chronyd', output: 'enabled', note: 'Now it survives reboots. If asked to PREVENT boot: disable (or mask to forbid even manual starts).' },
  ],
};
const e2: WorkedExample = {
  title: 'Switch the boot target permanently',
  steps: [
    { cmd: 'systemctl get-default', output: 'graphical.target', note: 'Default is graphical on a workstation-style install.' },
    { cmd: 'systemctl set-default multi-user.target', output: 'Removed /etc/systemd/system/default.target.\nCreated symlink /etc/systemd/system/default.target → /usr/lib/systemd/system/multi-user.target.', note: 'set-default rewrites the default.target symlink — persistent.' },
    { cmd: 'systemctl isolate multi-user.target', output: '(system switched to multi-user.target)', note: 'Switch NOW without rebooting — GUI drops, text consoles remain.' },
    { cmd: 'systemctl get-default', output: 'multi-user.target', note: 'Confirms the persistent default. isolate alone would NOT have changed this.' },
  ],
  configTab: { label: 'default.target link', path: '/etc/systemd/system/default.target', content: '→ /usr/lib/systemd/system/multi-user.target\n' },
};
const e3: WorkedExample = {
  title: 'grubby: add & verify kernel args',
  steps: [
    { cmd: 'grubby --info=ALL | grep args', output: 'args="ro crashkernel=1G-4G:256M,4G-64G:320M,64G-:512M resume=/dev/mapper/rhel-swap rd.lvm.lv=rhel/root rd.lvm.lv=rhel/swap"', note: 'Baseline BEFORE changing anything — screenshot-level proof of the "before" state.' },
    { cmd: 'grubby --update-kernel=ALL --args="systemd.unit=multi-user.target"', output: '(kernel args updated persistently across all kernels)', note: 'Appends systemd.unit to every kernel entry. ALL = all installed kernels.' },
    { cmd: 'grubby --update-kernel=ALL --remove-args="quiet rhgb"', output: '(kernel args removed)', note: 'Removing quiet/rhgb makes boot messages visible — frequent companion task.' },
    { cmd: 'grubby --info=ALL | grep args', output: 'args="ro crashkernel=1G-4G:256M,4G-64G:320M,64G-:512M resume=/dev/mapper/rhel-swap rd.lvm.lv=rhel/root rd.lvm.lv=rhel/swap systemd.unit=multi-user.target"', note: 'VERIFY: systemd.unit present, quiet/rhgb gone. Grading looks at exactly this.' },
  ],
  configTab: { label: '/etc/default/grub', path: '/etc/default/grub', content: 'GRUB_TIMEOUT=1\nGRUB_DISTRIBUTOR="$(sed \'s, release .*$,,g\' /etc/system-release)"\nGRUB_CMDLINE_LINUX="crashkernel=1G-4G:256M,4G-64G:320M,64G-:512M resume=/dev/mapper/rhel-swap rd.lvm.lv=rhel/root rd.lvm.lv=rhel/swap systemd.unit=multi-user.target"\n' },
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd8l1',
  prompt: 'The chronyd service is stopped and disabled. Ensure it is running NOW and will start automatically at every boot.',
  hint1: 'Two states matter: active (running now) and enabled (boots). One command does both.',
  hint2: '`systemctl enable --now <svc>` creates the wants symlink AND starts the unit.',
  hint3: 'systemctl enable --now chronyd',
  solution: 'systemctl enable --now chronyd',
  setup: vm => { vm.services['chronyd'] = { enabled: false, active: false, masked: false }; },
  check: vm => {
    const active = svcActive(vm, 'chronyd'), enabled = svcEnabled(vm, 'chronyd');
    if (!active && !enabled) return fail(['chronyd is neither running nor enabled — use systemctl enable --now chronyd.']);
    if (!enabled) return { functionOk: true, persistOk: false, messages: ['chronyd is running but NOT enabled — it will die on reboot. Add: systemctl enable chronyd'] };
    if (!active) return { functionOk: false, persistOk: true, messages: ['chronyd is enabled but not running right now. Add: systemctl start chronyd (or re-run enable --now).'] };
    return ok(['chronyd is active and enabled — survives reboot.']);
  },
};
const lab2: LabExercise = {
  id: 'd8l2',
  prompt: 'A previous admin ran "systemctl start tuned" and left. tuned is running, but will it survive a reboot? Fix the persistence problem WITHOUT stopping the service.',
  hint1: 'Check systemctl is-enabled tuned — running is not the same as enabled.',
  hint2: '`systemctl enable tuned` only adds the boot symlink; the service keeps running.',
  hint3: 'systemctl enable tuned',
  solution: 'systemctl enable tuned',
  setup: vm => { vm.services['tuned'] = { enabled: false, active: true, masked: false }; },
  check: vm => {
    const active = svcActive(vm, 'tuned'), enabled = svcEnabled(vm, 'tuned');
    if (!enabled && !active) return fail(['tuned is neither running nor enabled.']);
    if (!enabled) return { functionOk: true, persistOk: false, messages: ['Still disabled — started-but-not-enabled services are killed by the next reboot. Run: systemctl enable tuned'] };
    return ok(['tuned is enabled — it will come back active after reboot (and is still running now).']);
  },
};
const lab3: LabExercise = {
  id: 'd8l3',
  prompt: 'Make multi-user.target the system\'s persistent default boot target (the server must boot to text mode from now on), and verify with systemctl get-default.',
  hint1: 'Which systemctl verb changes the default.target symlink?',
  hint2: 'systemctl set-default multi-user.target — isolate only changes the CURRENT state.',
  hint3: 'systemctl set-default multi-user.target && systemctl get-default',
  solution: 'systemctl set-default multi-user.target',
  setup: vm => { vm.defaultTarget = 'graphical.target'; },
  check: vm => vm.defaultTarget === 'multi-user.target'
    ? ok(['default.target now points to multi-user.target — boots to text mode.'])
    : fail([`Current default is ${vm.defaultTarget}. Use: systemctl set-default multi-user.target`]),
};
const lab5: LabExercise = {
  id: 'd8l5',
  prompt: 'Persistently add the kernel argument systemd.unit=multi-user.target to ALL installed kernels using grubby, then verify your change with grubby --info=ALL.',
  hint1: 'grubby takes --update-kernel=ALL and --args="..."',
  hint2: 'Always finish with `grubby --info=ALL | grep args` to see the resulting command line.',
  hint3: 'grubby --update-kernel=ALL --args="systemd.unit=multi-user.target"',
  solution: 'grubby --update-kernel=ALL --args="systemd.unit=multi-user.target" && grubby --info=ALL | grep args',
  check: vm => kernelArgsInclude(vm, 'systemd.unit=multi-user.target')
    ? ok(['systemd.unit=multi-user.target is in the kernel command line of all entries.'])
    : fail(['Kernel args do not contain systemd.unit=multi-user.target. Run: grubby --update-kernel=ALL --args="systemd.unit=multi-user.target"']),
};
const lab6: LabExercise = {
  id: 'd8l6',
  prompt: 'Boot messages are hidden because the kernel command line contains "quiet". Remove the quiet argument from all kernels with grubby (verify with grubby --info=ALL).',
  hint1: 'grubby has a dedicated flag for deleting arguments.',
  hint2: 'grubby --update-kernel=ALL --remove-args="quiet"',
  hint3: 'grubby --update-kernel=ALL --remove-args="quiet" && grubby --info=ALL | grep args',
  solution: 'grubby --update-kernel=ALL --remove-args="quiet"',
  setup: vm => { if (!vm.kernelArgs.includes('quiet')) vm.kernelArgs.push('quiet'); },
  check: vm => vm.kernelArgs.some(k => k === 'quiet')
    ? fail(['quiet is still on the kernel command line. Run: grubby --update-kernel=ALL --remove-args="quiet"'])
    : ok(['quiet removed — boot messages will be visible.']),
};
const lab7: LabExercise = {
  id: 'd8l7',
  prompt: 'Do it the classic way: edit /etc/default/grub so GRUB_CMDLINE_LINUX contains systemd.unit=multi-user.target, then regenerate the bootloader config so the change actually takes effect at boot.',
  hint1: 'Open the editor tab (vim /etc/default/grub), add the arg inside GRUB_CMDLINE_LINUX="...", save.',
  hint2: 'Editing the file alone does nothing — GRUB reads grub.cfg, so regenerate it.',
  hint3: 'grub2-mkconfig -o /boot/grub2/grub.cfg',
  solution: 'vim /etc/default/grub   # append systemd.unit=multi-user.target inside GRUB_CMDLINE_LINUX\ngrub2-mkconfig -o /boot/grub2/grub.cfg',
  configFiles: [{ path: '/etc/default/grub', content: 'GRUB_TIMEOUT=1\nGRUB_DISTRIBUTOR="$(sed \'s, release .*$,,g\' /etc/system-release)"\nGRUB_CMDLINE_LINUX="crashkernel=1G-4G:256M,4G-64G:320M,64G-:512M resume=/dev/mapper/rhel-swap rd.lvm.lv=rhel/root rd.lvm.lv=rhel/swap"\n' }],
  check: vm => {
    const cfg = getFile(vm, '/etc/default/grub')?.content ?? '';
    if (!cfg.includes('systemd.unit=multi-user.target')) return fail(['/etc/default/grub does not contain systemd.unit=multi-user.target inside GRUB_CMDLINE_LINUX yet.']);
    if (kernelArgsInclude(vm, 'systemd.unit=multi-user.target')) return ok(['grub.cfg regenerated — kernel args now include systemd.unit=multi-user.target.']);
    return { functionOk: true, persistOk: false, messages: ['File edited, but grub.cfg was never regenerated. Run: grub2-mkconfig -o /boot/grub2/grub.cfg'] };
  },
};

// ---------------- Quiz builders (procedural) ----------------
const SVC_POOL = ['sshd', 'firewalld', 'chronyd', 'tuned', 'crond', 'atd', 'NetworkManager', 'autofs', 'nfs-server'] as const;

const b1: TaskBuilder = (rng: RNG) => {
  const svc = rng.pick(SVC_POOL);
  return {
    id: 'd8q-enable-now',
    title: `Enable and start ${svc}`,
    prompt: `Ensure the ${svc} service is running immediately AND starts automatically on every future boot.`,
    points: 10, domain: 'Operate running systems',
    hints: ['Two states: active (now) and enabled (boot).', `systemctl enable --now ${svc}`],
    solution: `systemctl enable --now ${svc}`,
    setup: vm => { vm.services[svc] = { enabled: false, active: false, masked: false }; },
    check: (pre, post) => {
      const fnOk = svcActive(pre, svc);
      const pOk = svcEnabled(post, svc);
      const msgs: string[] = [];
      if (!fnOk) msgs.push(`${svc} is not running — include --now (or run systemctl start ${svc}).`);
      if (!pOk) msgs.push(`${svc} is not enabled — it will die on reboot.`);
      if (fnOk && pOk) return ok([`${svc} active and enabled.`]);
      return { functionOk: fnOk, persistOk: pOk, messages: msgs };
    },
  };
};
const b2: TaskBuilder = (rng: RNG) => {
  const svc = rng.pick(SVC_POOL);
  return {
    id: 'd8q-start-trap',
    title: `Fix a started-but-not-enabled ${svc}`,
    prompt: `${svc} is currently running, but a teammate warns it "keeps disappearing after maintenance reboots". Make its runtime state persist across reboots without interrupting the service.`,
    points: 10, domain: 'Operate running systems',
    hints: ['Running ≠ enabled. Check systemctl is-enabled.', `systemctl enable ${svc} (no need to restart it)`],
    solution: `systemctl enable ${svc}`,
    setup: vm => { vm.services[svc] = { enabled: false, active: true, masked: false }; },
    check: (pre, post) => {
      const fnOk = svcActive(pre, svc);
      const pOk = svcEnabled(post, svc);
      if (fnOk && pOk) return ok([`${svc} now enabled — survives reboot, still running.`]);
      return { functionOk: fnOk, persistOk: pOk, messages: pOk ? [] : [`${svc} is not enabled; started-but-not-enabled services do not survive reboot. Run: systemctl enable ${svc}`] };
    },
  };
};
const b3: TaskBuilder = (rng: RNG) => {
  const svc = rng.pick(SVC_POOL);
  return {
    id: 'd8q-disable',
    title: `Stop and disable ${svc}`,
    prompt: `Company policy: ${svc} must not run now and must never start at boot. Stop it and remove it from the boot process.`,
    points: 10, domain: 'Operate running systems',
    hints: ['Two steps or one: stop, then disable.', `systemctl disable --now ${svc}`],
    solution: `systemctl disable --now ${svc}`,
    setup: vm => { vm.services[svc] = { enabled: true, active: true, masked: false }; },
    check: (pre, post) => {
      const fnOk = !svcActive(pre, svc);
      const pOk = !svcEnabled(post, svc);
      const msgs: string[] = [];
      if (!fnOk) msgs.push(`${svc} is still running — add --now (or systemctl stop ${svc}).`);
      if (!pOk) msgs.push(`${svc} is still enabled — it would restart at boot.`);
      if (fnOk && pOk) return ok([`${svc} stopped and disabled.`]);
      return { functionOk: fnOk, persistOk: pOk, messages: msgs };
    },
  };
};
const b4: TaskBuilder = (rng: RNG) => {
  const svc = rng.pick(SVC_POOL);
  return {
    id: 'd8q-mask',
    title: `Mask ${svc}`,
    prompt: `Prevent ${svc} from being started by ANY means (boot, manual start, or dependency). It is currently running — neutralize it completely.`,
    points: 10, domain: 'Operate running systems',
    hints: ['disable only affects boot; what blocks manual starts too?', `systemctl mask --now ${svc} (mask symlinks the unit to /dev/null)`],
    solution: `systemctl mask --now ${svc}`,
    setup: vm => { vm.services[svc] = { enabled: true, active: true, masked: false }; },
    check: (pre, post) => {
      const fnOk = !svcActive(pre, svc);
      const pOk = post.services[svc]?.masked === true;
      if (fnOk && pOk) return ok([`${svc} masked — cannot be started at all.`]);
      return { functionOk: fnOk, persistOk: pOk, messages: pOk ? [`${svc} masked but still active — stop it too (--now).`] : [`${svc} is not masked. Run: systemctl mask --now ${svc}`] };
    },
  };
};
const b5: TaskBuilder = (rng: RNG) => {
  return {
    id: 'd8q-set-default',
    title: 'Set the default boot target',
    prompt: 'This server has no GUI and never should boot one. Permanently configure the system to boot into the text-mode multi-user target.',
    points: 10, domain: 'Operate running systems',
    hints: ['"Permanently" = the default.target symlink, not isolate.', 'systemctl set-default multi-user.target'],
    solution: 'systemctl set-default multi-user.target',
    setup: vm => { vm.defaultTarget = 'graphical.target'; },
    check: (pre, post) => {
      const fnOk = pre.defaultTarget === 'multi-user.target';
      const pOk = post.defaultTarget === 'multi-user.target';
      return fnOk && pOk
        ? ok(['Default boot target is multi-user.target.'])
        : { functionOk: fnOk, persistOk: pOk, messages: ['Default target must be multi-user.target in BOTH pre- and post-reboot state. Run: systemctl set-default multi-user.target'] };
    },
  };
};
const b6: TaskBuilder = (rng: RNG) => {
  return {
    id: 'd8q-isolate',
    title: 'Isolate a target right now',
    prompt: `Switch the RUNNING system into ${rng.pick(['multi-user.target', 'rescue.target'])} immediately (no reboot), and leave the default boot target untouched.`,
    points: 10, domain: 'Operate running systems',
    hints: ['isolate changes the current state; set-default changes the symlink.', 'systemctl isolate <target>'],
    solution: 'systemctl isolate multi-user.target',
    check: (pre, post) => {
      const t = pre.defaultTarget;
      const fnOk = t === 'multi-user.target' || t === 'rescue.target';
      const pOk = post.defaultTarget === t;
      return fnOk && pOk
        ? ok([`System isolated into ${t}; default target unchanged.`])
        : { functionOk: fnOk, persistOk: pOk, messages: ['Use systemctl isolate — set-default would also change the boot target, which the task forbids.'] };
    },
  };
};
const b7: TaskBuilder = (rng: RNG) => {
  const arg = rng.pick(['systemd.unit=multi-user.target', 'systemd.unit=rescue.target', 'net.ifnames=0', 'mitigations=off']);
  return {
    id: 'd8q-grubby-add',
    title: 'Add a kernel argument with grubby',
    prompt: `Persistently add the kernel argument "${arg}" to ALL installed kernels. Verify afterwards with grubby --info=ALL.`,
    points: 10, domain: 'Deploy, configure, and maintain systems',
    hints: ['grubby updates BLS boot entries directly — no grub2-mkconfig needed.', `grubby --update-kernel=ALL --args="${arg}"`],
    solution: `grubby --update-kernel=ALL --args="${arg}" && grubby --info=ALL | grep args`,
    check: (pre, post) => {
      const fnOk = kernelArgsInclude(pre, arg);
      const pOk = kernelArgsInclude(post, arg);
      return fnOk && pOk
        ? ok([`Kernel command line contains ${arg} and it persists across reboot.`])
        : { functionOk: fnOk, persistOk: pOk, messages: [`Run: grubby --update-kernel=ALL --args="${arg}" then verify with grubby --info=ALL`] };
    },
  };
};
const b8: TaskBuilder = (rng: RNG) => {
  const arg = rng.pick(['quiet', 'rhgb', 'splash']);
  return {
    id: 'd8q-grubby-remove',
    title: `Remove the ${arg} kernel argument`,
    prompt: `Administrators complain boot messages scroll past invisibly. Remove the "${arg}" argument from every kernel entry so boot output is visible.`,
    points: 10, domain: 'Deploy, configure, and maintain systems',
    hints: ['grubby --remove-args deletes a single named argument.', `grubby --update-kernel=ALL --remove-args="${arg}"`],
    solution: `grubby --update-kernel=ALL --remove-args="${arg}"`,
    setup: vm => { if (!vm.kernelArgs.includes(arg)) vm.kernelArgs.push(arg); },
    check: (pre, post) => {
      const fnOk = !kernelArgsInclude(pre, arg);
      const pOk = !kernelArgsInclude(post, arg);
      return fnOk && pOk
        ? ok([`"${arg}" removed from all kernels — persists across reboot.`])
        : { functionOk: fnOk, persistOk: pOk, messages: [`"${arg}" is still present. Run: grubby --update-kernel=ALL --remove-args="${arg}"`] };
    },
  };
};

const modules: Module[] = [
  {
    id: 'd8m1', title: 'systemctl & Targets',
    slides: [s1a, s1b], examples: [e1, e2],
    labs: [lab1, lab2, lab3],
    warmups: [
      { id: 'd8m1w1', kind: 'chain',
        prompt: 'chronyd is stopped and disabled. In one chain: get it running now AND started at every future boot, then confirm the boot state.',
        tiles: ['systemctl enable --now chronyd', '&&', 'systemctl is-enabled chronyd'],
        answer: ['systemctl enable --now chronyd', '&&', 'systemctl is-enabled chronyd'],
        distractors: ['systemctl start chronyd', 'systemctl restart chronyd', 'systemctl mask chronyd'],
        explain: 'enable --now does both halves: it creates the multi-user.target.wants symlink (boot) and starts the unit (now). is-enabled printing `enabled` proves the reboot-persistent half — start alone is the classic half-done answer.' },
      { id: 'd8m1w2', kind: 'missing',
        prompt: 'Complete the command that makes multi-user.target the PERSISTENT default boot target.',
        broken: 'systemctl [ ___ ] multi-user.target',
        options: ['set-default', 'isolate', 'start', 'switch-root'],
        explain: 'set-default rewrites the /etc/systemd/system/default.target symlink, so the choice survives reboot. isolate switches only the RUNNING system; wording like "from now on" or "permanently" always means set-default.' },
      { id: 'd8m1w3', kind: 'mistake',
        prompt: 'The task: "ensure httpd runs now and at every boot". A learner ran this and moved on. Tap the faulty line.',
        badCmd: 'systemctl start httpd\nsystemctl is-active httpd',
        answerLine: 'systemctl start httpd',
        explain: 'start only fixes the "now" half — the unit stays disabled and dies at the next reboot. `systemctl enable --now httpd` covers both states, which is why is-enabled is the second check every time.' },
      { id: 'd8m1w4', kind: 'build',
        prompt: 'You just edited the sshd configuration file. Build the command that makes the running daemon adopt the new configuration and shows the result.',
        tiles: ['systemctl', 'restart', 'sshd', '&&', 'systemctl status sshd'],
        answer: ['systemctl', 'restart', 'sshd', '&&', 'systemctl status sshd'],
        distractors: ['enable', 'mask', 'reboot'],
        explain: 'Daemons read their config at start, so a restart is what applies edits. enable and mask change boot policy, not the running process — and status is the quick verify that the service came back up.' },
    ],
  },
  {
    id: 'd8m2', title: 'GRUB Kernel Arguments',
    slides: [s2a, s2b], examples: [e3],
    labs: [lab5, lab6, lab7],
    warmups: [
      { id: 'd8m2w1', kind: 'chain',
        prompt: 'Persistently add the kernel argument systemd.unit=multi-user.target to ALL kernels with grubby, then verify the resulting command line.',
        tiles: ['grubby --update-kernel=ALL', '--args="systemd.unit=multi-user.target"', '&&', 'grubby --info=ALL', '| grep args'],
        answer: ['grubby --update-kernel=ALL', '--args="systemd.unit=multi-user.target"', '&&', 'grubby --info=ALL', '| grep args'],
        distractors: ['grub2-mkconfig -o /boot/grub2/grub.cfg', '--remove-args="quiet"', '--update-kernel=0'],
        explain: 'grubby writes directly into the /boot/loader/entries/*.conf BLS files, so no grub2-mkconfig is needed. `grubby --info=ALL | grep args` prints the resulting kernel command line — exactly what the grader inspects.' },
      { id: 'd8m2w2', kind: 'missing',
        prompt: 'Complete the grubby command that deletes the quiet argument from every kernel entry.',
        broken: 'grubby --update-kernel=ALL --remove-args=[ ___ ]',
        options: ['"quiet"', 'quiet', '-quiet', '--args="quiet"'],
        explain: '--remove-args takes the plain argument name in quotes: --remove-args="quiet". Prefixing it with dashes (-quiet, --quiet) names a flag of grubby itself and matches nothing on the kernel command line.' },
      { id: 'd8m2w3', kind: 'mistake',
        prompt: 'A learner edited /etc/default/grub to add an argument and rebooted — nothing changed at boot. Tap the faulty line: the step that was trusted to do the work.',
        badCmd: 'vim /etc/default/grub\nsystemctl reboot',
        answerLine: 'systemctl reboot',
        explain: 'Editing /etc/default/grub changes only the template — GRUB boots from /boot/grub2/grub.cfg, which was never regenerated. The missing step is `grub2-mkconfig -o /boot/grub2/grub.cfg`, or skip both files and use grubby directly.' },
      { id: 'd8m2w4', kind: 'build',
        prompt: 'The GUI must drop RIGHT NOW, without rebooting and without touching the default boot target. Build the command.',
        tiles: ['systemctl', 'isolate', 'multi-user.target'],
        answer: ['systemctl', 'isolate', 'multi-user.target'],
        distractors: ['set-default', 'reboot', 'get-default'],
        explain: 'isolate stops the current target\'s units and starts the requested one immediately, leaving default.target untouched. set-default would also change what future boots use — forbidden when the task says "right now only".' },
    ],
  },
];

export const day08: Day = {
  day: 8,
  title: 'Systemd Services, Boot Targets & Bootloader Modification',
  domains: ['Operate running systems', 'Deploy, configure, and maintain systems'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6, b7, b8],
  quizCount: 8,
};
