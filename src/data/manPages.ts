// Offline mini-man pages (exam-realistic syntax summaries)
export interface ManPage { name: string; synopsis: string[]; body: { heading: string; lines: string[] }[]; }
export const MAN_PAGES: Record<string, ManPage> = {
  nmcli: {
    name: 'nmcli',
    synopsis: ['nmcli [con | connection] {add | modify | up | down | show | delete} [args]'],
    body: [
      { heading: 'Create a persistent static IPv4 connection', lines: ['nmcli con add type ethernet con-name NAME ifname IFACE \\', '  ipv4.method manual ipv4.addresses IP/PREFIX \\', '  ipv4.gateway GW ipv4.dns DNS [autoconnect yes]', 'nmcli con up NAME   # activates now AND after reboot (autoconnect)'] },
      { heading: 'Modify existing connection', lines: ['nmcli con mod NAME ipv4.method manual', 'nmcli con mod NAME ipv4.addresses 172.25.1.10/24', 'nmcli con mod NAME ipv4.gateway 172.25.1.254', 'nmcli con mod NAME ipv4.dns 172.25.1.254', 'nmcli con mod NAME ipv6.addresses fd00::1/64', 'nmcli con mod NAME autoconnect yes   # persistence!'] },
      { heading: 'Persistent config', lines: ['Keyfiles live in /etc/NetworkManager/system-connections/*.nmconnection', 'Written automatically by con add/mod — survives reboot.'] },
    ],
  },
  'firewall-cmd': {
    name: 'firewall-cmd',
    synopsis: ['firewall-cmd [OPTIONS...] [--permanent] [--zone=ZONE]'],
    body: [
      { heading: 'Common EX200 operations', lines: ['firewall-cmd --get-default-zone', 'firewall-cmd --get-active-zones', 'firewall-cmd --list-all', 'firewall-cmd --permanent --add-service=http', 'firewall-cmd --permanent --add-port=8080/tcp', 'firewall-cmd --permanent --add-rich-rule=\'rule family=ipv4 source address=172.25.1.0/24 port port=8080 protocol=tcp accept\'', 'firewall-cmd --remove-service=ssh --permanent'] },
      { heading: 'CRITICAL: reboot persistence', lines: ['Runtime rules are lost on reboot. ALWAYS pair:', '  firewall-cmd --permanent --add-service=http', '  firewall-cmd --reload', 'Verify with --list-all (runtime view after reload).'] },
    ],
  },
  semanage: {
    name: 'semanage',
    synopsis: ['semanage fcontext [-a|-d|-l] -t TYPE PATH', 'semanage port [-a|-d|-l] -t TYPE -p tcp PORT'],
    body: [
      { heading: 'Persistent file contexts', lines: ['semanage fcontext -a -t httpd_sys_content_t "/web(/.*)?"', 'restorecon -Rv /web', 'Both steps required: -a writes policy, restorecon applies labels.'] },
      { heading: 'Non-standard ports', lines: ['semanage port -a -t http_port_t -p tcp 8080', 'semanage port -l | grep http'] },
    ],
  },
  lvcreate: {
    name: 'lvcreate',
    synopsis: ['lvcreate -L SIZE -n NAME VG', 'lvcreate -l EXTS|+%FREE -n NAME VG'],
    body: [
      { heading: 'Examples', lines: ['lvcreate -L 512M -n lvdata vgdata', 'lvcreate -l 100%FREE -n lvbulk vgdata', 'mkfs.xfs /dev/vgdata/lvdata', 'mount /dev/vgdata/lvdata /mnt/data'] },
    ],
  },
  lvextend: {
    name: 'lvextend',
    synopsis: ['lvextend [-r] -L +SIZE LV   |   lvextend [-r] -l +%FREE LV'],
    body: [
      { heading: 'Examples', lines: ['lvextend -r -L +512M /dev/vgdata/lvdata   # ext4/xfs grow fs too', 'lvextend -l +100%FREE -r /dev/vgdata/lvdata', 'XFS (mounted): xfs_growfs /mnt/data', 'ext4 (unmounted OK): resize2fs /dev/vgdata/lvdata'] },
    ],
  },
  parted: {
    name: 'parted',
    synopsis: ['parted /dev/vdb mklabel gpt', 'parted /dev/vdb mkpart NAME START END'],
    body: [
      { heading: 'Examples', lines: ['parted /dev/vdb mklabel gpt', 'parted /dev/vdb mkpart primary 1MiB 2GiB', 'parted -l                       # verify', 'udevadm settle                  # settle device nodes'] },
    ],
  },
  chrony: {
    name: 'chrony',
    synopsis: ['man chrony.conf'],
    body: [
      { heading: 'Client config /etc/chrony.conf', lines: ['server 172.25.1.254 iburst', 'pool 2.rhel.pool.ntp.org iburst', 'systemctl restart chronyd', 'chronyc sources -v   # verify'] },
    ],
  },
  'systemd.timer': {
    name: 'systemd.timer',
    synopsis: ['/etc/systemd/system/NAME.service + NAME.timer'],
    body: [
      { heading: 'Timer unit skeleton', lines: ['[Unit]', 'Description=Run NAME', '', '[Timer]', 'OnCalendar=Fri 02:00:00', 'Persistent=true', '', '[Install]', 'WantedBy=timers.target'] },
      { heading: 'Activate', lines: ['systemctl daemon-reload', 'systemctl enable --now NAME.timer', 'OnCalendar format: DOW YYYY-MM-DD HH:MM:SS (all optional except HH:MM)'] },
    ],
  },
  useradd: {
    name: 'useradd',
    synopsis: ['useradd [-m] [-u UID] [-g GID|GROUP] [-G SUPP...] [-s SHELL] [-c COMMENT] USER'],
    body: [
      { heading: 'Examples', lines: ['useradd -m -u 2500 -G wheel alice', 'useradd -s /sbin/nologin svcacct', 'usermod -aG devops alice    # -a APPENDS; bare -G replaces!', 'userdel -r alice            # -r removes home + mail'] },
    ],
  },
  chage: {
    name: 'chage',
    synopsis: ['chage [-m MIN] [-M MAX] [-W WARN] [-I INACT] [-E EXPIRE] USER', 'chage -l USER'],
    body: [
      { heading: 'Examples', lines: ['chage -M 60 -W 10 alice', 'chage -E 2026-12-31 alice', 'chage -d 0 alice            # force password change at next login'] },
    ],
  },
  setfacl: {
    name: 'setfacl',
    synopsis: ['setfacl -m ENTRIES FILE   |   -x ENTRIES   |   -b FILE   |   -d -m'],
    body: [
      { heading: 'Examples', lines: ['setfacl -m u:alice:rwx /project', 'setfacl -m g:devops:rx /project', 'setfacl -m d:g:devops:rwx /project  # default ACL for new files', 'setfacl -x u:alice /project', 'getfacl /project'] },
    ],
  },
  tar: {
    name: 'tar',
    synopsis: ['tar -c[f ARCHIVE] [-z|-j|-J] FILES...', 'tar -x[f ARCHIVE] [-C DIR]'],
    body: [
      { heading: 'Examples', lines: ['tar -czf /backup/etc.tar.gz /etc', 'tar -xzf /backup/etc.tar.gz -C /restore', 'z = gzip, j = bzip2, J = xz (order of flags is free)'] },
    ],
  },
  grep: {
    name: 'grep',
    synopsis: ['grep [-i] [-v] [-r] [-E] [-n] [-c] [-q] PATTERN [FILE...]'],
    body: [
      { heading: 'Regex building blocks (ERE)', lines: ['^start of line   $ end of line   . any char', '* zero or more   [abc] char set   -E extended regex', 'grep -E "^(root|admin):" /etc/passwd'] },
    ],
  },
  flatpak: {
    name: 'flatpak',
    synopsis: ['flatpak remote-add REMOTE URL', 'flatpak install REMOTE APP   # system-wide (no --user!)'],
    body: [
      { heading: 'Examples', lines: ['flatpak remote-add --if-not-exists flathub https://flathub.org/repo/flathub.flatpakrepo', 'flatpak install flathub org.example.App', 'flatpak list', 'flatpak remove org.example.App'] },
    ],
  },
  grubby: {
    name: 'grubby',
    synopsis: ['grubby --update-kernel=ALL --args="NEW=ARGS"', 'grubby --update-kernel=ALL --remove-args=OLDARG'],
    body: [
      { heading: 'Examples', lines: ['grubby --update-kernel=ALL --args="systemd.unit=multi-user.target"', 'grubby --update-kernel=ALL --remove-args=quiet', 'grubby --info=ALL   # verify args', 'Persistent: stored in BLS entries — survives reboot.'] },
    ],
  },
  'tuned-adm': {
    name: 'tuned-adm',
    synopsis: ['tuned-adm {list | active | recommend | profile PROFILE}'],
    body: [
      { heading: 'Examples', lines: ['tuned-adm profile throughput-performance', 'tuned-adm active   # verify', 'tuned-adm recommend'] },
    ],
  },
  passwd: {
    name: 'passwd',
    synopsis: ['passwd [USER]', 'passwd -S USER   |   chage -l USER (aging)'],
    body: [
      { heading: 'Examples', lines: ['passwd alice          # set password interactively', 'passwd -l alice       # lock the account', 'passwd -S alice       # status: PS (set) / L (locked)'] },
      { heading: 'Related', lines: ['chage -M 60 -W 10 alice    # max days 60, warn 10', 'usermod -L alice           # lock via usermod'] },
    ],
  },  autofs: {
    name: 'autofs',
    synopsis: ['man auto.master'],
    body: [
      { heading: 'Direct map', lines: ['/etc/auto.master.d/direct.autofs:  /-  /etc/auto.direct', '/etc/auto.direct:  /mnt/nfs  -rw server:/export'] },
      { heading: 'Indirect map (with wildcard home dirs)', lines: ['/etc/auto.master.d/indirect.autofs:  /homes  /etc/auto.homes', '/etc/auto.homes:  *  -rw server:/shares/&', 'systemctl enable --now autofs'] },
    ],
  },
};
