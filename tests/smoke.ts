// Smoke test for the RHEL 10 engine — run: npx tsx tests/smoke.ts
import { freshVM, simulateReboot, cloneVM, parseFstab } from '../src/engine/virtualSystem';
import { execLine, emptyCtx } from '../src/engine/commandParser';
import { RNG } from '../src/engine/rng';

let failures = 0;
function t(label: string, cond: boolean, extra?: string) {
  if (cond) console.log(`  ✔ ${label}`);
  else { console.log(`  ✘ ${label}${extra ? ' — ' + extra : ''}`); failures++; }
}
function run(vm: any, line: string, user = 'root') {
  const ctx = emptyCtx(user);
  const r = execLine(vm, line, ctx);
  return { ...r, ctx };
}

const rng = new RNG(42);
console.log('== Users & groups ==');
{
  const vm = freshVM(rng);
  run(vm, 'groupadd -g 2500 devops');
  run(vm, 'useradd -m -u 2501 -G devops alice');
  const r1 = run(vm, 'id alice');
  t('id alice shows uid/gid/groups', /uid=2501\(alice\) gid=2501\(alice\) groups=2501\(alice\),2500\(devops\)/.test(r1.stdout.join('\n')), r1.stdout.join('|'));
  const r2 = run(vm, 'useradd --create-home --uid 2502 --groups devops bob');
  t('long flags equivalent', r2.stderr.length === 0 && vm.users['bob']?.uid === 2502);
  run(vm, 'usermod -G wheel alice');
  t('-G without -a replaces', !vm.groups['devops'].members.includes('alice') && vm.groups['wheel'].members.includes('alice'));
  run(vm, 'usermod -aG devops alice');
  t('-aG appends', vm.groups['devops'].members.includes('alice'));
  run(vm, 'userdel -r bob');
  t('userdel -r removes user+home', !vm.users['bob'] && !vm.files['/home/bob']);
}

console.log('== Permissions ==');
{
  const vm = freshVM(rng);
  run(vm, 'mkdir /srv/project');
  run(vm, 'chmod 2770 /srv/project');
  t('chmod 2770 octal', ((vm.files['/srv/project'].mode ?? 0) & 0o7777) === 0o2770, (vm.files['/srv/project'].mode ?? 0).toString(8));
  run(vm, 'chmod g+s,u=rwx,g=rwx,o= /srv/project');
  t('chmod symbolic equivalent', ((vm.files['/srv/project'].mode ?? 0) & 0o7777) === 0o2770, (vm.files['/srv/project'].mode ?? 0).toString(8));
  run(vm, 'touch /tmp/f1');
  run(vm, 'setfacl -m u:root:rw /tmp/f1');
  t('setfacl', vm.files['/tmp/f1'].acl?.['user:root'] === 'rw');
  const out = run(vm, 'getfacl /tmp/f1');
  t('getfacl shows entry', out.stdout.some(l => l.startsWith('user:root:rw')));
}

console.log('== fstab / mounts / reboot ==');
{
  const vm = freshVM(rng);
  run(vm, 'parted /dev/vdb mklabel gpt');
  run(vm, 'parted /dev/vdb mkpart primary 1MiB 2GiB');
  run(vm, 'udevadm settle');
  run(vm, 'mkfs.xfs /dev/vdb1');
  t('partition exists with xfs', vm.disks[1].parts[0]?.fs === 'xfs');
  run(vm, 'mkdir -p /mnt/data');
  run(vm, 'mount /dev/vdb1 /mnt/data');
  t('active mount', !!vm.activeMounts['/mnt/data']);
  run(vm, 'echo "/dev/vdb1  /mnt/data  xfs  defaults  0 0" >> /etc/fstab');
  t('fstab entry', parseFstab(vm).some(e => e.target === '/mnt/data'));
  const post = cloneVM(vm);
  const rep = simulateReboot(post);
  t('mount survives reboot', !!post.activeMounts['/mnt/data'], JSON.stringify(rep.reset));
  const vm2 = freshVM(rng);
  run(vm2, 'mount /dev/vdb1 /mnt/x');  // runtime only mount
  simulateReboot(vm2);
  t('non-fstab mount dropped on reboot', !vm2.activeMounts['/mnt/x']);
}

console.log('== systemd ==');
{
  const vm = freshVM(rng);
  run(vm, 'systemctl enable --now sshd');
  t('enable --now', vm.services['sshd'].enabled && vm.services['sshd'].active);
  run(vm, 'systemctl set-default multi-user.target');
  t('default target', vm.defaultTarget === 'multi-user.target');
  run(vm, 'grubby --update-kernel=ALL --args="systemd.unit=multi-user.target"');
  t('grubby arg added', vm.kernelArgs.some(k => k.startsWith('systemd.unit')));
  simulateReboot(vm);
  t('kernel args survive reboot', vm.kernelArgs.some(k => k.startsWith('systemd.unit')));
}

console.log('== firewall / selinux ==');
{
  const vm = freshVM(rng);
  run(vm, 'firewall-cmd --add-service=http');           // runtime only
  run(vm, 'firewall-cmd --permanent --add-port=8080/tcp');
  run(vm, 'firewall-cmd --reload');
  t('runtime=permanent after reload (http dropped, port kept)', !vm.firewall.runtimeZones['public'].services.includes('http') && vm.firewall.runtimeZones['public'].ports.includes('8080/tcp'));
  const post = cloneVM(vm); simulateReboot(post);
  t('port survives reboot, service dropped', post.firewall.runtimeZones['public'].ports.includes('8080/tcp') && !post.firewall.runtimeZones['public'].services.includes('http'));
  run(vm, 'setsebool -P httpd_can_network_connect on');
  run(vm, 'getsebool httpd_can_network_connect');
  const post2 = cloneVM(vm); simulateReboot(post2);
  t('boolean -P survives reboot', post2.selinux.booleans['httpd_can_network_connect'].runtime === true);
  run(vm, 'setsebool ftpd_full_access on');
  const post3 = cloneVM(vm); simulateReboot(post3);
  t('boolean without -P reverts', post3.selinux.booleans['ftpd_full_access'].runtime === false);
  run(vm, 'mkdir /web');
  run(vm, 'touch /web/index.html');
  run(vm, 'semanage fcontext -a -t httpd_sys_content_t "/web(/.*)?"');
  run(vm, 'restorecon -Rv /web');
  t('restorecon applies fcontext', (vm.files['/web/index.html'].selinux ?? '').startsWith('httpd_sys_content_t'), vm.files['/web/index.html'].selinux);
}

console.log('== tar / grep / find / links ==');
{
  const vm = freshVM(rng);
  run(vm, 'mkdir -p /etc/testdir');
  run(vm, 'echo "hello world" > /etc/testdir/a.txt');
  run(vm, 'echo "second line" >> /etc/testdir/a.txt');
  run(vm, 'tar -czf /tmp/archive.tar.gz /etc/testdir');
  t('tar create', !!vm.files['/tmp/archive.tar.gz']);
  run(vm, 'mkdir /restore');
  run(vm, 'tar -xzf /tmp/archive.tar.gz -C /restore');
  t('tar extract', vm.files['/restore/etc/testdir/a.txt']?.content?.includes('second line'));
  const g = run(vm, 'grep -i "SECOND" /etc/testdir/a.txt');
  t('grep -i', g.stdout[0] === 'second line', g.stdout.join('|'));
  run(vm, 'ln /etc/testdir/a.txt /tmp/hardlink');
  run(vm, 'ln -s /etc/testdir/a.txt /tmp/symshortcut');
  t('hardlink count 2', vm.files['/etc/testdir/a.txt'].hardlinks === 2);
  t('symlink is link type', vm.files['/tmp/symshortcut'].type === 'link');
}

console.log('== nmcli / hostname ==');
{
  const vm = freshVM(rng);
  run(vm, 'nmcli con add type ethernet con-name lab ifname eth0 ipv4.method manual ipv4.addresses 172.25.1.10/24 ipv4.gateway 172.25.1.254 ipv4.dns 172.25.1.254 autoconnect yes');
  t('conn added with ip', vm.conns['eth0']?.ipv4.addr === '172.25.1.10');
  t('keyfile written', !!vm.files['/etc/NetworkManager/system-connections/lab.nmconnection']);
  run(vm, 'nmcli con mod lab ipv6.addresses fd00:feed:beef::10/64');
  t('ipv6 set', vm.conns['eth0'].ipv6.addr === 'fd00:feed:beef::10');
  run(vm, 'nmcli connection modify lab autoconnect no');
  t('synonym connection modify works', vm.conns['eth0'].autoconnect === false);
  run(vm, 'nmcli con mod lab autoconnect yes');
  const post = cloneVM(vm); simulateReboot(post);
  t('autoconnect conns active after reboot', Object.values(post.conns)[0].active === true);
  run(vm, 'hostnamectl set-hostname forge.example.com');
  t('hostname persists', vm.hostname === 'forge.example.com');
}

console.log('== sudo / visudo ==');
{
  const vm = freshVM(rng);
  run(vm, 'useradd -m -G wheel lisa');
  run(vm, 'echo "lisa ALL=(ALL) NOPASSWD: ALL" > /etc/sudoers.d/lisa');
  const r = run(vm, 'sudo systemctl start sshd', 'lisa');
  t('sudoers.d grants sudo', vm.services['sshd'].active === true, r.stderr.join('|'));
  const r2 = run(vm, 'visudo -cf /etc/sudoers.d/lisa');
  t('visudo -cf parses OK', r2.stdout.join(' ').includes('parsed OK'), r2.stdout.join('|') + r2.stderr.join('|'));
}

console.log('== LVM ==');
{
  const vm = freshVM(rng);
  run(vm, 'parted /dev/vdb mklabel gpt');
  run(vm, 'parted /dev/vdb mkpart lvm 1MiB 10GiB');
  run(vm, 'pvcreate /dev/vdb1');
  run(vm, 'vgcreate -s 8 vgdata /dev/vdb1');
  t('vg created pe 8', vm.vgs['vgdata']?.peSizeMiB === 8);
  run(vm, 'lvcreate -L 512M -n lvdata vgdata');
  run(vm, 'mkfs.xfs /dev/vgdata/lvdata');
  run(vm, 'mkdir -p /mnt/data');
  run(vm, 'mount /dev/vgdata/lvdata /mnt/data');
  run(vm, 'echo "/dev/vgdata/lvdata  /mnt/data  xfs  defaults  0 0" >> /etc/fstab');
  run(vm, 'lvextend -r -L +256M /dev/vgdata/lvdata');
  t('lvextend grew lv', vm.vgs['vgdata'].lvs[0].sizeMiB === 768);
  const post = cloneVM(vm); simulateReboot(post);
  t('lvm mount survives reboot', post.activeMounts['/mnt/data'] !== undefined);
}

console.log('== storage day-9 boot recovery ==');
{
  const vm = freshVM(rng);
  run(vm, 'mount -o remount,rw /sysroot');
  t('sysroot remount rw', vm.activeMounts['/sysroot']?.opts.includes('rw'));
}

console.log(failures === 0 ? '\nALL SMOKE TESTS PASSED ✔' : `\n${failures} FAILURES ✘`);
process.exit(failures === 0 ? 0 : 1);
