// Optional OpenRouter AI Coach (BYOK). Entire platform works 100% without it.
import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { RhelVM } from '../engine/virtualSystem';

export function coachEnabled(key: string): boolean { return key.length > 20; }

export function summarizeVm(vm: RhelVM): string {
  const users = Object.keys(vm.users).join(',');
  const groups = Object.keys(vm.groups).join(',');
  const files = Object.keys(vm.files).slice(0, 40).join(',');
  const mounts = Object.keys(vm.activeMounts).join(',');
  const svcs = Object.entries(vm.services).map(([k, v]) => `${k}:${v.active ? 'active' : 'stopped'}/${v.enabled ? 'enabled' : 'disabled'}`).join(',');
  const fw = Object.entries(vm.firewall.runtimeZones.public?.services ?? {}).length;
  return `hostname=${vm.hostname}; users=[${users}]; groups=[${groups}]; files=[${files}]; mounts=[${mounts}]; services=[${svcs}]; fwRules=${fw}; selinux=${vm.selinux.runtime}`;
}

export default function CoachButton({ prompt, vm, apiKey, model }: { prompt: string; vm: RhelVM | null; apiKey: string; model: string }) {
  const [answer, setAnswer] = useState('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  async function ask() {
    if (!vm) return;
    setLoading(true); setErr(''); setAnswer('');
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: 'You are an RHCA-level RHEL 10 coach for the EX200 exam. Give a CONCISE nudge (max 6 lines), never the full solution unless explicitly asked. Reference the exact command syntax to consider.' },
            { role: 'user', content: `Task: ${prompt}\n\nCurrent simulated system state: ${summarizeVm(vm)}\n\nGive a hint nudge.` },
          ],
          max_tokens: 250,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setAnswer(data.choices?.[0]?.message?.content ?? '(empty response)');
    } catch (e) {
      setErr(`Coach unavailable: ${(e as Error).message}. Everything else still works offline.`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="inline-flex flex-col gap-1">
      <button onClick={ask} disabled={loading}
        className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-violet-700 text-violet-300 hover:bg-violet-900/30 disabled:opacity-40">
        <Sparkles size={12} /> {loading ? 'thinking…' : 'Ask AI Coach'}
      </button>
      {err && <div className="text-[12px] text-amber-400">{err}</div>}
      {answer && <div className="text-xs text-violet-200 bg-violet-950/40 border border-violet-800 rounded-lg p-2 whitespace-pre-wrap">{answer}</div>}
    </div>
  );}
