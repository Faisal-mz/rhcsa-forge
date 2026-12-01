// Day 11 — Firewall Security with firewalld
import type { Day, Module, Slide, WorkedExample, LabExercise, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  ok, fail, partially, fwPermanent, fwRuntime, fileMatches,
} from '../../engine/grading';

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'firewalld Zones: Default, Active & Queries',
  blocks: [
    { kind: 'title', text: 'What it is & why EX200 tests it' },
    { kind: 'text', text: 'firewalld groups traffic trust rules into ZONES. A zone holds SERVICES (named groups like http, ssh) and PORTS (raw port/proto pairs). Every EX200 firewall task is: "which zone? what rule? runtime or permanent?" Query commands first, then change.' },
    { kind: 'syntax', segments: [
      { text: 'firewall-cmd', role: 'cmd' }, { text: ' --get-default-zone', role: 'flag' },
      { text: '   # zone new interfaces land in', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'firewall-cmd', role: 'cmd' }, { text: ' --get-active-zones', role: 'flag' },
      { text: '       # zones bound to interfaces/sources RIGHT NOW', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'firewall-cmd', role: 'cmd' }, { text: ' --list-all', role: 'flag' },
      { text: '                  # dump one zone: services, ports, rich rules', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'firewall-cmd', role: 'cmd' }, { text: ' --zone=', role: 'flag' }, { text: 'internal', role: 'arg' },
      { text: ' --list-all', role: 'flag' }, { text: '  # inspect a NON-default zone', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'firewall-cmd', role: 'cmd' }, { text: ' --set-default-zone=', role: 'flag' }, { text: 'work', role: 'arg' },
      { text: '  # change default (also permanent in real firewalld)', role: 'comment' },
    ] },
    { kind: 'table', headers: ['Zone', 'Trust level', 'Typical use'], rows: [
      ['drop / block', 'lowest', 'drop everything (no reply) / reject with reply'],
      ['public', 'default on RHEL', 'untrusted networks — only ssh by default'],
      ['home / internal', 'medium-high', 'LAN — ssh, mdns, samba-client allowed'],
      ['work', 'medium', 'office LAN — ssh + dhcpv6-client'],
      ['trusted', 'highest', 'accept everything'],
    ] },
    { kind: 'callout', variant: 'tip', text: 'Always start firewall tasks with queries: `firewall-cmd --get-default-zone`, `--get-active-zones`, then `--list-all`. The task text usually tells you WHICH zone — if it does, target it with --zone=NAME; if it does not, use the default zone.' },
  ],
};
const s1b: Slide = {
  title: 'Services vs Raw Ports',
  blocks: [
    { kind: 'title', text: 'Adding and removing access' },
    { kind: 'syntax', segments: [
      { text: 'firewall-cmd', role: 'cmd' }, { text: ' --add-service=', role: 'flag' }, { text: 'http', role: 'arg' },
      { text: '   # named service = port group + helpers', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'firewall-cmd', role: 'cmd' }, { text: ' --add-port=', role: 'flag' }, { text: '8080/tcp', role: 'arg' },
      { text: '     # raw port — ALWAYS protocol PORT/proto', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'firewall-cmd', role: 'cmd' }, { text: ' --remove-service=', role: 'flag' }, { text: 'http', role: 'arg' },
      { text: ' # remove; --remove-port=PORT/proto likewise', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'firewall-cmd', role: 'cmd' }, { text: ' --get-services', role: 'flag' },
      { text: '        # list every known service name', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'Ports must be written as PORT/PROTOCOL: `--add-port=8080/tcp` NOT `--add-port=8080`. A bare number fails with INVALID_PORT. Same for --remove-port.' },
    { kind: 'callout', variant: 'persist', text: 'A service name only works if a definition exists in /usr/lib/firewalld/services/*.xml (or you created one). `--add-service=webapp` fails INVALID_SERVICE — use `--add-port=PORT/tcp` for anything custom.' },
  ],
};

const s2a: Slide = {
  title: 'Runtime vs Permanent: The #1 Reboot Trap',
  blocks: [
    { kind: 'title', text: 'Two configurations, one command' },
    { kind: 'text', text: 'firewalld keeps TWO rule sets: the RUNTIME config (live now, in memory) and the PERMANENT config (on-disk, loaded at boot). Without --permanent, your rule dies at reboot and the grader marks the task failed.' },
    { kind: 'syntax', segments: [
      { text: 'firewall-cmd', role: 'cmd' }, { text: ' --permanent', role: 'flag' }, { text: ' --add-service=http', role: 'flag' },
      { text: '  # 1. write to permanent config', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'firewall-cmd', role: 'cmd' }, { text: ' --reload', role: 'flag' },
      { text: '                            # 2. load permanent into runtime (no dropped connections)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'firewall-cmd', role: 'cmd' }, { text: ' --list-all', role: 'flag' },
      { text: '                           # 3. VERIFY the rule now shows live', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'THE core trap: rules added WITHOUT --permanent vanish on reboot. Rules added WITH --permanent do not take effect until you `--reload`. The exam-safe pattern is always the 3-step pair: --permanent → --reload → --list-all to verify.' },
    { kind: 'table', headers: ['Flag', 'Writes to', 'Survives reboot?', 'Live now?'], rows: [
      ['(no flag)', 'runtime only', 'NO', 'yes'],
      ['--permanent', 'permanent config', 'yes', 'NO — needs --reload'],
      ['--permanent + --reload', 'both', 'yes', 'yes ✓'],
    ] },
    { kind: 'callout', variant: 'tip', text: 'Reverse rescue: `firewall-cmd --runtime-to-permanent` saves every runtime-only rule you already made into the permanent config — a legit fix if you forgot --permanent earlier.' },
  ],
};
const s2b: Slide = {
  title: 'Rich Rules',
  blocks: [
    { kind: 'title', text: 'Fine-grained rules in one line' },
    { kind: 'syntax', segments: [
      { text: "firewall-cmd --add-rich-rule='", role: 'cmd' },
      { text: 'rule family=ipv4 source address=', role: 'plain' }, { text: '172.25.250.0/24', role: 'arg' },
      { text: ' port port=', role: 'plain' }, { text: '8080', role: 'arg' },
      { text: ' protocol=tcp accept', role: 'plain' }, { text: "'", role: 'cmd' },
    ] },
    { kind: 'text', text: 'Anatomy: `family=ipv4` (or ipv6) → `source address=X` (CIDR or single IP) → `port port=N protocol=tcp|udp` → verdict `accept` | `reject` | `drop`. Every rich rule also obeys the runtime/permanent rule: pair --permanent with --reload.' },
    { kind: 'syntax', segments: [
      { text: 'firewall-cmd', role: 'cmd' }, { text: ' --list-all', role: 'flag' },
      { text: '   # rich rules appear at the bottom as: rule family="ipv4" ...', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'persist', text: 'Copy the rich-rule grammar verbatim from the task — order matters (family → source → port → verdict). Quote the whole rule in single quotes so the shell passes it as ONE argument. Verify with --list-all (shows under "rich rules:").' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Open http in the default zone — permanently',
  steps: [
    { cmd: 'firewall-cmd --get-default-zone', output: 'public', note: 'Confirm the default zone first — tasks that do not name a zone mean this one.' },
    { cmd: 'firewall-cmd --permanent --add-service=http', output: 'success', note: '--permanent writes to the on-disk config ONLY. Runtime does not change yet.' },
    { cmd: 'firewall-cmd --reload', output: 'success', note: 'Reload drops permanent config into the runtime — the rule is live now and survives reboot.' },
    { cmd: 'firewall-cmd --list-all', output: 'public (active)\n  services: ssh http\n  ports: \n  rich rules: ', note: 'Verification: http is listed under services. Skip --reload and --list-all would NOT show it.' },
  ],
};
const e2: WorkedExample = {
  title: 'Rich rule: allow a subnet to one port',
  steps: [
    { cmd: "firewall-cmd --permanent --add-rich-rule='rule family=ipv4 source address=172.25.250.0/24 port port=8080 protocol=tcp accept'", output: 'success', note: 'family → source → port → protocol → verdict, all quoted as one argument.' },
    { cmd: 'firewall-cmd --reload', output: 'success', note: 'Without the reload the rule would sit inactive until the next boot.' },
    { cmd: 'firewall-cmd --list-all', output: 'public (active)\n  services: ssh\n  ports: \n  rich rules: \n\trule family="ipv4" source address="172.25.250.0/24" port port="8080" protocol="tcp" accept', note: 'The rule echoes back with quotes around values — that is the normal display format.' },
    { cmd: 'firewall-cmd --remove-service=cockpit --permanent && firewall-cmd --reload', output: 'success\nsuccess', note: 'Removal follows the same --permanent + --reload pattern; combine flags freely.' },
  ],
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd11l1',
  prompt: 'Allow the http service in the DEFAULT zone so that it is active NOW and survives a reboot. Verify with --list-all before submitting.',
  hint1: 'One flag makes it permanent; another command makes it live. You need both.',
  hint2: 'firewall-cmd --permanent --add-service=http, then firewall-cmd --reload.',
  hint3: 'firewall-cmd --permanent --add-service=http && firewall-cmd --reload',
  solution: 'firewall-cmd --permanent --add-service=http && firewall-cmd --reload',
  check: vm => {
    const perm = fwPermanent(vm, 'service', 'http');
    const run = fwRuntime(vm, 'service', 'http');
    if (perm && run) return ok(['http present in permanent AND runtime config of the default zone — reboot-safe.']);
    if (run && !perm) return partially(['http is live but only RUNTIME — it will vanish on reboot. Redo with --permanent and then --reload.']);
    if (perm && !run) return { functionOk: false, persistOk: true, messages: ['http is in the permanent config but NOT loaded — run firewall-cmd --reload to activate it now.'] };
    return fail(['http is not open at all. Check the default zone with firewall-cmd --get-default-zone and add the service there.']);
  },
};
const lab2: LabExercise = {
  id: 'd11l2',
  prompt: 'A custom web app listens on TCP port 8080. Allow that port permanently in the default zone, make it active immediately, and confirm both with firewall-cmd --list-all.',
  hint1: 'There is no "webapp" service — use a raw port with its protocol.',
  hint2: 'firewall-cmd --permanent --add-port=8080/tcp (protocol REQUIRED), then --reload.',
  hint3: 'firewall-cmd --permanent --add-port=8080/tcp && firewall-cmd --reload && firewall-cmd --list-all',
  solution: 'firewall-cmd --permanent --add-port=8080/tcp && firewall-cmd --reload',
  check: vm => {
    const perm = fwPermanent(vm, 'port', '8080/tcp');
    const run = fwRuntime(vm, 'port', '8080/tcp');
    if (perm && run) return ok(['8080/tcp allowed permanently and live.']);
    if (run && !perm) return partially(['Port open at runtime only — pair --permanent with --reload or it dies on reboot.']);
    if (perm && !run) return { functionOk: false, persistOk: true, messages: ['Saved permanently but not loaded — run firewall-cmd --reload.'] };
    return fail(['8080/tcp is not open. Did you include the /tcp part?']);
  },
};
const lab3: LabExercise = {
  id: 'd11l3',
  prompt: 'An NFS server must be reachable through the INTERNAL zone: add the nfs service to the internal zone permanently, reload, and verify with firewall-cmd --zone=internal --list-all.',
  hint1: 'When the task names a zone, pass it with --zone=NAME on EVERY firewall-cmd call.',
  hint2: 'firewall-cmd --zone=internal --permanent --add-service=nfs && firewall-cmd --reload',
  hint3: 'firewall-cmd --zone=internal --permanent --add-service=nfs && firewall-cmd --reload && firewall-cmd --zone=internal --list-all',
  solution: 'firewall-cmd --zone=internal --permanent --add-service=nfs && firewall-cmd --reload',
  check: vm => {
    const perm = fwPermanent(vm, 'service', 'nfs', 'internal');
    const run = fwRuntime(vm, 'service', 'nfs', 'internal');
    if (perm && run) return ok(['nfs allowed in the internal zone permanently and live.']);
    if (run && !perm) return partially(['nfs is live in internal but only runtime — add --permanent and reload.']);
    if (perm && !run) return { functionOk: false, persistOk: true, messages: ['Permanent config has nfs in internal — run firewall-cmd --reload to apply now.'] };
    return fail(['nfs is not in the internal zone. Use --zone=internal with --add-service=nfs.']);
  },
};
const lab4: LabExercise = {
  id: 'd11l4',
  prompt: 'A previous admin opened port 9090/tcp at RUNTIME only. Without closing it, make the same rule permanent and reload so it survives reboot.',
  hint1: 'Adding --permanent separately does not disturb the runtime rule.',
  hint2: 'Re-apply the identical rule with --permanent, then --reload (which re-syncs runtime from permanent).',
  hint3: 'firewall-cmd --permanent --add-port=9090/tcp && firewall-cmd --reload',
  solution: 'firewall-cmd --permanent --add-port=9090/tcp && firewall-cmd --reload',
  setup: vm => { vm.firewall.runtimeZones.public.ports.push('9090/tcp'); },
  check: vm => {
    const perm = fwPermanent(vm, 'port', '9090/tcp');
    const run = fwRuntime(vm, 'port', '9090/tcp');
    if (perm && run) return ok(['9090/tcp is now in the permanent config and still live.']);
    if (run && !perm) return partially(['Still runtime-only — you must write it with --permanent and reload.']);
    return fail(['9090/tcp is not open (runtime rule was even lost). Re-add it with --permanent --add-port=9090/tcp and --reload.']);
  },
};
const lab5: LabExercise = {
  id: 'd11l5',
  prompt: "Write a rich rule (permanently, then reload) that ACCEPTS TCP port 8080 only from the 192.168.122.0/24 network in the default zone.",
  hint1: 'The grammar order: rule family=ipv4 source address=NET port port=N protocol=tcp accept.',
  hint2: "Quote the whole rule: firewall-cmd --permanent --add-rich-rule='...'.",
  hint3: "firewall-cmd --permanent --add-rich-rule='rule family=ipv4 source address=192.168.122.0/24 port port=8080 protocol=tcp accept' && firewall-cmd --reload",
  solution: "firewall-cmd --permanent --add-rich-rule='rule family=ipv4 source address=192.168.122.0/24 port port=8080 protocol=tcp accept' && firewall-cmd --reload",
  check: vm => {
    const inZone = (z: { richRules: string[] }) => z.richRules.some(r => r.includes('192.168.122.0/24') && r.includes('8080') && r.toLowerCase().includes('accept'));
    const perm = inZone(vm.firewall.zones[vm.firewall.defaultZone] ?? { richRules: [] });
    const run = inZone(vm.firewall.runtimeZones[vm.firewall.defaultZone] ?? { richRules: [] });
    if (perm && run) return ok(['Rich rule present in permanent and runtime config.']);
    if (run && !perm) return partially(['Rich rule live but runtime-only — repeat the exact rule with --permanent and reload.']);
    if (perm && !run) return { functionOk: false, persistOk: true, messages: ['Rule saved permanently — run firewall-cmd --reload to activate it now.'] };
    return fail(['No matching rich rule found. Keep order: family=ipv4 source address=... port port=... protocol=tcp accept.']);
  },
};
const lab6: LabExercise = {
  id: 'd11l6',
  prompt: 'Tighten the default zone: the cockpit service was opened permanently — close it permanently (and live) so it never comes back after reboot.',
  hint1: 'Removal mirrors addition: --permanent --remove-service=cockpit.',
  hint2: 'Then reload so the runtime config stops allowing it too.',
  hint3: 'firewall-cmd --permanent --remove-service=cockpit && firewall-cmd --reload',
  solution: 'firewall-cmd --permanent --remove-service=cockpit && firewall-cmd --reload',
  setup: vm => { vm.firewall.zones.public.services.push('cockpit'); vm.firewall.runtimeZones.public.services.push('cockpit'); },
  check: vm => {
    const perm = fwPermanent(vm, 'service', 'cockpit');
    const run = fwRuntime(vm, 'service', 'cockpit');
    if (!perm && !run) return ok(['cockpit removed from permanent and runtime config.']);
    if (perm && !run) return partially(['cockpit is still live (reload was skipped or failed) — run firewall-cmd --reload.']);
    return fail(['cockpit is still allowed — did you use --remove-service=cockpit with --permanent and then --reload?']);
  },
};

// ---------------- Quiz builders ----------------
const b1: TaskBuilder = () => ({
  id: 'd11q-http',
  title: 'Open the http service permanently',
  prompt: 'The default zone must allow the http service so the rule is live NOW and survives a reboot. Verify with --list-all.',
  points: 10, domain: 'Security',
  hints: ['Pair --permanent with --reload.', 'firewall-cmd --permanent --add-service=http && firewall-cmd --reload'],
  solution: 'firewall-cmd --permanent --add-service=http && firewall-cmd --reload',
  check: (pre, post) => {
    const run = fwRuntime(pre, 'service', 'http');
    const perm = fwPermanent(post, 'service', 'http') && fwRuntime(post, 'service', 'http');
    if (run && perm) return ok(['http open, permanent, and reload-verified.']);
    if (run && !perm) return partially(['Live but not permanent — reboot would close it.']);
    if (!run && perm) return { functionOk: false, persistOk: true, messages: ['Permanent config has http but runtime does not — run firewall-cmd --reload.'] };
    return fail(['http is not open. Check firewall-cmd --get-default-zone, then --permanent --add-service=http and --reload.']);
  },
});

const b2: TaskBuilder = (rng: RNG) => {
  const port = rng.port();
  return {
    id: 'd11q-port',
    title: `Allow TCP port ${port} permanently`,
    prompt: `A custom service listens on TCP port ${port}. Open it in the default zone permanently and make it active immediately — the grader reboots to verify.`,
    points: 10, domain: 'Security',
    hints: ['No named service exists for this — use a raw port WITH its protocol.', `firewall-cmd --permanent --add-port=${port}/tcp, then --reload.`],
    solution: `firewall-cmd --permanent --add-port=${port}/tcp && firewall-cmd --reload`,
    check: (pre, post) => {
      const run = fwRuntime(pre, 'port', `${port}/tcp`);
      const perm = fwPermanent(post, 'port', `${port}/tcp`) && fwRuntime(post, 'port', `${port}/tcp`);
      if (run && perm) return ok([`${port}/tcp open, permanent, and live.`]);
      if (run && !perm) return partially([`Live but runtime-only — ${port}/tcp would vanish on reboot.`]);
      if (!run && perm) return { functionOk: false, persistOk: true, messages: ['Rule is permanent but not loaded — run firewall-cmd --reload.'] };
      return fail([`${port}/tcp is not open. Remember the protocol: --add-port=${port}/tcp.`]);
    },
  };
};

const b3: TaskBuilder = (rng: RNG) => {
  const zone = rng.pick(['home', 'work', 'internal']);
  return {
    id: 'd11q-defaultzone',
    title: 'Change the default zone',
    prompt: `Set the system default firewall zone to ${zone} (it must still be the default after a reboot). Check the current default first with --get-default-zone.`,
    points: 10, domain: 'Security',
    hints: ['One command changes the default zone.', `firewall-cmd --set-default-zone=${zone}`],
    solution: `firewall-cmd --set-default-zone=${zone}`,
    check: (pre, post) => {
      const before = pre.firewall.defaultZone === zone;
      const after = post.firewall.defaultZone === zone;
      if (before && after) return ok([`Default zone is ${zone} and survives reboot.`]);
      if (before && !after) return fail([`Default zone changed but did not survive the reboot — use --set-default-zone=${zone}.`]);
      return fail([`Default zone is ${pre.firewall.defaultZone}, not ${zone}. Run firewall-cmd --set-default-zone=${zone}.`]);
    },
  };
};

const b4: TaskBuilder = (rng: RNG) => {
  const svc = rng.pick(['ftp', 'cockpit', 'telnet', 'pop3']);
  return {
    id: 'd11q-remove',
    title: `Close the ${svc} service permanently`,
    prompt: `Someone permanently opened the ${svc} service in the default zone. Close it so it is blocked NOW and stays blocked after reboot.`,
    points: 10, domain: 'Security',
    hints: ['Removal mirrors addition: --remove-service with the same flags.', 'firewall-cmd --permanent --remove-service=' + svc + ', then --reload.'],
    solution: `firewall-cmd --permanent --remove-service=${svc} && firewall-cmd --reload`,
    setup: vm => { vm.firewall.zones.public.services.push(svc); vm.firewall.runtimeZones.public.services.push(svc); },
    check: (pre, post) => {
      const gone = !fwRuntime(pre, 'service', svc) && !fwPermanent(pre, 'service', svc);
      const stillGone = !fwPermanent(post, 'service', svc) && !fwRuntime(post, 'service', svc);
      if (gone && stillGone) return ok([`${svc} removed from both configs.`]);
      if (!gone) return fail([`${svc} is still open right now — use --permanent --remove-service=${svc} and --reload.`]);
      return fail([`${svc} came back after reboot — the permanent config still allowed it. Remove it with --permanent first.`]);
    },
  };
};

const b5: TaskBuilder = (rng: RNG) => {
  const zone = rng.pick(['home', 'internal', 'work']);
  const svc = rng.pick(['nfs', 'samba', 'ftp', 'dns']);
  return {
    id: 'd11q-zone',
    title: `Allow ${svc} in the ${zone} zone`,
    prompt: `Permanently allow the ${svc} service in the ${zone} zone (not the default!) and make it active now. Verify with --zone=${zone} --list-all.`,
    points: 10, domain: 'Security',
    hints: ['Pass the zone on every call: --zone=' + zone + '.', `firewall-cmd --zone=${zone} --permanent --add-service=${svc} && firewall-cmd --reload`],
    solution: `firewall-cmd --zone=${zone} --permanent --add-service=${svc} && firewall-cmd --reload`,
    check: (pre, post) => {
      const run = fwRuntime(pre, 'service', svc, zone);
      const perm = fwPermanent(post, 'service', svc, zone) && fwRuntime(post, 'service', svc, zone);
      if (run && perm) return ok([`${svc} allowed in ${zone} permanently and live.`]);
      if (run && !perm) return partially([`${svc} is live in ${zone} but runtime-only — redo with --permanent.`]);
      if (!run && perm) return { functionOk: false, persistOk: true, messages: [`Permanent rule saved in ${zone} — run firewall-cmd --reload to activate now.`] };
      return fail([`${svc} is not in the ${zone} zone. Use --zone=${zone} with --add-service=${svc}.`]);
    },
  };
};

const b6: TaskBuilder = (rng: RNG) => {
  const subnet = rng.subnet();
  const port = rng.port();
  const hasRule = (z: { richRules: string[] }) => z.richRules.some(r => r.includes(subnet) && r.includes(String(port)) && r.toLowerCase().includes('accept'));
  return {
    id: 'd11q-rich',
    title: 'Rich rule: subnet-limited port access',
    prompt: `Permanently allow TCP port ${port} ONLY from the ${subnet} network in the default zone using a RICH RULE, then reload. The grader reboots to verify.`,
    points: 10, domain: 'Security',
    hints: ['Grammar order: rule family=ipv4 source address=NET port port=N protocol=tcp accept.', `Quote the whole rule: --add-rich-rule='...' and pair with --reload.`],
    solution: `firewall-cmd --permanent --add-rich-rule='rule family=ipv4 source address=${subnet} port port=${port} protocol=tcp accept' && firewall-cmd --reload`,
    check: (pre, post) => {
      const run = hasRule(pre.firewall.runtimeZones[pre.firewall.defaultZone] ?? { richRules: [] });
      const perm = hasRule(post.firewall.zones[post.firewall.defaultZone] ?? { richRules: [] }) && hasRule(post.firewall.runtimeZones[post.firewall.defaultZone] ?? { richRules: [] });
      if (run && perm) return ok(['Rich rule present in permanent and runtime config.']);
      if (run && !perm) return partially(['Rich rule is runtime-only — write it again with --permanent and reload.']);
      if (!run && perm) return { functionOk: false, persistOk: true, messages: ['Rich rule is permanent but not active — run firewall-cmd --reload.'] };
      return fail([`No rich rule allowing ${subnet} to ${port}/tcp. Keep the grammar order: family → source → port → protocol → accept.`]);
    },
  };
};

const modules: Module[] = [
  { id: 'd11m1', title: 'Zones & Services/Ports', slides: [s1a, s1b], examples: [e1], labs: [lab1, lab2, lab3],
    warmups: [
      {
        id: 'd11m1w1', kind: 'build',
        prompt: 'Build the command that dumps everything currently allowed in the INTERNAL zone (services, ports, rich rules).',
        tiles: ['firewall-cmd', '--zone=internal', '--list-all'],
        answer: ['firewall-cmd', '--zone=internal', '--list-all'],
        distractors: ['--default-zone=internal', '--get-zones=internal', '--info=internal', '--zone internal'],
        explain: 'When a task names a zone, pass it with `--zone=NAME` on every firewall-cmd call; `--list-all` then prints that zone\'s services, ports and rich rules. Omitting --zone would show the default zone instead.',
      },
      {
        id: 'd11m1w2', kind: 'missing',
        prompt: 'A custom web app listens on TCP port 8080. Complete the command so firewalld accepts the port.',
        broken: 'firewall-cmd --add-port=[ ___ ]',
        options: ['8080/tcp', '8080', 'tcp/8080', '8080:tcp', '8080/udp'],
        explain: 'Raw ports MUST be written PORT/PROTOCOL: `8080/tcp`. A bare `8080` fails with INVALID_PORT — the protocol is part of the value, not a separate flag.',
      },
      {
        id: 'd11m1w3', kind: 'mistake',
        prompt: 'Task: open the custom app listening on TCP 8080. Both lines ran in order — tap the one that FAILED the task.',
        badCmd: 'firewall-cmd --add-service=webapp\nfirewall-cmd --add-port=8080/tcp',
        answerLine: 'firewall-cmd --add-service=webapp',
        explain: '`--add-service` only accepts names defined in /usr/lib/firewalld/services/*.xml — "webapp" is not one, so it errors with INVALID_SERVICE. Anything custom must use `--add-port=8080/tcp`.',
      },
      {
        id: 'd11m1w4', kind: 'chain',
        prompt: 'In ONE line: check which zone is the default, then change the default zone to work, then confirm what is active now.',
        tiles: ['firewall-cmd', '--get-default-zone', '&&', 'firewall-cmd', '--set-default-zone=work', '&&', 'firewall-cmd', '--get-active-zones'],
        answer: ['firewall-cmd', '--get-default-zone', '&&', 'firewall-cmd', '--set-default-zone=work', '&&', 'firewall-cmd', '--get-active-zones'],
        distractors: ['--default-zone=work', '--set-work', '--list-all-zones', ';'],
        explain: 'Query FIRST (`--get-default-zone`), then change with `--set-default-zone=work`. `--get-active-zones` afterwards shows which zones are bound to interfaces right now.',
      },
    ] },
  { id: 'd11m2', title: 'Runtime vs Permanent + Rich Rules', slides: [s2a, s2b], examples: [e2], labs: [lab4, lab5, lab6],
    warmups: [
      {
        id: 'd11m2w1', kind: 'missing',
        prompt: 'The grader reboots the machine to check the rule. Complete the command so the http rule survives that reboot.',
        broken: 'firewall-cmd [ ___ ] --add-service=http',
        options: ['--permanent', '--runtime', '--now', '--boot', '--live'],
        explain: '`--permanent` writes the rule to the on-disk config that firewalld loads at boot. Without it the rule lives only in runtime memory and dies at reboot — and you still need `--reload` to activate it now.',
      },
      {
        id: 'd11m2w2', kind: 'mistake',
        prompt: 'Task: allow http so it is active NOW and survives reboot. Both lines ran in order — tap the one that doomed the reboot check.',
        badCmd: 'firewall-cmd --add-service=http\nfirewall-cmd --reload',
        answerLine: 'firewall-cmd --add-service=http',
        explain: 'Without `--permanent` the rule is runtime-only: it works now but vanishes at reboot, so the grader\'s reboot check fails. The exam-safe pattern is `--permanent --add-service=http` followed by `--reload`.',
      },
      {
        id: 'd11m2w3', kind: 'chain',
        prompt: 'In ONE line: permanently allow TCP port 9090 in the default zone, make it live immediately, and verify the whole zone.',
        tiles: ['firewall-cmd', '--permanent', '--add-port=9090/tcp', '&&', 'firewall-cmd', '--reload', '&&', 'firewall-cmd', '--list-all'],
        answer: ['firewall-cmd', '--permanent', '--add-port=9090/tcp', '&&', 'firewall-cmd', '--reload', '&&', 'firewall-cmd', '--list-all'],
        distractors: ['--add-port=9090', '--runtime', '--list-services', ';'],
        explain: 'The 3-step exam pattern: `--permanent` writes to disk, `--reload` loads it into runtime (no dropped connections), `--list-all` proves both. Skipping --reload leaves the permanent rule inactive until reboot.',
      },
      {
        id: 'd11m2w4', kind: 'build',
        prompt: 'You already opened several ports at RUNTIME but forgot --permanent. Build the command that saves every runtime rule into the permanent config.',
        tiles: ['firewall-cmd', '--runtime-to-permanent'],
        answer: ['firewall-cmd', '--runtime-to-permanent'],
        distractors: ['--permanent-to-runtime', '--reload', '--panic-on', '--complete-reload'],
        explain: '`--runtime-to-permanent` copies the live runtime config into the permanent config — a legitimate rescue when you made rules without --permanent. Re-adding each rule by hand also works but is slower.',
      },
    ] },
];

export const day11: Day = {
  day: 11,
  title: 'Firewall Security with firewalld',
  domains: ['Security'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6],
  quizCount: 8,
};
void fileMatches;
