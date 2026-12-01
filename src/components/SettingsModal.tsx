import { useState } from 'react';
import {
  X, Download, Upload, KeyRound, Unlock, Server, Monitor, Plus, Trash2,
  CheckCircle2, AlertCircle, RefreshCw, Copy, Key, FileText, ChevronDown,
} from 'lucide-react';
import {
  defaultVmNodes,
  exportProgress,
  importProgress,
  type ExecutionMode,
  type Progress,
  type VmNodeConfig,
} from '../store';
import { useVmSettings } from '../context/VmContext';
import {
  checkBridgeHealth,
  getBridgeLaunchCommands,
  saveManagedSshConfig,
  setupVmSshKey,
  testVmNode,
  type BridgeHealth,
  type VmTestResult,
} from '../engine/vmAdapter';
import { Btn3D } from './ui';

interface Props {
  progress: Progress;
  onChange: (p: Progress) => void;
  onClose: () => void;
}

export default function SettingsModal({ progress, onChange, onClose }: Props) {
  const vmCfg = useVmSettings();
  const [key, setKey] = useState(progress.settings.openRouterKey);
  const [model, setModel] = useState(progress.settings.openRouterModel);
  const [executionMode, setExecutionMode] = useState<ExecutionMode>(progress.settings.executionMode);
  const [vmBridgeUrl, setVmBridgeUrl] = useState(progress.settings.vmBridgeUrl);
  const [vmBridgeToken, setVmBridgeToken] = useState(progress.settings.vmBridgeToken);
  const [vmNodes, setVmNodes] = useState<VmNodeConfig[]>(progress.settings.vmNodes);
  const [activeNodeId, setActiveNodeId] = useState(progress.settings.activeNodeId);
  const [realRebootOnGrade, setRealRebootOnGrade] = useState(progress.settings.realRebootOnGrade);

  const [bridgeStatus, setBridgeStatus] = useState<BridgeHealth | null>(null);
  const [checkingBridge, setCheckingBridge] = useState(false);
  const [nodeTests, setNodeTests] = useState<Record<string, VmTestResult & { testing?: boolean }>>({});
  const [keySetupMsg, setKeySetupMsg] = useState<Record<string, { ok: boolean; text: string; busy?: boolean }>>({});
  const [advOpen, setAdvOpen] = useState<Record<string, boolean>>({});
  const [sshCfgMsg, setSshCfgMsg] = useState('');
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [importMsg, setImportMsg] = useState('');
  const bridgeCmds = getBridgeLaunchCommands();

  function save() {
    const cleanNodes = vmNodes.filter(n => n.label.trim() || n.sshTarget.trim());
    const finalNodes = cleanNodes.length ? cleanNodes : defaultVmNodes();
    const validActive = finalNodes.some(n => n.id === activeNodeId) ? activeNodeId : finalNodes[0].id;
    onChange({
      ...progress,
      settings: {
        ...progress.settings,
        openRouterKey: key,
        openRouterModel: model,
        executionMode,
        vmBridgeUrl: vmBridgeUrl.trim() || 'http://127.0.0.1:8787',
        vmBridgeToken: vmBridgeToken.trim(),
        vmNodes: finalNodes,
        activeNodeId: validActive,
        realRebootOnGrade,
      },
    });
    onClose();
  }

  async function runBridgeCheck() {
    setCheckingBridge(true);
    const res = await checkBridgeHealth(vmBridgeUrl, vmBridgeToken);
    setBridgeStatus(res);
    setCheckingBridge(false);
  }

  function runtimeNode(node: VmNodeConfig) {
    return {
      ...node,
      password: vmCfg.nodePasswords[node.id] || '',
      jumpPassword: vmCfg.nodeJumpPasswords[node.id] || '',
    };
  }

  async function runNodeTest(node: VmNodeConfig) {
    setNodeTests(prev => ({ ...prev, [node.id]: { ok: false, testing: true } }));
    const res = await testVmNode(vmBridgeUrl, vmBridgeToken, runtimeNode(node));
    setNodeTests(prev => ({ ...prev, [node.id]: { ...res, testing: false } }));
  }

  async function runKeySetup(node: VmNodeConfig) {
    setKeySetupMsg(prev => ({ ...prev, [node.id]: { ok: false, text: 'Installing SSH key…', busy: true } }));
    const res = await setupVmSshKey(vmBridgeUrl, vmBridgeToken, runtimeNode(node));
    setKeySetupMsg(prev => ({
      ...prev,
      [node.id]: {
        ok: res.ok && !!res.passwordless,
        text: res.ok ? (res.note || 'Key installed') : (res.error || 'Key install failed'),
        busy: false,
      },
    }));
    if (res.ok && res.passwordless) {
      void runNodeTest(node);
    }
  }

  async function writeSshConfigToDisk() {
    setSshCfgMsg('Writing ~/.ssh/config…');
    const res = await saveManagedSshConfig(vmBridgeUrl, vmBridgeToken, vmNodes);
    setSshCfgMsg(res.ok ? `✓ Saved managed Host blocks to ${res.path}` : `✗ ${res.error}`);
  }

  function updateNode(id: string, patch: Partial<VmNodeConfig>) {
    setVmNodes(prev => prev.map(n => (n.id === id ? { ...n, ...patch } : n)));
  }

  function addNode() {
    const idx = vmNodes.length + 1;
    const id = `node${idx}-${Math.random().toString(36).slice(2, 5)}`;
    setVmNodes(prev => [
      ...prev,
      { id, label: `node${idx}`, sshTarget: '', user: 'root', jumpHost: '', port: '', identityFile: '', extraArgs: '', useSudo: false },
    ]);
  }

  function removeNode(id: string) {
    setVmNodes(prev => {
      const next = prev.filter(n => n.id !== id);
      if (next.length && activeNodeId === id) setActiveNodeId(next[0].id);
      return next;
    });
  }

  function copyText(id: string, text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedCmd(id);
    setTimeout(() => setCopiedCmd(null), 1800);
  }

  function doExport() {
    const blob = new Blob([exportProgress(progress)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'rhcsa-forge-progress.json';
    a.click();
  }

  function doImport(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      const p = importProgress(String(reader.result));
      if (p) { onChange(p); setImportMsg('✓ Progress imported'); }
      else setImportMsg('✗ Invalid file');
    };
    reader.readAsText(file);
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4" style={{ background: 'var(--overlay)' }} onClick={onClose}>
      <div className="card3d w-full max-w-2xl p-5 space-y-5 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black text-text-hi">Settings</h2>
          <button onClick={onClose} className="p-1 rounded text-text-low hover:text-text-hi"><X size={18} /></button>
        </div>

        {/* Execution Mode: Web Simulator vs Live SSH VMs */}
        <div className="space-y-3">
          <div className="text-sm font-extrabold text-text-hi flex items-center gap-2">
            <Server size={15} style={{ color: 'var(--color-duo-green)' }} />
            Lab &amp; Exam Execution Backend
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setExecutionMode('sim')}
              className={`text-left p-3 rounded-xl border-2 transition-colors ${
                executionMode === 'sim'
                  ? 'border-[#58cc02] bg-[#58cc02]/10'
                  : 'border-stroke bg-surface-raised hover:bg-surface-hover'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-extrabold text-text-hi">
                <Monitor size={15} className="text-[#1cb0f6]" /> Web Simulator
              </div>
              <div className="text-xs text-text-low mt-1">
                Built-in deterministic RHEL 10 browser emulator. Zero setup, works 100% offline.
              </div>
            </button>
            <button
              type="button"
              onClick={() => setExecutionMode('ssh')}
              className={`text-left p-3 rounded-xl border-2 transition-colors ${
                executionMode === 'ssh'
                  ? 'border-[#58cc02] bg-[#58cc02]/10'
                  : 'border-stroke bg-surface-raised hover:bg-surface-hover'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-extrabold text-text-hi">
                <Server size={15} className="text-[#58cc02]" /> Live SSH VMs
              </div>
              <div className="text-xs text-text-low mt-1">
                Connect directly by IP + optional Jump Host, or use <code className="font-mono">ssh labA</code> / <code className="font-mono">labB</code>.
              </div>
            </button>
          </div>

          {executionMode === 'ssh' && (
            <div className="rounded-xl border-2 border-stroke bg-surface-raised p-3.5 space-y-3.5">
              {/* Bridge info */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-text-hi">1. Start Local SSH Bridge</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <a
                      href={bridgeCmds.scriptUrl}
                      download="vm-bridge.mjs"
                      className="flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded border border-[#58cc02]/60 text-[#58cc02] hover:bg-[#58cc02]/10"
                      title="Download standalone vm-bridge.mjs (requires Node.js 18+)"
                    >
                      <Download size={11} /> vm-bridge.mjs
                    </a>
                    <button
                      type="button"
                      onClick={() => copyText('npm', 'npm run vm-bridge')}
                      className="flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded border border-stroke text-text-mid hover:text-text-hi"
                      title="Copy repo command"
                    >
                      <Copy size={11} /> {copiedCmd === 'npm' ? 'copied!' : 'npm run vm-bridge'}
                    </button>
                    <Btn3D variant="blue" size="sm" onClick={() => void runBridgeCheck()} disabled={checkingBridge}>
                      <RefreshCw size={12} className={checkingBridge ? 'animate-spin' : ''} /> Test Bridge
                    </Btn3D>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    value={vmBridgeUrl}
                    onChange={e => setVmBridgeUrl(e.target.value)}
                    placeholder="http://127.0.0.1:8787"
                    className="in-code sm:col-span-2 px-3 py-1.5 text-xs text-text-hi outline-none focus:border-[#1cb0f6]"
                  />
                  <input
                    value={vmBridgeToken}
                    onChange={e => setVmBridgeToken(e.target.value)}
                    placeholder="optional token"
                    className="in-code px-3 py-1.5 text-xs text-text-hi outline-none focus:border-[#1cb0f6]"
                  />
                </div>
                <div className="rounded-lg border border-stroke bg-surface p-2 space-y-1">
                  <div className="text-[11px] text-text-low">No repo clone needed — run in any terminal with Node 18+:</div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => copyText('unix', bridgeCmds.unix)}
                      className="flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded border border-stroke text-text-mid hover:text-text-hi"
                    >
                      <Copy size={11} /> {copiedCmd === 'unix' ? 'copied!' : 'Copy macOS/Linux curl'}
                    </button>
                    <button
                      type="button"
                      onClick={() => copyText('ps', bridgeCmds.powershell)}
                      className="flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded border border-stroke text-text-mid hover:text-text-hi"
                    >
                      <Copy size={11} /> {copiedCmd === 'ps' ? 'copied!' : 'Copy Windows PowerShell'}
                    </button>
                  </div>
                </div>
                {bridgeStatus && (
                  <div className={`flex items-center gap-1.5 text-xs ${bridgeStatus.ok ? 'text-[#58cc02]' : 'text-[#ff4b4b]'}`}>
                    {bridgeStatus.ok ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
                    {bridgeStatus.ok
                      ? `Bridge online (${bridgeStatus.platform}, ssh: ${bridgeStatus.sshBin})`
                      : `Bridge offline: ${bridgeStatus.error} — start with "npm run vm-bridge"`}
                  </div>
                )}
              </div>

              {/* VM Node list */}
              <div className="border-t border-stroke pt-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-text-hi">2. Connect Your VMs (no ~/.ssh/config editing needed)</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => void writeSshConfigToDisk()}
                      className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded border border-stroke text-text-mid hover:text-text-hi"
                      title="Optionally generate clean Host entries in ~/.ssh/config"
                    >
                      <FileText size={11} /> Save to ~/.ssh/config
                    </button>
                    <button
                      type="button"
                      onClick={() => { const def = defaultVmNodes(); setVmNodes(def); setActiveNodeId(def[0].id); }}
                      className="text-[11px] px-2 py-0.5 rounded border border-stroke text-text-low hover:text-text-hi"
                    >
                      Reset Defaults
                    </button>
                    <Btn3D variant="slate" size="sm" onClick={addNode}>
                      <Plus size={12} /> Add Node
                    </Btn3D>
                  </div>
                </div>
                {sshCfgMsg && <div className="text-[11px] text-text-mid">{sshCfgMsg}</div>}

                <div className="space-y-2.5">
                  {vmNodes.map(node => {
                    const test = nodeTests[node.id];
                    const ks = keySetupMsg[node.id];
                    const isActive = activeNodeId === node.id;
                    const pw = vmCfg.nodePasswords[node.id] ?? '';
                    const jpw = vmCfg.nodeJumpPasswords[node.id] ?? '';
                    const isAdv = !!advOpen[node.id];
                    return (
                      <div key={node.id} className={`rounded-xl border p-2.5 space-y-2 ${isActive ? 'border-[#58cc02]/70 bg-[#58cc02]/5' : 'border-stroke bg-surface'}`}>
                        <div className="flex items-center gap-2 flex-wrap">
                          <label className="flex items-center gap-1.5 text-xs font-bold text-text-hi cursor-pointer">
                            <input
                              type="radio"
                              name="activeVmNode"
                              checked={isActive}
                              onChange={() => setActiveNodeId(node.id)}
                              className="accent-[#58cc02]"
                            />
                            Default
                          </label>
                          <input
                            value={node.label}
                            onChange={e => updateNode(node.id, { label: e.target.value })}
                            placeholder="node1"
                            className="in-code w-24 px-2 py-1 text-xs text-text-hi outline-none focus:border-[#1cb0f6]"
                            title="Node display name (e.g. node1, node2)"
                          />
                          <input
                            value={node.user ?? ''}
                            onChange={e => updateNode(node.id, { user: e.target.value })}
                            placeholder="user (e.g. root)"
                            className="in-code w-28 px-2 py-1 text-xs text-text-hi outline-none focus:border-[#1cb0f6]"
                            title="SSH username (leave blank if using ~/.ssh/config alias)"
                          />
                          <input
                            value={node.sshTarget}
                            onChange={e => updateNode(node.id, { sshTarget: e.target.value })}
                            placeholder="IP or alias (172.16.0.111 or labA)"
                            className="in-code flex-1 min-w-[150px] px-2 py-1 text-xs text-text-hi outline-none focus:border-[#1cb0f6]"
                            title="IP address, hostname, or ~/.ssh/config alias"
                          />
                          {vmNodes.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeNode(node.id)}
                              className="p-1 text-text-low hover:text-[#ff4b4b]"
                              title="Remove node"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          <input
                            value={node.jumpHost ?? ''}
                            onChange={e => updateNode(node.id, { jumpHost: e.target.value })}
                            placeholder="Jump Host optional (e.g. root@192.168.10.2)"
                            className="in-code px-2 py-1 text-[11px] text-text-mid outline-none focus:border-[#1cb0f6]"
                            title="Optional ProxyJump / bastion host"
                          />
                          <input
                            type="password"
                            value={pw}
                            onChange={e => vmCfg.setNodePassword(node.id, e.target.value)}
                            placeholder="VM Password (memory-only, optional)"
                            className="in-code px-2 py-1 text-[11px] text-text-mid outline-none focus:border-[#1cb0f6]"
                            title="Target VM SSH password (never saved to browser storage)"
                          />
                        </div>

                        {!!(node.jumpHost && node.jumpHost.trim()) && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 items-center">
                            <input
                              type="password"
                              value={jpw}
                              onChange={e => vmCfg.setNodeJumpPassword(node.id, e.target.value)}
                              placeholder="Jump Host Password (if different from VM)"
                              className="in-code px-2 py-1 text-[11px] text-text-mid outline-none focus:border-[#1cb0f6]"
                              title="Separate password for Jump Host (never saved to browser storage)"
                            />
                            <label className="flex items-center gap-1.5 text-[11px] text-text-mid cursor-pointer">
                              <input
                                type="checkbox"
                                checked={!!node.jumpViaExec}
                                onChange={e => updateNode(node.id, { jumpViaExec: e.target.checked })}
                                className="accent-[#58cc02]"
                              />
                              Chained SSH (jump host already has key to VM)
                            </label>
                          </div>
                        )}

                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => void runNodeTest(node)}
                            disabled={test?.testing || !node.sshTarget.trim()}
                            className="px-2.5 py-1 rounded-lg border border-[#1cb0f6]/60 text-[11px] font-bold text-[#1cb0f6] hover:bg-[#1cb0f6]/10 disabled:opacity-40"
                          >
                            {test?.testing ? 'Testing…' : 'Test SSH'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void runKeySetup(node)}
                            disabled={ks?.busy || !node.sshTarget.trim()}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#58cc02]/60 text-[11px] font-bold text-[#58cc02] hover:bg-[#58cc02]/10 disabled:opacity-40"
                            title="Generates local ~/.ssh/id_ed25519 if needed and installs it on this VM for passwordless login"
                          >
                            <Key size={11} /> {ks?.busy ? 'Setting up…' : '1-Click Setup SSH Key'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setAdvOpen(p => ({ ...p, [node.id]: !p[node.id] }))}
                            className="flex items-center gap-1 text-[11px] text-text-low hover:text-text-hi ml-auto"
                          >
                            Advanced <ChevronDown size={12} className={`transition-transform ${isAdv ? 'rotate-180' : ''}`} />
                          </button>
                        </div>

                        {isAdv && (
                          <div className="space-y-1.5 pt-1 border-t border-stroke/60">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                              <input
                                value={node.port ?? ''}
                                onChange={e => updateNode(node.id, { port: e.target.value })}
                                placeholder="port (optional)"
                                className="in-code px-2 py-1 text-[11px] text-text-mid outline-none focus:border-[#1cb0f6]"
                              />
                              <input
                                value={node.identityFile ?? ''}
                                onChange={e => updateNode(node.id, { identityFile: e.target.value })}
                                placeholder="-i ~/.ssh/id_ed25519"
                                className="in-code px-2 py-1 text-[11px] text-text-mid outline-none focus:border-[#1cb0f6]"
                              />
                              <input
                                value={node.extraArgs ?? ''}
                                onChange={e => updateNode(node.id, { extraArgs: e.target.value })}
                                placeholder="extra ssh args"
                                className="in-code px-2 py-1 text-[11px] text-text-mid outline-none focus:border-[#1cb0f6]"
                              />
                            </div>
                            <label className="flex items-center gap-2 text-[11px] text-text-mid cursor-pointer">
                              <input
                                type="checkbox"
                                checked={!!node.useSudo}
                                onChange={e => updateNode(node.id, { useSudo: e.target.checked })}
                                className="accent-[#58cc02]"
                              />
                              Use passwordless <code className="font-mono">sudo -n</code> (only needed for non-root SSH users)
                            </label>
                          </div>
                        )}

                        {ks && !ks.busy && (
                          <div className={`text-[11px] flex items-center gap-1.5 ${ks.ok ? 'text-[#58cc02]' : 'text-[#ffc800]'}`}>
                            {ks.ok ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                            {ks.text}
                          </div>
                        )}
                        {test && !test.testing && (
                          <div className={`text-[11px] flex items-center gap-1.5 ${test.ok ? 'text-[#58cc02]' : 'text-[#ff4b4b]'}`}>
                            {test.ok ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                            {test.ok
                              ? `${test.user}@${test.hostname} · ${test.os} (${test.kernel})`
                              : test.error || 'SSH connection failed'}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 text-xs text-text-mid border-t border-stroke pt-2.5">
                <span>
                  Real VM reboot on Quiz/Exam submit{' '}
                  <span className="text-text-low">(runs <code className="font-mono">systemctl reboot</code> &amp; waits for SSH; off = instant config persistence check)</span>
                </span>
                <input
                  type="checkbox"
                  checked={realRebootOnGrade}
                  onChange={e => setRealRebootOnGrade(e.target.checked)}
                  className="w-4 h-4 accent-[#58cc02] shrink-0"
                />
              </label>
            </div>
          )}
        </div>

        <div className="border-t-2 border-stroke pt-4 space-y-3">
          <label className="flex items-center justify-between gap-3 text-sm text-text-mid">
            <span>100% Strict Mode <span className="text-xs text-text-low">(require 100% to pass days)</span></span>
            <input type="checkbox" checked={progress.settings.strictMode} onChange={e => onChange({ ...progress, settings: { ...progress.settings, strictMode: e.target.checked } })} className="w-4 h-4 accent-[#58cc02]" />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm text-text-mid">
            <span className="flex items-center gap-1.5"><Unlock size={14} style={{ color: 'var(--color-duo-gold)' }} /> Instructor Unlock All Days <span className="text-xs text-text-low">(default OFF)</span></span>
            <input type="checkbox" checked={progress.settings.unlockAll} onChange={e => onChange({ ...progress, settings: { ...progress.settings, unlockAll: e.target.checked } })} className="w-4 h-4 accent-[#58cc02]" />
          </label>
        </div>

        <div className="border-t-2 border-stroke pt-4">
          <div className="flex items-center gap-2 text-sm font-extrabold text-text-hi mb-2"><KeyRound size={15} style={{ color: 'var(--color-duo-blue)' }} /> OpenRouter AI Coach <span className="text-xs font-normal text-text-low">(optional, BYOK — everything else works 100% offline)</span></div>
          <input value={key} onChange={e => setKey(e.target.value)} placeholder="sk-or-v1-…" className="in-code w-full px-3 py-2 text-sm text-text-hi outline-none focus:border-[#1cb0f6]" />
          <input value={model} onChange={e => setModel(e.target.value)} placeholder="model id e.g. anthropic/claude-3.5-haiku" className="in-code w-full px-3 py-2 text-sm text-text-hi outline-none focus:border-[#1cb0f6] mt-2" />
          <p className="text-xs text-text-low mt-1.5">The key is stored only in your browser. When set, an "Ask Coach" button appears in labs for extra explanations via OpenRouter.</p>
        </div>

        <div className="border-t-2 border-stroke pt-4">
          <div className="text-sm font-extrabold text-text-hi mb-2">Progress Backup</div>
          <div className="flex gap-2 flex-wrap">
            <Btn3D variant="slate" size="sm" onClick={doExport}><Download size={14} /> Export JSON</Btn3D>
            <label className="btn3d btn-slate btn-sm cursor-pointer">
              <Upload size={14} /> Import JSON
              <input type="file" accept=".json" className="hidden" onChange={e => e.target.files?.[0] && doImport(e.target.files[0])} />
            </label>
          </div>
          {importMsg && <div className="text-xs mt-1.5 text-text-mid">{importMsg}</div>}
        </div>

        <div className="border-t-2 border-stroke pt-3 text-[11px] text-text-low leading-relaxed">
          Independent study tool — not affiliated with or endorsed by Red Hat, Inc. Red Hat®, RHEL®, RHCSA®, and EX200 are trademarks of Red Hat, Inc. Practice scores do not guarantee passing the official exam.
        </div>

        <Btn3D variant="green" size="md" className="w-full" onClick={save}>Save Settings</Btn3D>
      </div>
    </div>
  );
}
