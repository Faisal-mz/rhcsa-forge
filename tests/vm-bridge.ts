// Tests for Live SSH VM bridge, SSH argument validation, snapshot hydration, and store migration
import { defaultProgress, defaultVmNodes, importProgress } from '../src/store';
import { hydrateVmFromSnapshot, extractTaskPaths, computeProvisionOps, getBridgeLaunchCommands } from '../src/engine/vmAdapter';
import {
  userExists, userHasUid, userInSuppGroup, fileModeIs, aclHas, fileCtxIs,
  lvMountedPersistently, fwPermanent, fwRuntime, seBoolPermanentOn, connHasIp, connAutoconnect,
} from '../src/engine/grading';
import { buildSshArgs, splitArgs, handleBridgeRequest, buildManagedSshConfigBlock } from '../server/vm-bridge.mjs';

let failures = 0;
function t(label: string, cond: boolean, extra?: string) {
  if (cond) console.log(`  ✔ ${label}`);
  else { console.log(`  ✘ ${label}${extra ? ' — ' + extra : ''}`); failures++; }
}

console.log('== Store & VM Node Defaults ==');
{
  const nodes = defaultVmNodes();
  t('default nodes include node1=labA and node2=labB',
    nodes.length === 2 && nodes[0].id === 'node1' && nodes[0].sshTarget === 'labA'
    && nodes[1].id === 'node2' && nodes[1].sshTarget === 'labB');

  const def = defaultProgress();
  t('default executionMode is sim', def.settings.executionMode === 'sim');

  const legacy = JSON.stringify({
    app: 'rhcsa-forge',
    version: 2,
    xp: 350,
    settings: { strictMode: true, theme: 'light' },
  });
  const migrated = importProgress(legacy);
  t('legacy progress import preserves xp & populates vmNodes',
    !!migrated && migrated.xp === 350 && migrated.settings.strictMode === true && migrated.settings.vmNodes.length === 2);
}

console.log('== SSH Bridge Args & Validation ==');
{
  const parsed = splitArgs('-J jump -o "StrictHostKeyChecking=no"');
  t('splitArgs handles quoted args', parsed.length === 4 && parsed[3] === 'StrictHostKeyChecking=no');

  const argsA = buildSshArgs({ id: 'node1', label: 'node1', sshTarget: 'labA' }, { batch: true });
  t('buildSshArgs passes labA cleanly with BatchMode',
    argsA.includes('BatchMode=yes') && argsA[argsA.length - 2] === '--' && argsA[argsA.length - 1] === 'labA');

  const argsCustom = buildSshArgs({
    id: 'custom', label: 'custom', sshTarget: '172.16.0.111', user: 'root', jumpHost: 'root@192.168.10.2', port: '2222', extraArgs: '-o Compression=yes',
  }, { batch: true });
  t('buildSshArgs prepends user@, adds -J jumpHost, port, and StrictHostKeyChecking=accept-new',
    argsCustom.includes('-J') && argsCustom.includes('root@192.168.10.2')
    && argsCustom.includes('-p') && argsCustom.includes('2222')
    && argsCustom.includes('StrictHostKeyChecking=accept-new')
    && argsCustom[argsCustom.length - 1] === 'root@172.16.0.111');

  const argsWithPw = buildSshArgs({
    id: 'pw', label: 'pw', sshTarget: '172.16.0.111', user: 'root', password: 'secret', jumpHost: '192.168.10.2', jumpPassword: 'jsec',
  }, { batch: true });
  t('buildSshArgs omits BatchMode and enables NumberOfPasswordPrompts when password/jumpPassword is provided',
    !argsWithPw.includes('BatchMode=yes') && argsWithPw.includes('NumberOfPasswordPrompts=3'));

  const argsChained = buildSshArgs({
    id: 'ch', label: 'ch', sshTarget: '172.16.0.111', user: 'root', jumpHost: 'root@192.168.10.2', jumpViaExec: true,
  }, { batch: true, remoteCmd: 'hostname' });
  t('buildSshArgs supports jumpViaExec chained SSH mode',
    !argsChained.includes('-J')
    && argsChained[argsChained.length - 2] === 'root@192.168.10.2'
    && argsChained[argsChained.length - 1].includes("ssh -T")
    && argsChained[argsChained.length - 1].includes("'root@172.16.0.111'"));

  const cfgBlock = buildManagedSshConfigBlock([
    { id: 'n1', label: 'labA', sshTarget: '172.16.0.111', user: 'root', jumpHost: '192.168.10.2' },
    { id: 'n2', label: 'labB', sshTarget: '172.16.0.114', user: 'root', jumpHost: '192.168.10.2' },
  ]);
  t('buildManagedSshConfigBlock emits non-overlapping Host labA and Host labB blocks',
    cfgBlock.includes('Host labA\n  HostName 172.16.0.111')
    && cfgBlock.includes('Host labB\n  HostName 172.16.0.114')
    && cfgBlock.includes('ProxyJump 192.168.10.2'));

  let threwFlagInjection = false;
  try { buildSshArgs({ id: 'bad', label: 'bad', sshTarget: '-oProxyCommand=evil' }); }
  catch { threwFlagInjection = true; }
  t('buildSshArgs blocks leading-dash flag injection', threwFlagInjection);

  let threwBadPort = false;
  try { buildSshArgs({ id: 'badp', label: 'badp', sshTarget: 'labA', port: '99999' }); }
  catch { threwBadPort = true; }
  t('buildSshArgs rejects out-of-range ports', threwBadPort);
}

console.log('== Snapshot Hydrator & Grading Compatibility ==');
{
  const snap = {
    hostname: 'labA.example.com',
    users: {
      root: { name: 'root', uid: 0, gid: 0, home: '/root', shell: '/bin/bash' },
      olga: { name: 'olga', uid: 4500, gid: 4500, home: '/home/olga', shell: '/bin/bash' },
    },
    groups: {
      root: { name: 'root', gid: 0, members: [] },
      research: { name: 'research', gid: 4501, members: ['olga'] },
    },
    files: {
      '/etc/fstab': { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'UUID=abc-123 /mnt/app xfs defaults 0 0\n' },
      '/srv/shared': { type: 'dir', owner: 'root', group: 'research', mode: 0o2770, acl: { 'user:olga': 'rwx' }, selinux: 'public_content_t:s0' },
    },
    vgs: {
      vgapp: {
        pvs: ['/dev/vdb1'], peSizeMiB: 8, freeMiB: 512,
        lvs: [{ name: 'lvapp', vg: 'vgapp', sizeMiB: 512, fs: 'xfs', uuid: 'abc-123', mountedAt: '/mnt/app' }],
      },
    },
    conns: {
      eth0: {
        id: 'static-eth0', iface: 'eth0', type: 'ethernet',
        ipv4: { method: 'manual', addr: '172.25.10.5', prefix: 24, gw: '172.25.10.1', dns: ['172.25.10.254'] },
        ipv6: { method: 'auto', dns: [] },
        autoconnect: true, active: true,
      },
    },
    firewall: {
      defaultZone: 'public',
      activeZones: ['public'],
      zones: { public: { services: ['http'], ports: ['8080/tcp'], richRules: [] } },
      runtimeZones: { public: { services: ['http'], ports: [], richRules: [] } },
    },
    selinux: {
      runtime: 'Enforcing',
      config: 'enforcing',
      booleans: { httpd_can_network_connect: { runtime: true, permanent: true } },
      fcontextRules: [],
      ports: [],
    },
  };

  const vm = hydrateVmFromSnapshot(snap);
  t('hydrated hostname matches', vm.hostname === 'labA.example.com');
  t('hydrated user & group checks pass', userExists(vm, 'olga') && userHasUid(vm, 'olga', 4500) && userInSuppGroup(vm, 'olga', 'research'));
  t('hydrated mode, ACL, and SELinux context checks pass', fileModeIs(vm, '/srv/shared', 0o2770) && aclHas(vm, '/srv/shared', 'user:olga', 'rwx') && fileCtxIs(vm, '/srv/shared', 'public_content_t'));
  t('hydrated LVM + fstab persistence passes', lvMountedPersistently(vm, 'vgapp', 'lvapp', '/mnt/app'));
  t('hydrated nmcli connection checks pass', connHasIp(vm, 'static-eth0', '172.25.10.5') && connAutoconnect(vm, 'static-eth0'));
  t('hydrated firewall permanent vs runtime works', fwPermanent(vm, 'port', '8080/tcp') && !fwRuntime(vm, 'port', '8080/tcp'));
  t('hydrated SELinux boolean check passes', seBoolPermanentOn(vm, 'httpd_can_network_connect'));
}

console.log('== Path Discovery & Provision Ops ==');
{
  const setup = (vm: any) => {
    vm.groups['audit'] = { name: 'audit', gid: 4800, members: [] };
    vm.users['hana'] = { name: 'hana', uid: 4600, gid: 4600, home: '/home/hana', shell: '/bin/bash' };
    vm.files['/srv/drop-77'] = { type: 'dir', owner: 'root', group: 'root', mode: 0o755 };
    vm.files['/srv/drop-77/note.txt'] = { type: 'file', owner: 'root', group: 'root', mode: 0o644, content: 'hi\n' };
  };
  const paths = extractTaskPaths(setup, [{ path: '/etc/custom.conf', content: 'x=1\n' }], ['Check /var/www/html/index.html']);
  t('extractTaskPaths captures setup, configFiles, and prompt paths',
    paths.includes('/srv/drop-77/note.txt') && paths.includes('/etc/custom.conf') && paths.includes('/var/www/html/index.html'));

  const ops = computeProvisionOps(setup, [{ path: '/etc/custom.conf', content: 'x=1\n' }]);
  t('computeProvisionOps includes group, user, mkdir, and file ops',
    ops.some(o => o.kind === 'group' && o.name === 'audit')
    && ops.some(o => o.kind === 'user' && o.name === 'hana')
    && ops.some(o => o.kind === 'mkdir' && o.path === '/srv/drop-77')
    && ops.some(o => o.kind === 'file' && o.path === '/etc/custom.conf'));

  const cmds = getBridgeLaunchCommands();
  t('getBridgeLaunchCommands returns downloadable scriptUrl and unix/ps one-liners',
    cmds.scriptUrl.endsWith('/vm-bridge.mjs') && cmds.unix.includes('curl') && cmds.powershell.includes('irm'));
}

console.log('== Bridge HTTP Health & CORS Handler ==');
{
  const makeMockRes = () => {
    const hdrs: Record<string, string> = {};
    let status = 0;
    let body = '';
    return {
      headers: hdrs,
      get status() { return status; },
      get body() { return body; },
      setHeader(k: string, v: string) { hdrs[k.toLowerCase()] = String(v); },
      writeHead(code: number, extra?: Record<string, string>) {
        status = code;
        if (extra) for (const [k, v] of Object.entries(extra)) hdrs[k.toLowerCase()] = String(v);
      },
      end(chunk?: string) { if (chunk) body += chunk; },
    };
  };

  const resHealth = makeMockRes();
  await handleBridgeRequest({ method: 'GET', url: '/api/health', headers: { host: '127.0.0.1:8787' } } as any, resHealth as any);
  const json = JSON.parse(resHealth.body) as { ok: boolean; version: string };
  t('bridge /api/health returns ok:true', resHealth.status === 200 && json.ok === true && json.version === '1.0.0');
  t('bridge sets Private-Network CORS header', resHealth.headers['access-control-allow-private-network'] === 'true');

  const resOptions = makeMockRes();
  await handleBridgeRequest({ method: 'OPTIONS', url: '/api/exec', headers: { host: '127.0.0.1:8787' } } as any, resOptions as any);
  t('bridge OPTIONS preflight returns 204', resOptions.status === 204 && resOptions.headers['access-control-allow-origin'] === '*');
}

console.log(failures === 0 ? '\nVM BRIDGE TESTS PASSED ✔' : `\n${failures} VM BRIDGE TEST FAILURES ✘`);
process.exit(failures === 0 ? 0 : 1);
