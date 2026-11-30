// Verifies the real-Vim Ex command write path (:w / :wq) persists buffers into
// the virtual VM filesystem exactly like editing /etc/... in real RHEL Vim.
import { freshVM, cloneVM, simulateReboot, getFile } from '../src/engine/virtualSystem';
import { vimWriteToVm, vimQuitBlocked } from '../src/utils/vimBridge';
import { RNG } from '../src/engine/rng';

let failures = 0;
function t(label: string, cond: boolean, extra?: string) {
  if (cond) console.log(`  ✓ ${label}`);
  else { console.log(`  ✘ ${label}${extra ? ' — ' + extra : ''}`); failures++; }
}

// :w writes the buffer with a trailing newline (vim's standard behavior)
const vm = freshVM(new RNG(42));
const buffer = '[Journal]\nStorage=persistent\n';  // what the user typed (no trailing NL yet)
const written = vimWriteToVm(vm, '/etc/systemd/journald.conf', buffer);
t(':w persists buffer to the VM filesystem', getFile(vm, '/etc/systemd/journald.conf')?.content === '[Journal]\nStorage=persistent\n');
t(':w normalizes trailing newline', written.endsWith('\n'));

// :q blocks when dirty
t(':q on dirty buffer returns E37', vimQuitBlocked(true) === 'E37: No write since last change (add ! to override)');
t(':q on clean buffer allowed', vimQuitBlocked(false) === null);

// :wq path = write then close; the change survives the reboot grader
const vm2 = freshVM(new RNG(7));
vimWriteToVm(vm2, '/etc/motd', 'Welcome to node1\nManaged by RHCSA Forge');
const post = cloneVM(vm2);
simulateReboot(post);
t(':wq edit survives simulateReboot (persistence axis)', getFile(post, '/etc/motd')?.content === 'Welcome to node1\nManaged by RHCSA Forge\n');

// second :w updates the same file idempotently
vimWriteToVm(vm2, '/etc/motd', 'updated\n');
t('second :w overwrites cleanly', getFile(vm2, '/etc/motd')?.content === 'updated\n');

console.log(failures === 0 ? '\nVIM BRIDGE TESTS PASSED ✓' : `\n${failures} VIM TEST FAILURES ✘`);
process.exit(failures === 0 ? 0 : 1);
