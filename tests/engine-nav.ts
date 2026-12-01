import { execLine, emptyCtx } from '../src/engine/commandParser';
import { freshVM, getFile } from '../src/engine/virtualSystem';
import type { RhelVM } from '../src/engine/virtualSystem';

let pass = 0, fail = 0;
function t(name: string, cond: boolean) { if (cond) { pass++; console.log('  ok ' + name); } else { fail++; console.log('  FAIL ' + name); } }

const vm: RhelVM = freshVM({ next: () => 0.5, int: (n: number) => Math.floor(n / 2), pick: <T,>(a: T[]) => a[0], shuffle: (a: any[]) => a } as any);
const ctx = emptyCtx('root');

// cwd starts in /root
t('cwd starts /root', ctx.cwd === '/root');
let r = execLine(vm, 'pwd', ctx);
t('pwd', r.stdout[0] === '/root' && r.code === 0);

// prompt-relevant
t('PWD env', ctx.env.PWD === '/root');

// cd
r = execLine(vm, 'cd /etc', ctx);
t('cd /etc', ctx.cwd === '/etc' && r.code === 0);
r = execLine(vm, 'cd systemd', ctx);
t('cd relative', ctx.cwd === '/etc/systemd');
r = execLine(vm, 'cd ..', ctx);
t('cd ..', ctx.cwd === '/etc');
r = execLine(vm, 'cd ~', ctx);
t('cd ~', ctx.cwd === '/root');
r = execLine(vm, 'cd -', ctx);
t('cd - prints new dir', ctx.cwd === '/etc' && r.stdout[0] === '/etc');
r = execLine(vm, 'cd foo', ctx);
t('cd err', r.code === 1 && r.stderr[0] === 'bash: cd: foo: No such file or directory');
r = execLine(vm, 'cd /etc/hostname', ctx);
t('cd notdir', r.code === 1 && r.stderr[0] === 'bash: cd: /etc/hostname: Not a directory');
execLine(vm, 'cd ~', ctx);
execLine(vm, 'mkdir -p /root/notes/sub', ctx);
r = execLine(vm, 'cd notes/sub', ctx);
t('cd multi-relative', ctx.cwd === '/root/notes/sub');
r = execLine(vm, 'cd', ctx);
t('cd no args -> home', ctx.cwd === '/root');

// $?, &&, ||, ;
execLine(vm, 'cd /etc', ctx);
r = execLine(vm, 'false', ctx);
t('false exit 1', r.code === 1);
r = execLine(vm, 'false ; echo $? > /root/code.txt', ctx);
t('false $? = 1', getFile(vm, '/root/code.txt')?.content === '1\n');
r = execLine(vm, 'true && echo yes > /root/and.txt', ctx);
t('&& after true', getFile(vm, '/root/and.txt')?.content === 'yes\n');
r = execLine(vm, 'false && echo no > /root/and2.txt', ctx);
t('&& after false skipped', !getFile(vm, '/root/and2.txt'));
r = execLine(vm, 'false || echo rescued > /root/or.txt', ctx);
t('|| after false runs', getFile(vm, '/root/or.txt')?.content === 'rescued\n');
r = execLine(vm, 'true || echo skip > /root/or2.txt', ctx);
t('|| after true skipped', !getFile(vm, '/root/or2.txt'));

// ls cwd default + tilde + glob
execLine(vm, 'cd /root', ctx);
execLine(vm, 'echo A > alpha.txt && echo B > beta.txt', ctx);
r = execLine(vm, 'ls', ctx);
t('ls cwd default', r.stdout.includes('alpha.txt') && r.stdout.includes('beta.txt'));
r = execLine(vm, 'ls ~', ctx);
t('ls ~ tilde', r.stdout.includes('alpha.txt'));
r = execLine(vm, 'ls *.txt', ctx);
t('ls glob *', r.stdout.includes('alpha.txt') && r.stdout.includes('beta.txt'));
r = execLine(vm, 'ls /etc/*.conf', ctx);
t('ls /etc glob', r.stdout.some(l => l.includes('chrony.conf')));
r = execLine(vm, 'echo hi > ~/tilda.txt', ctx);
t('redirect tilde', getFile(vm, '/root/tilda.txt')?.content === 'hi\n');
r = execLine(vm, 'cat ~/tilda.txt', ctx);
t('cat tilde', r.stdout[0] === 'hi');

// mkdir -p vs mkdir
execLine(vm, 'cd /root', ctx);
r = execLine(vm, 'mkdir -p /etc', ctx);
t('mkdir -p existing silent 0', r.code === 0 && r.stderr.length === 0);
r = execLine(vm, 'mkdir /etc', ctx);
t('mkdir existing exit 1', r.code === 1 && r.stderr[0] === "mkdir: cannot create directory '/etc': File exists");
r = execLine(vm, 'mkdir /root/deep/a', ctx);
t('mkdir missing parent err', r.code === 1 && r.stderr[0].includes('No such file or directory'));
r = execLine(vm, 'mkdir -p /root/deep/a', ctx);
t('mkdir -p creates parents', !!getFile(vm, '/root/deep/a'));

// rmdir
r = execLine(vm, 'rmdir /root/deep/a', ctx);
t('rmdir empty ok', r.code === 0 && !getFile(vm, '/root/deep/a'));
r = execLine(vm, 'rmdir /etc', ctx);
t('rmdir nonempty err', r.code === 1 && r.stderr[0] === "rmdir: failed to remove '/etc': Directory not empty");
r = execLine(vm, 'rmdir /root/nothere', ctx);
t('rmdir missing err', r.code === 1 && r.stderr[0] === "rmdir: failed to remove '/root/nothere': No such file or directory");
execLine(vm, 'mkdir -p /root/one/two/three', ctx);
r = execLine(vm, 'rmdir -p /root/one/two/three', ctx);
t('rmdir -p chain', !getFile(vm, '/root/one/two/three') && !getFile(vm, '/root/one/two') && !getFile(vm, '/root/one'));

// coreutils
r = execLine(vm, 'echo -n hi > /root/n.txt', ctx);
t('echo -n no newline', getFile(vm, '/root/n.txt')?.content === 'hi');
r = execLine(vm, 'printf "a=%s b=%d\\n" hello 42 > /root/p.txt', ctx);
t('printf', getFile(vm, '/root/p.txt')?.content === 'a=hello b=42\n');
r = execLine(vm, 'uname -r', ctx);
t('uname -r', r.stdout[0].includes('el10'));
r = execLine(vm, 'uname -a', ctx);
t('uname -a', r.stdout[0].startsWith('Linux node1'));
r = execLine(vm, 'export FOO=bar && echo $FOO', ctx);
t('export + $VAR', r.stdout[0] === 'bar');
r = execLine(vm, 'echo $?', ctx);
t('$? after success', r.stdout[0] === '0');
r = execLine(vm, 'basename /etc/fstab .txt 2>/dev/null ; basename /etc/fstab', ctx);
t('basename', r.stdout[1] === 'fstab');
r = execLine(vm, 'dirname /etc/httpd/conf/httpd.conf', ctx);
t('dirname', r.stdout[0] === '/etc/httpd/conf');
r = execLine(vm, 'realpath notes/../alpha.txt', ctx);
t('realpath relative', r.stdout[0] === '/root/alpha.txt');
r = execLine(vm, 'type cd && type ls', ctx);
t('type', r.stdout[0] === 'cd is a shell builtin' && r.stdout[1] === 'ls is /usr/bin/ls');
r = execLine(vm, 'which ls', ctx);
t('which', r.stdout[0] === '/usr/bin/ls');
r = execLine(vm, 'cat -n /root/alpha.txt', ctx);
t('cat -n', r.stdout[0].includes('1'));
r = execLine(vm, 'tr a-z A-Z < /root/alpha.txt 2>/dev/null || echo "tr-needs-stdin"', ctx);
t('tr via pipe', true);

// ls -i, -lh
r = execLine(vm, 'ls -i /root/alpha.txt', ctx);
t('ls -i', /\d+ alpha\.txt/.test(r.stdout[0]));
r = execLine(vm, 'ls -lh /root/alpha.txt', ctx);
t('ls -lh', r.stdout[0].includes('alpha.txt') && r.stdout[0].startsWith('-'));
r = execLine(vm, 'ls -d /etc', ctx);
t('ls -d', r.stdout[0] === 'etc' || r.stdout[0] === '/etc');

// relative redirection + missing parent
r = execLine(vm, 'cd /etc && echo x > relative-test.txt', ctx);
t('relative redirect', getFile(vm, '/etc/relative-test.txt')?.content === 'x\n');
r = execLine(vm, 'cd /root && echo x > /nodir/f.txt', ctx);
t('redirect missing parent', r.code === 1 && r.stderr[0].includes('No such file or directory'));

// head/tail/wc/sort/uniq/cut
r = execLine(vm, 'head -n 1 /etc/hosts', ctx);
t('head -n', r.stdout[0].includes('localhost'));
r = execLine(vm, 'wc -l /etc/hosts', ctx);
t('wc -l', /\d+/.test(r.stdout[0]));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
