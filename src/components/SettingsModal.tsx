import { useState } from 'react';
import {
  X, Download, Upload, KeyRound, Unlock, Server, Monitor, Plus, Trash2,
  CheckCircle2, AlertCircle, RefreshCw, Copy, Key, FileText, ChevronDown, Lock,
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

  // Shared Jump Host state (initialized from first node that has one)
  const initialJump = progress.settings.vmNodes.find(n => n.jumpHost?.trim())?.jumpHost ?? '';
  const [useJumpHost, setUseJumpHost] = useState(!!initialJump);
  const [sharedJumpHost, setSharedJumpHost] = useState(initialJump);
  const [jumpPassword, setJumpPassword] = useState(
    Object.values(vmCfg.nodeJumpPasswords).find(Boolean) ?? '',
  );
  const [jumpPromptOpen, setJumpPromptOpen] = useState(false);
  const [jumpStatus, setJumpStatus] = useState<(VmTestResult & { testing?: boolean; note?: string }) | null>(null);

  const [bridgeStatus, setBridgeStatus] = useState<BridgeHealth | null>(null);
  const [checkingBridge, setCheckingBridge] = useState(false);
  const [bridgeToolsOpen, setBridgeToolsOpen] = useState(false);

  const [nodeTests, setNodeTests] = useState<Record<string, VmTestResult & { testing?: boolean; note?: string }>>({});
  const [pwPromptOpen, setPwPromptOpen] = useState<Record<string, boolean>>({});
  const [advOpen, setAdvOpen] = useState<Record<string, boolean>>({});
  const [sshCfgMsg, setSshCfgMsg] = useState('');
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [importMsg, setImportMsg] = useState('');
  const bridgeCmds = getBridgeLaunchCommands();

  function effectiveJump(): string {
    return useJumpHost ? sharedJumpHost.trim() : '';
  }

  function applyJumpToNodes(nodes: VmNodeConfig[]): VmNodeConfig[] {
    const jh = effectiveJump();
    return nodes.map(n => ({ ...n, jumpHost: jh }));
  }

  function save() {
    const cleanNodes = applyJumpToNodes(vmNodes).filter(n => n.label.trim() || n.sshTarget.trim());
    const finalNodes = cleanNodes.length ? cleanNodes : defaultVmNodes();
    const validActive = finalNodes.some(n => n.id === activeNodeId) ? activeNodeId : finalNodes[0].id;
    // Propagate shared jump password in memory for all nodes
    if (jumpPassword) {
      for (const n of finalNodes) vmCfg.setNodeJumpPassword(n.id, jumpPassword);
    }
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

  function runtimeNode(node: VmNodeConfig, overridePw?: string) {
    return {
      ...node,
      jumpHost: effectiveJump(),
      password: overridePw !== undefined ? overridePw : (vmCfg.nodePasswords[node.id] || ''),
      jumpPassword: jumpPassword || '',
    };
  }

  /** Step 1: Connect to the shared Jump Host (asks for password inline if needed) */
  async function connectJumpHost(installKey = false) {
    const target = sharedJumpHost.trim();
    if (!target) return;
    setJumpStatus({ ok: false, testing: true });
    const jumpNode = {
      id: 'shared-jump',
      label: 'jump',
      sshTarget: target,
      password: jumpPassword || '',
    };
    if (installKey && jumpPassword) {
      const ks = await setupVmSshKey(vmBridgeUrl, vmBridgeToken, jumpNode);
      if (!ks.ok) {
        setJumpStatus({ ok: false, testing: false, error: ks.error || 'Key install failed' });
        return;
      }
      const verify = await testVmNode(vmBridgeUrl, vmBridgeToken, { ...jumpNode, password: '' });
      setJumpStatus({
        ...verify,
        testing: false,
        note: ks.passwordless ? 'SSH key installed on Jump Host — no password needed next time!' : ks.note,
      });
      if (verify.ok) setJumpPromptOpen(false);
      return;
    }

    const res = await testVmNode(vmBridgeUrl, vmBridgeToken, jumpNode);
    setJumpStatus({ ...res, testing: false });
    if (res.ok) {
      setJumpPromptOpen(false);
    } else if (res.needsPassword) {
      setJumpPromptOpen(true);
    }
  }

  /** Step 2: Connect to a lab VM (auto-detects chained SSH, asks for password inline if needed) */
  async function connectVmNode(node: VmNodeConfig, installKey = false) {
    if (!node.sshTarget.trim()) return;
    setNodeTests(prev => ({ ...prev, [node.id]: { ok: false, testing: true } }));
    const rn = runtimeNode(node);

    if (installKey && (rn.password || rn.jumpPassword)) {
      const ks = await setupVmSshKey(vmBridgeUrl, vmBridgeToken, rn);
      if (!ks.ok) {
        setNodeTests(prev => ({ ...prev, [node.id]: { ok: false, testing: false, error: ks.error || 'SSH key setup failed' } }));
        return;
      }
      const res = await testVmNode(vmBridgeUrl, vmBridgeToken, rn);
      if (res.suggestedJumpViaExec) updateNode(node.id, { jumpViaExec: true });
      setNodeTests(prev => ({
        ...prev,
        [node.id]: {
          ...res,
          testing: false,
          note: ks.passwordless ? 'Connected & SSH key saved!' : ks.note,
        },
      }));
      if (res.ok) setPwPromptOpen(prev => ({ ...prev, [node.id]: false }));
      return;
    }

    const res = await testVmNode(vmBridgeUrl, vmBridgeToken, rn);
    if (res.ok && res.suggestedJumpViaExec) {
      updateNode(node.id, { jumpViaExec: true });
    }
    setNodeTests(prev => ({
      ...prev,
      [node.id]: {
        ...res,
        testing: false,
        note: res.suggestedJumpViaExec ? 'Connected via Jump Host keys automatically!' : undefined,
      },
    }));
    if (res.ok) {
      setPwPromptOpen(prev => ({ ...prev, [node.id]: false }));
    } else if (res.needsPassword) {
      setPwPromptOpen(prev => ({ ...prev, [node.id]: true }));
    }
  }

  async function writeSshConfigToDisk() {
    setSshCfgMsg('Writing ~/.ssh/config…');
    const res = await saveManagedSshConfig(vmBridgeUrl, vmBridgeToken, applyJumpToNodes(vmNodes));
    setSshCfgMsg(res.ok ? `✓ Saved Host blocks to ${res.path}` : `✗ ${res.error}`);
  }

  function updateNode(id: string, patch: Partial<VmNodeConfig>) {
    setVmNodes(prev => prev.map(n => (n.id === id ? { ...n, ...patch } : n)));
  }

  function addNode() {
    const idx = vmNodes.length + 1;
    const id = `node${idx}-${Math.random().toString(36).slice(2, 5)}`;
    setVmNodes(prev => [
      ...prev,
      { id, label: `node${idx}`, sshTarget: '', user: 'root', jumpHost: effectiveJump(), port: '', identityFile: '', extraArgs: '', useSudo: false },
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
                Connect real VMs step-by-step: optional Jump Host first, then your VMs.
              </div>
            </button>
          </div>

          {executionMode === 'ssh' && (
            <div className="rounded-xl border-2 border-stroke bg-surface-raised p-3.5 space-y-4">
              {/* STEP 1: Local Bridge */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-text-hi">Step 1 · Local SSH Bridge</span>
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
                      onClick={() => setBridgeToolsOpen(o => !o)}
                      className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded border border-stroke text-text-mid hover:text-text-hi"
                    >
                      Bridge URL / Commands <ChevronDown size={11} className={`transition-transform ${bridgeToolsOpen ? 'rotate-180' : ''}`} />
                    </button>
                    <Btn3D variant="blue" size="sm" onClick={() => void runBridgeCheck()} disabled={checkingBridge}>
                      <RefreshCw size={12} className={checkingBridge ? 'animate-spin' : ''} /> Test Bridge
                    </Btn3D>
                  </div>
                </div>
                {bridgeToolsOpen && (
                  <div className="rounded-lg border border-stroke bg-surface p-2.5 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        value={vmBridgeUrl}
                        onChange={e => setVmBridgeUrl(e.target.value)}
                        placeholder="http://127.0.0.1:8787"
                        className="in-code sm:col-span-2 px-2.5 py-1 text-xs text-text-hi outline-none focus:border-[#1cb0f6]"
                      />
                      <input
                        value={vmBridgeToken}
                        onChange={e => setVmBridgeToken(e.target.value)}
                        placeholder="optional token"
                        className="in-code px-2.5 py-1 text-xs text-text-hi outline-none focus:border-[#1cb0f6]"
                      />
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button type="button" onClick={() => copyText('npm', 'npm run vm-bridge')} className="flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded border border-stroke text-text-mid hover:text-text-hi">
                        <Copy size={11} /> {copiedCmd === 'npm' ? 'copied!' : 'npm run vm-bridge'}
                      </button>
                      <button type="button" onClick={() => copyText('unix', bridgeCmds.unix)} className="flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded border border-stroke text-text-mid hover:text-text-hi">
                        <Copy size={11} /> {copiedCmd === 'unix' ? 'copied!' : 'macOS/Linux curl'}
                      </button>
                      <button type="button" onClick={() => copyText('ps', bridgeCmds.powershell)} className="flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded border border-stroke text-text-mid hover:text-text-hi">
                        <Copy size={11} /> {copiedCmd === 'ps' ? 'copied!' : 'Windows PowerShell'}
                      </button>
                    </div>
                  </div>
                )}
                {bridgeStatus && (
                  <div className={`flex items-center gap-1.5 text-xs ${bridgeStatus.ok ? 'text-[#58cc02]' : 'text-[#ff4b4b]'}`}>
                    {bridgeStatus.ok ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
                    {bridgeStatus.ok
                      ? `Bridge online (${bridgeStatus.platform}, ssh: ${bridgeStatus.sshBin})`
                      : `Bridge offline — start it with "npm run vm-bridge" or download vm-bridge.mjs and run "node vm-bridge.mjs"`}
                  </div>
                )}
              </div>

              {/* STEP 2: Optional Shared Jump Host */}
              <div className="border-t border-stroke pt-3 space-y-2">
                <label className="flex items-center gap-2 text-xs font-extrabold text-text-hi cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useJumpHost}
                    onChange={e => setUseJumpHost(e.target.checked)}
                    className="w-4 h-4 accent-[#58cc02]"
                  />
                  Step 2 · Connect through a Jump Host / Bastion (optional — applies to all VMs below)
                </label>

                {useJumpHost && (
                  <div className="rounded-xl border border-stroke bg-surface p-2.5 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <input
                        value={sharedJumpHost}
                        onChange={e => setSharedJumpHost(e.target.value)}
                        placeholder="user@jump-ip (e.g. ananas@192.168.10.2)"
                        className="in-code flex-1 min-w-[200px] px-2.5 py-1.5 text-xs text-text-hi outline-none focus:border-[#1cb0f6]"
                      />
                      <Btn3D
                        variant="blue"
                        size="sm"
                        disabled={jumpStatus?.testing || !sharedJumpHost.trim()}
                        onClick={() => void connectJumpHost(false)}
                      >
                        {jumpStatus?.testing ? 'Connecting…' : 'Connect Jump Host'}
                      </Btn3D>
                    </div>

                    {jumpPromptOpen && (
                      <div className="rounded-lg border border-[#ffc800]/60 bg-[#ffc800]/10 p-2.5 space-y-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#ffc800]">
                          <Lock size={12} /> Password required for <code className="font-mono">{sharedJumpHost}</code>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <input
                            type="password"
                            autoFocus
                            value={jumpPassword}
                            onChange={e => setJumpPassword(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') void connectJumpHost(true); }}
                            placeholder="Enter jump host password…"
                            className="in-code flex-1 min-w-[160px] px-2.5 py-1 text-xs text-text-hi outline-none focus:border-[#1cb0f6]"
                          />
                          <button
                            type="button"
                            disabled={!jumpPassword || jumpStatus?.testing}
                            onClick={() => void connectJumpHost(true)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#58cc02] text-[#0b2410] text-xs font-extrabold disabled:opacity-40"
                          >
                            <Key size={12} /> Connect &amp; Save Key
                          </button>
                          <button
                            type="button"
                            disabled={!jumpPassword || jumpStatus?.testing}
                            onClick={() => void connectJumpHost(false)}
                            className="px-2.5 py-1 rounded-lg border border-stroke text-xs text-text-mid hover:text-text-hi disabled:opacity-40"
                          >
                            Just Connect
                          </button>
                        </div>
                      </div>
                    )}

                    {jumpStatus && !jumpStatus.testing && (
                      <div className={`text-[11px] flex items-center gap-1.5 ${jumpStatus.ok ? 'text-[#58cc02]' : 'text-[#ff4b4b]'}`}>
                        {jumpStatus.ok ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                        {jumpStatus.ok
                          ? `Jump host connected (${jumpStatus.user}@${jumpStatus.hostname})${jumpStatus.note ? ` · ${jumpStatus.note}` : ''}`
                          : jumpStatus.needsPassword
                            ? 'Enter your jump host password above and click Connect & Save Key.'
                            : (jumpStatus.error || 'Jump host connection failed')}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* STEP 3: Your VMs */}
              <div className="border-t border-stroke pt-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-text-hi">
                    Step 3 · Your Lab VMs {useJumpHost && sharedJumpHost.trim() ? `(via ${sharedJumpHost.trim()})` : ''}
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => void writeSshConfigToDisk()}
                      className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded border border-stroke text-text-mid hover:text-text-hi"
                      title="Optionally generate clean Host entries in ~/.ssh/config"
                    >
                      <FileText size={11} /> Save ~/.ssh/config
                    </button>
                    <Btn3D variant="slate" size="sm" onClick={addNode}>
                      <Plus size={12} /> Add VM
                    </Btn3D>
                  </div>
                </div>
                {sshCfgMsg && <div className="text-[11px] text-text-mid">{sshCfgMsg}</div>}

                <div className="space-y-2.5">
                  {vmNodes.map(node => {
                    const test = nodeTests[node.id];
                    const isActive = activeNodeId === node.id;
                    const pw = vmCfg.nodePasswords[node.id] ?? '';
                    const askPw = !!pwPromptOpen[node.id];
                    const isAdv = !!advOpen[node.id];
                    const displayTarget = node.user?.trim() && !node.sshTarget.includes('@')
                      ? `${node.user.trim()}@${node.sshTarget.trim()}`
                      : node.sshTarget.trim();

                    return (
                      <div key={node.id} className={`rounded-xl border p-2.5 space-y-2 ${isActive ? 'border-[#58cc02]/70 bg-[#58cc02]/5' : 'border-stroke bg-surface'}`}>
                        <div className="flex items-center gap-2 flex-wrap">
                          <label className="flex items-center gap-1 text-xs font-bold text-text-hi cursor-pointer" title="Default active node">
                            <input
                              type="radio"
                              name="activeVmNode"
                              checked={isActive}
                              onChange={() => setActiveNodeId(node.id)}
                              className="accent-[#58cc02]"
                            />
                          </label>
                          <input
                            value={node.label}
                            onChange={e => updateNode(node.id, { label: e.target.value })}
                            placeholder="node1"
                            className="in-code w-20 px-2 py-1 text-xs text-text-hi outline-none focus:border-[#1cb0f6]"
                            title="Display name (e.g. node1)"
                          />
                          <input
                            value={node.user ?? ''}
                            onChange={e => updateNode(node.id, { user: e.target.value })}
                            placeholder="root"
                            className="in-code w-20 px-2 py-1 text-xs text-text-hi outline-none focus:border-[#1cb0f6]"
                            title="VM SSH username (e.g. root)"
                          />
                          <input
                            value={node.sshTarget}
                            onChange={e => updateNode(node.id, { sshTarget: e.target.value })}
                            placeholder="VM IP or alias (e.g. 172.16.0.111)"
                            className="in-code flex-1 min-w-[140px] px-2 py-1 text-xs text-text-hi outline-none focus:border-[#1cb0f6]"
                            title="VM IP address or ~/.ssh/config alias"
                          />
                          <Btn3D
                            variant="green"
                            size="sm"
                            onClick={() => void connectVmNode(node, false)}
                            disabled={test?.testing || !node.sshTarget.trim()}
                          >
                            {test?.testing ? 'Connecting…' : 'Connect'}
                          </Btn3D>
                          <button
                            type="button"
                            onClick={() => setAdvOpen(p => ({ ...p, [node.id]: !p[node.id] }))}
                            className="p-1 text-text-low hover:text-text-hi"
                            title="Advanced SSH options"
                          >
                            <ChevronDown size={13} className={`transition-transform ${isAdv ? 'rotate-180' : ''}`} />
                          </button>
                          {vmNodes.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeNode(node.id)}
                              className="p-1 text-text-low hover:text-[#ff4b4b]"
                              title="Remove VM"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>

                        {/* Inline password prompt — only appears when VM asks for a password! */}
                        {askPw && (
                          <div className="rounded-lg border border-[#ffc800]/60 bg-[#ffc800]/10 p-2.5 space-y-2">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-[#ffc800]">
                              <Lock size={12} /> Password required for <code className="font-mono">{displayTarget}</code>
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <input
                                type="password"
                                autoFocus
                                value={pw}
                                onChange={e => vmCfg.setNodePassword(node.id, e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') void connectVmNode(node, true); }}
                                placeholder={`Enter password for ${displayTarget}…`}
                                className="in-code flex-1 min-w-[160px] px-2.5 py-1 text-xs text-text-hi outline-none focus:border-[#1cb0f6]"
                              />
                              <button
                                type="button"
                                disabled={!pw || test?.testing}
                                onClick={() => void connectVmNode(node, true)}
                                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#58cc02] text-[#0b2410] text-xs font-extrabold disabled:opacity-40"
                              >
                                <Key size={12} /> Connect &amp; Save Key
                              </button>
                              <button
                                type="button"
                                disabled={!pw || test?.testing}
                                onClick={() => void connectVmNode(node, false)}
                                className="px-2.5 py-1 rounded-lg border border-stroke text-xs text-text-mid hover:text-text-hi disabled:opacity-40"
                              >
                                Just Connect
                              </button>
                            </div>
                            <div className="text-[11px] text-text-low">
                              Tip: Password is kept in memory only (never saved to browser storage). Clicking <strong>Connect &amp; Save Key</strong> installs your SSH key so future connections are automatic.
                            </div>
                          </div>
                        )}

                        {isAdv && (
                          <div className="space-y-1.5 pt-1.5 border-t border-stroke/60">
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
                            <div className="flex items-center gap-4 flex-wrap">
                              <label className="flex items-center gap-1.5 text-[11px] text-text-mid cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={!!node.jumpViaExec}
                                  onChange={e => updateNode(node.id, { jumpViaExec: e.target.checked })}
                                  className="accent-[#58cc02]"
                                />
                                Chained SSH (use jump host&apos;s keys)
                              </label>
                              <label className="flex items-center gap-1.5 text-[11px] text-text-mid cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={!!node.useSudo}
                                  onChange={e => updateNode(node.id, { useSudo: e.target.checked })}
                                  className="accent-[#58cc02]"
                                />
                                Use <code className="font-mono">sudo -n</code> (non-root user)
                              </label>
                            </div>
                          </div>
                        )}

                        {test && !test.testing && (
                          <div className={`text-[11px] flex items-center gap-1.5 ${test.ok ? 'text-[#58cc02]' : 'text-[#ff4b4b]'}`}>
                            {test.ok ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                            {test.ok
                              ? `${test.user}@${test.hostname} · ${test.os} (${test.kernel})${test.note ? ` · ${test.note}` : ''}`
                              : test.needsPassword
                                ? `Auth needed for ${displayTarget} — enter the password above.`
                                : (test.error || 'SSH connection failed')}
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
                  <span className="text-text-low">(runs <code className="font-mono">systemctl reboot</code> &amp; waits for SSH)</span>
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
