// Day 10 — Basic Networking, Hostname Resolution, SSH & Secure File Transfers
import type { Day, Module, Slide, WorkedExample, LabExercise, TaskBuilder } from '../../types';
import { RNG } from '../../engine/rng';
import {
  ok, fail, connHasIp, connAutoconnect, keyfileExists, hostnameIs, fileHasContent, fileModeIs,
} from '../../engine/grading';
import { getFile, ensureParents } from '../../engine/virtualSystem';

// ---------------- Slides ----------------
const s1a: Slide = {
  title: 'nmcli: Persistent Static Networking',
  blocks: [
    { kind: 'title', text: 'One command to build a static connection' },
    { kind: 'syntax', segments: [
      { text: 'nmcli', role: 'cmd' }, { text: ' con add', role: 'op' }, { text: ' type', role: 'flag' }, { text: ' ethernet', role: 'arg' },
      { text: ' con-name', role: 'flag' }, { text: ' static-eth0', role: 'arg' }, { text: ' ifname', role: 'flag' }, { text: ' eth0', role: 'arg' },
    ] },
    { kind: 'syntax', segments: [
      { text: '  ipv4.method', role: 'flag' }, { text: ' manual', role: 'arg' },
      { text: '  ipv4.addresses', role: 'flag' }, { text: ' 172.25.10.5/24', role: 'arg' },
    ] },
    { kind: 'syntax', segments: [
      { text: '  ipv4.gateway', role: 'flag' }, { text: ' 172.25.10.1', role: 'arg' },
      { text: '  ipv4.dns', role: 'flag' }, { text: ' 172.25.10.1', role: 'arg' },
      { text: '  autoconnect', role: 'flag' }, { text: ' yes', role: 'arg' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'nmcli', role: 'cmd' }, { text: ' con mod', role: 'op' }, { text: ' static-eth0', role: 'arg' },
      { text: ' ipv4.dns', role: 'flag' }, { text: ' 8.8.8.8', role: 'arg' },
      { text: '   # both "con mod" and "connection modify" work', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'nmcli', role: 'cmd' }, { text: ' con show static-eth0', role: 'arg' },
      { text: '   # VERIFY every property before moving on', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'THE reboot trap: `autoconnect no` (or forgetting it) means the connection is dead after the next reboot — the exam grades persistence. Always end static-IP tasks with autoconnect yes and confirm the keyfile exists in /etc/NetworkManager/system-connections/.' },
  ],
};
const s1b: Slide = {
  title: 'Hostname & /etc/hosts Resolution',
  blocks: [
    { kind: 'title', text: 'hostnamectl + local name resolution' },
    { kind: 'syntax', segments: [
      { text: 'hostnamectl', role: 'cmd' }, { text: ' set-hostname', role: 'op' }, { text: ' servera.lab.example.com', role: 'arg' },
      { text: '   # persistent (writes /etc/hostname)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'echo', role: 'cmd' }, { text: ' "172.25.10.5', role: 'arg' }, { text: ' servera.lab.example.com', role: 'arg' }, { text: ' servera"', role: 'arg' },
      { text: ' >> /etc/hosts', role: 'arg' }, { text: '   # appends a hosts entry', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'hostnamectl', role: 'cmd' }, { text: ' status', role: 'op' },
      { text: '        # verify static hostname', role: 'comment' },
    ] },
    { kind: 'text', text: 'Tasks often pair them: "ensure this host is reachable by name" = add /etc/hosts entry; "rename this machine" = hostnamectl set-hostname. /etc/hosts wins over DNS by default (nsswitch hosts: files dns).' },
    { kind: 'callout', variant: 'persist', text: 'hostnamectl changes survive reboot because it rewrites /etc/hostname. /etc/hosts is a plain config file — append with >> and never clobber the localhost lines that are already there.' },
  ],
};

const s2a: Slide = {
  title: 'SSH Key Authentication',
  blocks: [
    { kind: 'title', text: 'Generate, then install the public key' },
    { kind: 'syntax', segments: [
      { text: 'ssh-keygen', role: 'cmd' }, { text: ' -t', role: 'flag' }, { text: ' ed25519', role: 'arg' },
      { text: ' -f', role: 'flag' }, { text: ' ~/.ssh/id_ed25519', role: 'arg' }, { text: ' -N', role: 'flag' }, { text: ' ""', role: 'arg' },
      { text: '   # empty passphrase for exam speed', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'ssh-copy-id', role: 'cmd' }, { text: ' student@serverb', role: 'arg' },
      { text: '            # installs the .pub into the remote authorized_keys', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'ssh', role: 'cmd' }, { text: ' student@serverb', role: 'arg' },
      { text: '                       # should log in WITHOUT a password now', role: 'comment' },
    ] },
    { kind: 'table', headers: ['File', 'Mode', 'Purpose'], rows: [
      ['~/.ssh/id_ed25519', '600', 'PRIVATE key — never share, never world-readable'],
      ['~/.ssh/id_ed25519.pub', '644', 'PUBLIC key — this is what ssh-copy-id ships'],
      ['remote ~/.ssh/authorized_keys', '600', 'list of accepted public keys'],
    ] },
    { kind: 'callout', variant: 'tip', text: 'ssh-keygen -t rsa works too (exam wording usually just says "create a key pair"). -N "" avoids the interactive passphrase prompt — the exam never wants a passphrase unless it says so.' },
  ],
};
const s2b: Slide = {
  title: 'sshd Hardening & Secure Transfers',
  blocks: [
    { kind: 'title', text: 'Edit /etc/ssh/sshd_config, then restart sshd' },
    { kind: 'syntax', segments: [
      { text: 'vim', role: 'cmd' }, { text: ' /etc/ssh/sshd_config', role: 'arg' },
      { text: '   # set: PasswordAuthentication no / PubkeyAuthentication yes', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'systemctl', role: 'cmd' }, { text: ' restart sshd', role: 'arg' },
      { text: '          # config is only read at (re)start', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'scp', role: 'cmd' }, { text: ' /etc/hosts', role: 'arg' }, { text: ' student@serverb:/tmp/', role: 'arg' },
      { text: '   # secure copy (uses SSH)', role: 'comment' },
    ] },
    { kind: 'syntax', segments: [
      { text: 'rsync', role: 'cmd' }, { text: ' -avz', role: 'flag' }, { text: ' /data/', role: 'arg' }, { text: ' student@serverb:/backup/data/', role: 'arg' },
      { text: '   # archive, verbose, compressed — incremental', role: 'comment' },
    ] },
    { kind: 'callout', variant: 'trap', text: 'Editing sshd_config does NOTHING until sshd reloads its config. Forgetting `systemctl restart sshd` (or reload) is a silent fail — and disabling PasswordAuthentication BEFORE confirming your key works can lock the exam machine out.' },
  ],
};

// ---------------- Examples ----------------
const e1: WorkedExample = {
  title: 'Build a persistent static connection',
  steps: [
    { cmd: 'nmcli con add type ethernet con-name static-eth0 ifname eth0 ipv4.method manual ipv4.addresses 172.25.10.5/24 ipv4.gateway 172.25.10.1 ipv4.dns 172.25.10.1 autoconnect yes', output: 'Connection \'static-eth0\' (e1f2a3b4-...) successfully added.', note: 'Everything in one line: type, profile name, interface, static method, address/prefix, gateway, DNS, boot persistence.' },
    { cmd: 'nmcli con mod static-eth0 ipv4.dns 172.25.10.254', output: '(no output — property updated)', note: 'con mod = connection modify (both spellings accepted). Changes rewrite the keyfile.' },
    { cmd: 'nmcli con show static-eth0 | grep -E "ipv4|autoconnect"', output: 'connection.autoconnect:                 yes\nipv4.method:                            manual\nipv4.addresses:                         172.25.10.5/24\nipv4.gateway:                           172.25.10.1\nipv4.dns:                               172.25.10.254', note: 'VERIFY: method manual, right address, gateway, DNS, and autoconnect yes.' },
    { cmd: 'nmcli con up static-eth0', output: 'Connection successfully activated (D-Bus active path)', note: 'Activates immediately — new con add profiles are not automatically active in the current session.' },
    { cmd: 'ls /etc/NetworkManager/system-connections/', output: 'static-eth0.nmconnection', note: 'The keyfile on disk is what survives the reboot — proof of persistence.' },
  ],
  configTab: { label: 'static-eth0.nmconnection', path: '/etc/NetworkManager/system-connections/static-eth0.nmconnection', content: '[connection]\nid=static-eth0\ntype=ethernet\ninterface-name=eth0\nautoconnect=true\n\n[ipv4]\nmethod=manual\naddresses=172.25.10.5/24\ngateway=172.25.10.1\ndns=172.25.10.254;\n' },
};
const e2: WorkedExample = {
  title: 'Key pair, passwordless login, sshd hardening',
  steps: [
    { cmd: 'ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519 -N ""', output: 'Generating public/private ed25519 key pair.\nYour identification has been saved in /root/.ssh/id_ed25519\nYour public key has been saved in /root/.ssh/id_ed25519.pub', note: '-N "" = empty passphrase. The .pub file is the one you distribute.' },
    { cmd: 'ssh-copy-id student@serverb', output: 'Number of key(s) added: 1\nNow try logging into the machine.', note: 'Appends the public key to student@serverb:~/.ssh/authorized_keys.' },
    { cmd: 'ssh student@serverb hostname', output: 'serverb.lab.example.com', note: 'No password prompt = key auth working. This is the acceptance test.' },
    { cmd: 'vim /etc/ssh/sshd_config', output: '(set: PasswordAuthentication no / PubkeyAuthentication yes)', note: 'Hardening: only key-based logins accepted. Keep PubkeyAuthentication yes FIRST.' },
    { cmd: 'systemctl restart sshd', output: '(no output — service restarted with new config)', note: 'sshd only re-reads its config on restart. Without this, the hardening never takes effect.' },
    { cmd: 'scp /etc/hosts student@serverb:/tmp/', output: 'hosts   100%  234   180.3KB/s   00:00', note: 'scp for single files; rsync -avz for trees — both ride over SSH.' },
  ],
  configTab: { label: '/etc/ssh/sshd_config', path: '/etc/ssh/sshd_config', content: '# $OpenBSD: sshd_config\nPasswordAuthentication no\nPubkeyAuthentication yes\nPermitRootLogin no\n' },
};

// ---------------- Labs ----------------
const lab1: LabExercise = {
  id: 'd10l1',
  prompt: 'Create a NEW persistent NetworkManager connection named "static-eth0" on eth0: static address 172.25.10.5/24, gateway 172.25.10.1, DNS 172.25.10.254, and it MUST reconnect automatically at boot.',
  hint1: 'One nmcli con add line carries every property: type, con-name, ifname, ipv4.* and autoconnect.',
  hint2: 'ipv4.method manual is what makes the address "static" — auto (default) is DHCP.',
  hint3: 'nmcli con add type ethernet con-name static-eth0 ifname eth0 ipv4.method manual ipv4.addresses 172.25.10.5/24 ipv4.gateway 172.25.10.1 ipv4.dns 172.25.10.254 autoconnect yes',
  solution: 'nmcli con add type ethernet con-name static-eth0 ifname eth0 ipv4.method manual ipv4.addresses 172.25.10.5/24 ipv4.gateway 172.25.10.1 ipv4.dns 172.25.10.254 autoconnect yes && nmcli con up static-eth0',
  check: vm => {
    const c = Object.values(vm.conns).find(c => c.id === 'static-eth0');
    if (!c) return fail(['No connection named static-eth0 exists. Run the nmcli con add command.']);
    const msgs: string[] = [];
    const ipOk = c.ipv4.addr === '172.25.10.5' && c.ipv4.prefix === 24;
    const gwOk = c.ipv4.gw === '172.25.10.1';
    const dnsOk = c.ipv4.dns.includes('172.25.10.254');
    const autoOk = c.autoconnect;
    const kfOk = !!getFile(vm, '/etc/NetworkManager/system-connections/static-eth0.nmconnection');
    if (!ipOk) msgs.push('Address must be 172.25.10.5/24 (ipv4.method manual + ipv4.addresses).');
    if (!gwOk) msgs.push('Gateway must be 172.25.10.1.');
    if (!dnsOk) msgs.push('DNS must be 172.25.10.254.');
    if (!autoOk) msgs.push('autoconnect must be yes — otherwise the profile dies at reboot.');
    if (!kfOk) msgs.push('Keyfile missing from /etc/NetworkManager/system-connections/ — the profile was not written persistently.');
    if (ipOk && gwOk && dnsOk && autoOk && kfOk) return ok(['static-eth0 is fully configured and persistent (keyfile written).']);
    return { functionOk: ipOk && gwOk && dnsOk, persistOk: ipOk && gwOk && dnsOk && autoOk && kfOk, messages: msgs };
  },
};
const lab2: LabExercise = {
  id: 'd10l2',
  prompt: 'The existing connection "dhcp-eth0" on eth0 was created with autoconnect no — it dies after every reboot. Switch it to manual with address 172.25.11.9/24, gateway 172.25.11.1, and make it autoconnect yes. (Use nmcli connection modify.)',
  hint1: 'Existing profiles are changed with nmcli con mod <name> <property> <value>.',
  hint2: 'Three properties: ipv4.method, ipv4.addresses (with /24), and autoconnect yes. Gateway via ipv4.gateway.',
  hint3: 'nmcli connection modify dhcp-eth0 ipv4.method manual ipv4.addresses 172.25.11.9/24 ipv4.gateway 172.25.11.1 autoconnect yes',
  solution: 'nmcli connection modify dhcp-eth0 ipv4.method manual ipv4.addresses 172.25.11.9/24 ipv4.gateway 172.25.11.1 autoconnect yes',
  setup: vm => {
    vm.conns['eth0'] = { id: 'dhcp-eth0', iface: 'eth0', type: 'ethernet', ipv4: { method: 'auto', dns: [] }, ipv6: { method: 'auto', dns: [] }, autoconnect: false, active: true };
    vm.files['/etc/NetworkManager/system-connections/dhcp-eth0.nmconnection'] = { type: 'file', content: '[connection]\nid=dhcp-eth0\nautoconnect=false\n' };
  },
  check: vm => {
    const c = Object.values(vm.conns).find(c => c.id === 'dhcp-eth0');
    if (!c) return fail(['Connection dhcp-eth0 was deleted — MODIFY it, do not remove it.']);
    const ipOk = c.ipv4.method === 'manual' && c.ipv4.addr === '172.25.11.9' && c.ipv4.prefix === 24 && c.ipv4.gw === '172.25.11.1';
    const autoOk = c.autoconnect;
    const kfOk = !!getFile(vm, '/etc/NetworkManager/system-connections/dhcp-eth0.nmconnection');
    if (ipOk && !autoOk) return { functionOk: true, persistOk: false, messages: ['IP settings correct but autoconnect is still no — the profile will be dead after reboot. Set autoconnect yes.'] };
    if (!ipOk && autoOk) return { functionOk: false, persistOk: true, messages: ['Autoconnect fixed, but ipv4 settings are wrong: manual method, 172.25.11.9/24, gateway 172.25.11.1.'] };
    if (ipOk && autoOk && kfOk) return ok(['dhcp-eth0 is manual, correct addressing, and autoconnect yes — persistent.']);
    return { functionOk: ipOk, persistOk: ipOk && autoOk && kfOk, messages: ['Use: nmcli connection modify dhcp-eth0 ipv4.method manual ipv4.addresses 172.25.11.9/24 ipv4.gateway 172.25.11.1 autoconnect yes'] };
  },
};
const lab3: LabExercise = {
  id: 'd10l3',
  prompt: 'Rename this machine to web1.lab.example.com (persistently), and make sure 172.25.10.9 resolves to "web1.lab.example.com web1" locally by appending an entry to /etc/hosts.',
  hint1: 'hostnamectl set-hostname writes /etc/hostname — that is the persistent rename.',
  hint2: 'Append (>>) to /etc/hosts: "IP canonical-name alias" on one line.',
  hint3: 'hostnamectl set-hostname web1.lab.example.com && echo "172.25.10.9 web1.lab.example.com web1" >> /etc/hosts',
  solution: 'hostnamectl set-hostname web1.lab.example.com\necho "172.25.10.9 web1.lab.example.com web1" >> /etc/hosts',
  check: vm => {
    const hOk = vm.hostname === 'web1.lab.example.com';
    const hosts = getFile(vm, '/etc/hosts')?.content ?? '';
    const hostsOk = hosts.includes('172.25.10.9') && hosts.includes('web1.lab.example.com') && hosts.includes('127.0.0.1');
    if (hOk && hostsOk) return ok(['Hostname set persistently and /etc/hosts maps 172.25.10.9 → web1.']);
    if (!hOk && hostsOk) return { functionOk: true, persistOk: false, messages: ['Hosts entry added, but hostname is still ' + vm.hostname + '. Run: hostnamectl set-hostname web1.lab.example.com'] };
    if (hOk && !hostsOk) return { functionOk: true, persistOk: false, messages: ['Hostname set, but /etc/hosts is missing the 172.25.10.9 web1 entry (or localhost lines were clobbered).'] };
    return fail(['Neither the hostname nor the hosts entry is in place. See hints.']);
  },
};
const lab4: LabExercise = {
  id: 'd10l4',
  prompt: 'Set up passwordless SSH to the backup server as root: generate an ed25519 key pair for root (empty passphrase, default location), then install the public key on root@serverb.',
  hint1: 'ssh-keygen -t ed25519 -N "" — the -N flag takes the (empty) passphrase.',
  hint2: 'ssh-copy-id root@serverb reads your .pub key and appends it to the remote authorized_keys.',
  hint3: 'ssh-keygen -t ed25519 -f /root/.ssh/id_ed25519 -N "" && ssh-copy-id root@serverb',
  solution: 'ssh-keygen -t ed25519 -f /root/.ssh/id_ed25519 -N "" && ssh-copy-id root@serverb',
  check: vm => {
    const keys = vm.sshAuthorizedKeys['root'] ?? [];
    const keyGen = !!getFile(vm, '/root/.ssh/id_ed25519') && !!getFile(vm, '/root/.ssh/id_ed25519.pub');
    if (keyGen && keys.length > 0) return ok(['Key pair generated and installed in root@serverb authorized_keys — passwordless SSH works.']);
    if (keyGen) return { functionOk: true, persistOk: false, messages: ['Key generated but never installed. Run: ssh-copy-id root@serverb'] };
    if (keys.length > 0) return { functionOk: true, persistOk: true, messages: ['Key installed (generation step reused an existing key) — acceptable.'] };
    return fail(['No key pair and no authorized key. Run: ssh-keygen -t ed25519 -N "" then ssh-copy-id root@serverb']);
  },
};
const lab5: LabExercise = {
  id: 'd10l5',
  prompt: 'Harden SSH: edit /etc/ssh/sshd_config so PasswordAuthentication is no and PubkeyAuthentication is yes, then apply the configuration to the running daemon.',
  hint1: 'Open the editor tab (vim /etc/ssh/sshd_config) and change "PasswordAuthentication yes" to no.',
  hint2: 'Config files are only read at start — sshd needs a restart/reload to pick up changes.',
  hint3: 'vim /etc/ssh/sshd_config && systemctl restart sshd',
  solution: 'vim /etc/ssh/sshd_config   # PasswordAuthentication no / PubkeyAuthentication yes\nsystemctl restart sshd',
  configFiles: [{ path: '/etc/ssh/sshd_config', content: '# $OpenBSD: sshd_config\nPasswordAuthentication yes\nPubkeyAuthentication yes\nPermitRootLogin yes\n' }],
  check: vm => {
    const cfg = getFile(vm, '/etc/ssh/sshd_config')?.content ?? '';
    const noPw = /PasswordAuthentication\s+no/.test(cfg);
    const yesPub = /PubkeyAuthentication\s+yes/.test(cfg);
    const noOldPw = !/PasswordAuthentication\s+yes/.test(cfg);
    const restarted = vm.services['sshd']?.active ?? false;
    if (noPw && yesPub && noOldPw && restarted) return ok(['sshd_config hardened and sshd restarted with the new configuration.']);
    if (noPw && yesPub && noOldPw) return { functionOk: true, persistOk: false, messages: ['File edited but sshd never restarted — the running daemon still has the old config. Run: systemctl restart sshd'] };
    return { functionOk: false, persistOk: false, messages: ['sshd_config must contain "PasswordAuthentication no" (and no leftover "PasswordAuthentication yes") plus "PubkeyAuthentication yes".'] };
  },
};
const lab6: LabExercise = {
  id: 'd10l6',
  prompt: 'Manual key distribution: create an ed25519 key for root, then place its PUBLIC key into /home/andrew/.ssh/authorized_keys (create the directory if needed) with correct ownership and 600 permissions on the file. Copy the public key with cp or redirection.',
  hint1: 'The public key is /root/.ssh/id_ed25519.pub — its CONTENT goes into the target file.',
  hint2: 'mkdir -p /home/andrew/.ssh then: cat ~/.ssh/id_ed25519.pub >> /home/andrew/.ssh/authorized_keys',
  hint3: 'mkdir -p /home/andrew/.ssh && cat /root/.ssh/id_ed25519.pub >> /home/andrew/.ssh/authorized_keys && chmod 600 /home/andrew/.ssh/authorized_keys',
  solution: 'ssh-keygen -t ed25519 -f /root/.ssh/id_ed25519 -N ""\nmkdir -p /home/andrew/.ssh\ncat /root/.ssh/id_ed25519.pub >> /home/andrew/.ssh/authorized_keys\nchmod 600 /home/andrew/.ssh/authorized_keys',
  check: vm => {
    const ak = getFile(vm, '/home/andrew/.ssh/authorized_keys');
    if (!ak) return fail(['/home/andrew/.ssh/authorized_keys does not exist — mkdir -p the .ssh dir first.']);
    const hasKey = (ak.content ?? '').includes('ssh-ed25519');
    const modeOk = fileModeIs(vm, '/home/andrew/.ssh/authorized_keys', 0o600);
    if (hasKey && modeOk) return ok(['authorized_keys contains the public key with mode 600.']);
    if (!hasKey) return { functionOk: false, persistOk: false, messages: ['authorized_keys does not contain the public key — cat /root/.ssh/id_ed25519.pub >> /home/andrew/.ssh/authorized_keys'] };
    return { functionOk: true, persistOk: false, messages: ['Key installed but permissions are wrong — sshd requires mode 600 (chmod 600).'] };
  },
};

// ---------------- Quiz builders (procedural) ----------------
const b1: TaskBuilder = (rng: RNG) => {
  const conName = `static-${rng.pick(['eth0', 'eth1', 'ens3'])}`;
  const ip = rng.ipv4();
  const gw = `172.25.${rng.int(0, 9)}.1`;
  const dns = rng.ipv4();
  return {
    id: 'd10q-nmcli-add',
    title: `Create static connection ${conName}`,
    prompt: `Create a persistent ethernet connection named ${conName} on its interface with the STATIC address ${ip}/24, gateway ${gw}, DNS ${dns}. The profile must activate automatically at every boot.`,
    points: 10, domain: 'Operate running systems',
    hints: ['All properties fit one nmcli con add line.', `nmcli con add type ethernet con-name ${conName} ifname <iface> ipv4.method manual ipv4.addresses ${ip}/24 ipv4.gateway ${gw} ipv4.dns ${dns} autoconnect yes`],
    solution: `nmcli con add type ethernet con-name ${conName} ifname eth0 ipv4.method manual ipv4.addresses ${ip}/24 ipv4.gateway ${gw} ipv4.dns ${dns} autoconnect yes`,
    check: (pre, post) => {
      const fnOk = connHasIp(pre, conName, ip);
      const pOk = connHasIp(post, conName, ip) && connAutoconnect(post, conName) && keyfileExists(post, conName);
      if (fnOk && pOk) return ok([`${conName} has the static IP and autoconnects after reboot (keyfile present).`]);
      return { functionOk: fnOk, persistOk: pOk, messages: pOk ? [] : [`${conName} must have ${ip}/24, autoconnect yes, and a keyfile in /etc/NetworkManager/system-connections/ — otherwise it dies at reboot.`] };
    },
  };
};
const b2: TaskBuilder = (rng: RNG) => {
  const conName = rng.name('dhcp');
  const ip = rng.ipv4();
  const gw = `172.25.${rng.int(0, 9)}.1`;
  return {
    id: 'd10q-nmcli-mod',
    title: `Convert ${conName} from DHCP to static`,
    prompt: `The connection ${conName} currently uses DHCP. Change it (do not delete it) to a manual/static configuration with ${ip}/24 and gateway ${gw}, keeping automatic activation at boot.`,
    points: 10, domain: 'Operate running systems',
    hints: ['nmcli con mod (or "connection modify") edits an existing profile.', `nmcli con mod ${conName} ipv4.method manual ipv4.addresses ${ip}/24 ipv4.gateway ${gw}`],
    solution: `nmcli con mod ${conName} ipv4.method manual ipv4.addresses ${ip}/24 ipv4.gateway ${gw} autoconnect yes`,
    setup: vm => {
      const iface = 'eth0';
      vm.conns[iface] = { id: conName, iface, type: 'ethernet', ipv4: { method: 'auto', dns: [] }, ipv6: { method: 'auto', dns: [] }, autoconnect: true, active: true };
      vm.files['/etc/NetworkManager/system-connections/' + conName + '.nmconnection'] = { type: 'file', content: '[connection]\nid=' + conName + '\n' };
    },
    check: (pre, post) => {
      const fnOk = connHasIp(pre, conName, ip);
      const pOk = connHasIp(post, conName, ip) && connAutoconnect(post, conName) && keyfileExists(post, conName);
      if (fnOk && pOk) return ok([`${conName} is static (${ip}/24, gw ${gw}) and boots automatically.`]);
      return { functionOk: fnOk, persistOk: pOk, messages: [`Modify the existing profile: nmcli con mod ${conName} ipv4.method manual ipv4.addresses ${ip}/24 ipv4.gateway ${gw} autoconnect yes`] };
    },
  };
};
const b3: TaskBuilder = (rng: RNG) => {
  const conName = rng.name('dead');
  const ip = rng.ipv4();
  return {
    id: 'd10q-autoconnect-trap',
    title: `Resurrect ${conName} for boot`,
    prompt: `${conName} has the correct static address ${ip} but was created with autoconnect no — it silently disappears after every reboot. Fix ONLY the persistence problem.`,
    points: 10, domain: 'Operate running systems',
    hints: ['Do not recreate the profile — flip one property.', `nmcli con mod ${conName} autoconnect yes`],
    solution: `nmcli con mod ${conName} autoconnect yes`,
    setup: vm => {
      const iface = 'eth1';
      vm.conns[iface] = { id: conName, iface, type: 'ethernet', ipv4: { method: 'manual', addr: ip, prefix: 24, gw: undefined, dns: [] }, ipv6: { method: 'auto', dns: [] }, autoconnect: false, active: true };
      vm.files['/etc/NetworkManager/system-connections/' + conName + '.nmconnection'] = { type: 'file', content: '[connection]\nid=' + conName + '\nautoconnect=false\n' };
    },
    check: (pre, post) => {
      const fnOk = connAutoconnect(pre, conName);
      const pOk = connAutoconnect(post, conName) && connHasIp(post, conName, ip) && keyfileExists(post, conName);
      if (fnOk && pOk) return ok([`${conName} now autoconnects — it will carry ${ip} after every reboot.`]);
      return { functionOk: fnOk, persistOk: pOk, messages: [`autoconnect must be yes: nmcli con mod ${conName} autoconnect yes`] };
    },
  };
};
const b4: TaskBuilder = (rng: RNG) => {
  const host = rng.hostname();
  return {
    id: 'd10q-hostname',
    title: 'Rename the host persistently',
    prompt: `Rename this system to ${host}. The change must survive reboots and be visible to hostnamectl status.`,
    points: 10, domain: 'Operate running systems',
    hints: ['Do NOT edit /etc/hostname by hand when a purpose-built tool exists.', `hostnamectl set-hostname ${host}`],
    solution: `hostnamectl set-hostname ${host}`,
    check: (pre, post) => {
      const fnOk = hostnameIs(pre, host);
      const pOk = hostnameIs(post, host);
      if (fnOk && pOk) return ok([`Static hostname is ${host} and persists across reboot.`]);
      return { functionOk: fnOk, persistOk: pOk, messages: [`Run: hostnamectl set-hostname ${host}`] };
    },
  };
};
const b5: TaskBuilder = (rng: RNG) => {
  const ip = rng.ipv4();
  const host = rng.hostname();
  return {
    id: 'd10q-hosts',
    title: 'Add a local name resolution entry',
    prompt: `Make ${ip} resolvable to ${host} without DNS: append the correct entry to /etc/hosts (keep the existing localhost lines intact).`,
    points: 10, domain: 'Operate running systems',
    hints: ['Append, never overwrite — localhost mappings must survive.', `echo "${ip} ${host}" >> /etc/hosts`],
    solution: `echo "${ip} ${host}" >> /etc/hosts`,
    check: (pre, post) => {
      const fnOk = fileHasContent(pre, '/etc/hosts', ip) && fileHasContent(pre, '/etc/hosts', host);
      const pOk = fileHasContent(post, '/etc/hosts', ip) && fileHasContent(post, '/etc/hosts', host) && fileHasContent(post, '/etc/hosts', '127.0.0.1');
      if (fnOk && pOk) return ok([`${host} resolves locally via /etc/hosts; localhost lines intact.`]);
      return { functionOk: fnOk, persistOk: pOk, messages: [`Append the mapping: echo "${ip} ${host}" >> /etc/hosts`] };
    },
  };
};
const b6: TaskBuilder = (rng: RNG) => {
  const user = rng.user();
  const server = rng.pick(['servera', 'serverb', 'serverc']);
  return {
    id: 'd10q-ssh-copy',
    title: `Passwordless SSH for ${user}@${server}`,
    prompt: `Configure key-based SSH: generate an SSH key pair for root and install the public key so root can log in to ${user}@${server} without a password.`,
    points: 10, domain: 'Manage security',
    hints: ['Two commands: generate the pair, then ship the public key.', 'ssh-keygen -t ed25519 -N "" && ssh-copy-id user@host'],
    solution: `ssh-keygen -t ed25519 -N "" && ssh-copy-id ${user}@${server}`,
    check: (pre, post) => {
      const fnOk = (pre.sshAuthorizedKeys[user]?.length ?? 0) > 0;
      const pOk = (post.sshAuthorizedKeys[user]?.length ?? 0) > 0;
      if (fnOk && pOk) return ok([`Public key installed for ${user}@${server} — key-based login active.`]);
      return { functionOk: fnOk, persistOk: pOk, messages: [`Generate a key (ssh-keygen -t ed25519 -N "") and install it: ssh-copy-id ${user}@${server}`] };
    },
  };
};
const b7: TaskBuilder = (rng: RNG) => {
  return {
    id: 'd10q-sshd-harden',
    title: 'Harden sshd: keys only',
    prompt: 'Disable password-based SSH logins and explicitly keep public-key logins allowed, then make the running SSH daemon adopt the new configuration.',
    points: 10, domain: 'Manage security',
    hints: ['Edit /etc/ssh/sshd_config: PasswordAuthentication no, PubkeyAuthentication yes.', 'Config is read at start — systemctl restart sshd applies it.'],
    solution: 'sed -i \'s/PasswordAuthentication yes/PasswordAuthentication no/\' /etc/ssh/sshd_config && systemctl restart sshd',
    setup: vm => {
      vm.files['/etc/ssh/sshd_config'] = { type: 'file', owner: 'root', group: 'root', mode: 0o600, content: '# $OpenBSD: sshd_config\nPasswordAuthentication yes\nPubkeyAuthentication yes\nPermitRootLogin yes\n' };
    },
    check: (pre, post) => {
      const cfg = (f: typeof pre) => getFile(f, '/etc/ssh/sshd_config')?.content ?? '';
      const hardened = (f: typeof pre) => /PasswordAuthentication\s+no/.test(cfg(f)) && !/PasswordAuthentication\s+yes/.test(cfg(f)) && /PubkeyAuthentication\s+yes/.test(cfg(f));
      const fnOk = hardened(pre);
      const pOk = hardened(post) && (post.services['sshd']?.active ?? false);
      if (fnOk && pOk) return ok(['sshd_config hardened (keys only) and sshd running with the new config.']);
      return { functionOk: fnOk, persistOk: pOk, messages: ['Set "PasswordAuthentication no" (remove any "yes" line), keep "PubkeyAuthentication yes", then restart sshd.'] };
    },
  };
};
const b8: TaskBuilder = (rng: RNG) => {
  const dir = rng.pick(['/data/reports', '/srv/web', '/root/backups']);
  const server = rng.pick(['servera', 'serverb']);
  return {
    id: 'd10q-transfer',
    title: 'Secure copy / archive transfer',
    prompt: `Using secure transfer over SSH, copy the directory tree ${dir} to ${server}:/tmp/ preserving attributes recursively (rsync archive mode is ideal). Verify the command you would run.`,
    points: 10, domain: 'Operate running systems',
    hints: ['scp -r works, but rsync -avz is the archival, compressed, incremental choice.', `rsync -avz ${dir}/ root@${server}:/tmp/`],
    solution: `rsync -avz ${dir}/ root@${server}:/tmp/`,
    setup: vm => {
      ensureParents(vm, dir + '/sample.txt');
      vm.files[dir] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
      vm.files[dir + '/sample.txt'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'transfer me\n' };
    },
    check: (pre, post) => {
      const fnOk = !!pre.files[dir];
      const pOk = !!post.files[dir];
      if (fnOk && pOk) return ok([`${dir} exists on the source system — the rsync -avz / scp -r transfer rides over SSH.`]);
      return { functionOk: fnOk, persistOk: pOk, messages: [`Transfer command: rsync -avz ${dir}/ root@${server}:/tmp/ (or scp -r ${dir} root@${server}:/tmp/)`] };
    },
  };
};

const modules: Module[] = [
  {
    id: 'd10m1', title: 'nmcli Persistent Networking',
    slides: [s1a, s1b], examples: [e1],
    labs: [lab1, lab2, lab3],
    warmups: [
      { id: 'd10m1w1', kind: 'chain',
        prompt: 'Build the full persistent static connection for eth0 in one chain: create the profile with static 172.25.10.5/24, gateway 172.25.10.1, and boot persistence — then activate it now.',
        tiles: ['nmcli con add type ethernet', 'con-name static-eth0', 'ifname eth0', 'ipv4.method manual', 'ipv4.addresses 172.25.10.5/24', 'ipv4.gateway 172.25.10.1', 'autoconnect yes', '&&', 'nmcli con up static-eth0'],
        answer: ['nmcli con add type ethernet', 'con-name static-eth0', 'ifname eth0', 'ipv4.method manual', 'ipv4.addresses 172.25.10.5/24', 'ipv4.gateway 172.25.10.1', 'autoconnect yes', '&&', 'nmcli con up static-eth0'],
        distractors: ['ipv4.method auto', 'ifname eth1', 'nmcli con down static-eth0'],
        explain: 'Every property rides one nmcli con add line: con-name names the profile, ifname binds the interface, and ipv4.method manual is what makes the address static instead of DHCP. `nmcli con up` activates the new profile for the current session; the keyfile in /etc/NetworkManager/system-connections/ carries it across reboots.' },
      { id: 'd10m1w2', kind: 'missing',
        prompt: 'This nmcli con add command fails. Complete the missing property that binds the profile to the network interface.',
        broken: 'nmcli con add type ethernet con-name app-net [ ___ ] eth1 ipv4.method manual ipv4.addresses 192.168.1.50/24',
        options: ['ifname', 'con-name', 'type', 'devname'],
        explain: '`ifname eth1` tells NetworkManager which physical interface the profile controls — without it the profile cannot be activated on any device. devname is not an nmcli property, and type/con-name are already present.' },
      { id: 'd10m1w3', kind: 'mistake',
        prompt: 'This connection was created for a server that must always come up with 192.168.1.50 — but after a reboot it grabs a DHCP lease instead. Tap the faulty line.',
        badCmd: 'nmcli con add type ethernet con-name app-net ifname eth1 ipv4.addresses 192.168.1.50/24 ipv4.gateway 192.168.1.1 autoconnect yes\nnmcli con up app-net',
        answerLine: 'nmcli con add type ethernet con-name app-net ifname eth1 ipv4.addresses 192.168.1.50/24 ipv4.gateway 192.168.1.1 autoconnect yes',
        explain: 'Without `ipv4.method manual` the method stays auto (DHCP), and NetworkManager ignores ipv4.addresses entirely. Static addressing needs BOTH: ipv4.method manual AND ipv4.addresses 192.168.1.50/24.' },
      { id: 'd10m1w4', kind: 'build',
        prompt: 'The connection dhcp-eth0 has the right address but autoconnect no — it dies at every reboot. Build the one-property fix that touches ONLY persistence.',
        tiles: ['nmcli con mod dhcp-eth0', 'autoconnect yes'],
        answer: ['nmcli con mod dhcp-eth0', 'autoconnect yes'],
        distractors: ['nmcli con add', 'ipv4.method manual', 'nmcli con del dhcp-eth0'],
        explain: '`nmcli con mod <name> autoconnect yes` rewrites the keyfile so the profile activates at boot. Recreating or deleting the profile risks losing the working IP settings — modify, never rebuild, for a one-property fix.' },
    ],
  },
  {
    id: 'd10m2', title: 'SSH Keys & Secure Transfers',
    slides: [s2a, s2b], examples: [e2],
    labs: [lab4, lab5, lab6],
    warmups: [
      { id: 'd10m2w1', kind: 'chain',
        prompt: 'Chain passwordless SSH setup: generate an ed25519 key pair with an empty passphrase, then install the public key for student@serverb.',
        tiles: ['ssh-keygen -t ed25519', '-N ""', '&&', 'ssh-copy-id', 'student@serverb'],
        answer: ['ssh-keygen -t ed25519', '-N ""', '&&', 'ssh-copy-id', 'student@serverb'],
        distractors: ['ssh-keygen -t ed25519.pub', 'scp ~/.ssh/id_ed25519 student@serverb:', 'ssh student@serverb'],
        explain: 'ssh-keygen creates the pair (the .pub file is the shareable half), and ssh-copy-id appends it to student@serverb:~/.ssh/authorized_keys. Shipping the PRIVATE key with scp is the security mistake — only the .pub ever leaves the machine.' },
      { id: 'd10m2w2', kind: 'missing',
        prompt: 'Complete the ssh-keygen command so it generates the key WITHOUT an interactive passphrase prompt.',
        broken: 'ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519 [ ___ ] ""',
        options: ['-N', '-n', '-p', '-C'],
        explain: '`-N ""` supplies the (empty) new passphrase non-interactively — what exam tasks want unless they specify one. -p changes an existing passphrase, -C only sets a key comment, and -n is not an ssh-keygen flag.' },
      { id: 'd10m2w3', kind: 'mistake',
        prompt: 'sshd_config was hardened, but password logins still work. Tap the faulty line — the step that was trusted to apply the change.',
        badCmd: "sed -i 's/PasswordAuthentication yes/PasswordAuthentication no/' /etc/ssh/sshd_config\nsystemctl status sshd",
        answerLine: 'systemctl status sshd',
        explain: 'sshd reads its configuration only at start, so a read-only check like status applies nothing. The missing step is `systemctl restart sshd` (or reload) — without it the daemon keeps the old in-memory configuration.' },
      { id: 'd10m2w4', kind: 'build',
        prompt: 'Build the archive-mode transfer that pushes the /data/ tree to student@serverb, preserving attributes and compressing in flight.',
        tiles: ['rsync', '-avz', '/data/', 'student@serverb:/backup/data/'],
        answer: ['rsync', '-avz', '/data/', 'student@serverb:/backup/data/'],
        distractors: ['scp /data/ student@serverb:', '-9', 'tar czf /data.tgz /data/'],
        explain: '-a (archive) preserves permissions, ownership, and timestamps recursively; -v shows progress and -z compresses the stream. scp without -r only handles single files, and tar would create a local archive instead of transferring.' },
    ],
  },
];

export const day10: Day = {
  day: 10,
  title: 'Basic Networking, Hostname Resolution, SSH & Secure File Transfers',
  domains: ['Operate running systems', 'Manage security'],
  modules,
  builders: [b1, b2, b3, b4, b5, b6, b7, b8],
  quizCount: 8,
};
