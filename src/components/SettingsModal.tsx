import { useState } from 'react';
import { X, Download, Upload, KeyRound, Unlock } from 'lucide-react';
import type { Progress } from '../store';
import { exportProgress, importProgress } from '../store';
import { Btn3D } from './ui';

interface Props {
  progress: Progress;
  onChange: (p: Progress) => void;
  onClose: () => void;
}

export default function SettingsModal({ progress, onChange, onClose }: Props) {
  const [key, setKey] = useState(progress.settings.openRouterKey);
  const [model, setModel] = useState(progress.settings.openRouterModel);
  const [importMsg, setImportMsg] = useState('');

  function save() {
    onChange({ ...progress, settings: { ...progress.settings, openRouterKey: key, openRouterModel: model } });
    onClose();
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
      <div className="card3d w-full max-w-lg p-5 space-y-5 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black text-text-hi">Settings</h2>
          <button onClick={onClose} className="p-1 rounded text-text-low hover:text-text-hi"><X size={18} /></button>
        </div>

        <div className="space-y-3">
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

        <Btn3D variant="green" size="md" className="w-full" onClick={save}>Save Settings</Btn3D>
      </div>
    </div>
  );
}
