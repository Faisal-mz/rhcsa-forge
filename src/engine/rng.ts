// Seeded deterministic RNG (mulberry32) — procedural quiz generators
export class RNG {
  private s: number;
  constructor(seed?: number) { this.s = (seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0; }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(min: number, max: number): number { return Math.floor(this.next() * (max - min + 1)) + min; }
  pick<T>(arr: readonly T[]): T { return arr[this.int(0, arr.length - 1)]; }
  shuffle<T>(arr: readonly T[]): T[] { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = this.int(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  chance(p: number): boolean { return this.next() < p; }

  // --- RHEL-flavored randomizers ---
  user() { return this.pick(['andrew', 'maria', 'priya', 'tom', 'lucas', 'sana', 'viktor', 'olga', 'chen', 'hana', 'diego', 'amir', 'grace', 'nadia', 'yuki']) + (this.chance(0.5) ? String(this.int(2, 99)) : ''); }
  group() { return this.pick(['devops', 'ops', 'admins', 'projectx', 'sales', 'audit', 'contractors', 'research', 'webteam', 'dbteam']) + (this.chance(0.5) ? String(this.int(2, 99)) : ''); }
  uid() { return this.int(2100, 9900); }
  gid() { return this.int(2100, 9900); }
  ipv4(octetRange: [number, number] = [1, 254]): string { return `172.25.${this.int(0, 9)}.${this.int(octetRange[0], octetRange[1])}`; }
  ipv6(): string { return `fd00:feed:${this.int(0, 65535).toString(16).padStart(4, '0')}::${this.int(1, 250)}`; }
  subnet(): string { return `172.25.${this.int(0, 9)}.0/24`; }
  port() { return this.pick([8080, 8443, 9090, 8000, 8888, 9443, 8181]); }
  sizeMiB() { return this.pick([256, 512, 768, 1024, 1536, 2048]); }
  name(prefix: string) { return `${prefix}${this.int(0, 9)}${this.pick(['a', 'b', 'x', 'z', 'm'])}`; }
  vgName() { return this.pick(['vgdata', 'vgapp', 'vgweb', 'vgdb', 'vgbulk', 'vglocal']); }
  lvName() { return this.pick(['lvdata', 'lvapp', 'lvweb', 'lvbackup', 'lvcache', 'lvwork']); }
  mountPath() { return this.pick(['/mnt/data', '/mnt/app', '/srv/web', '/opt/project', '/data/bulk', '/srv/backup']); }
  cronMinute() { return this.int(0, 59); }
  cronHour() { return this.int(1, 22); }
  dayOfMonth() { return this.int(1, 28); }
  hostname() { return `${this.pick(['node1', 'node2', 'servera', 'serverb', 'web1', 'db1', 'app1'])}.${this.pick(['example.com', 'lab.example.com', 'rhce.local'])}`; }
  filePath(dir: string, ext = '') { return `${dir}/${this.pick(['report', 'archive', 'notes', 'config', 'data', 'audit', 'secret', 'readme'])}${this.int(1, 99)}${ext}`; }
  seedNumber() { return this.int(100000, 999999); }
  uuid(): string {
    const hex = () => Math.floor(this.next() * 65536).toString(16).padStart(4, '0');
    return `${hex()}${hex()}-${hex()}-${hex()}-${hex()}-${hex()}${hex()}${hex()}`;
  }
}
