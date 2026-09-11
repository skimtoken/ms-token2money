import React, { useEffect, useState } from 'react';
import { api, ProviderKey } from '../services/api';
import { Modal } from '../components/Modal';
import { 
  Plus, 
  KeyRound, 
  Play, 
  Pause, 
  Trash2, 
  CheckCircle2, 
  AlertCircle, 
  RefreshCw,
  Zap,
  Sliders,
  ExternalLink
} from 'lucide-react';

export const Keys: React.FC = () => {
  const [keys, setKeys] = useState<ProviderKey[]>([]);
  const [supportedProviders, setSupportedProviders] = useState<Array<{ id: string; name: string; defaultModels: string[] }>>([]);
  const [loading, setLoading] = useState(true);
  const [isAddOpen, setIsAddOpen] = useState(false);

  // Form State
  const [provider, setProvider] = useState('openai');
  const [apiKey, setApiKey] = useState('');
  const [keyName, setKeyName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [weight, setWeight] = useState(10);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; latencyMs?: number } | null>(null);
  const [testing, setTesting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const loadKeys = async () => {
    setLoading(true);
    try {
      const res = await api.getKeys();
      if (res.ok) {
        setKeys(res.keys);
        setSupportedProviders(res.supported_providers);
      }
    } catch (err) {
      console.error('Failed to load keys:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadKeys();
  }, []);

  const handleTest = async () => {
    if (!apiKey) {
      setFormError('Please enter an API Key first');
      return;
    }
    setFormError('');
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testKey({ provider, api_key: apiKey, base_url: baseUrl });
      setTestResult({ ok: res.ok, message: res.message, latencyMs: res.latencyMs });
    } catch (err: any) {
      setTestResult({ ok: false, message: err.message || 'Verification failed' });
    } finally {
      setTesting(false);
    }
  };

  const handleAddKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!apiKey) {
      setFormError('API Key is required');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.addKey({
        provider,
        api_key: apiKey,
        key_name: keyName,
        base_url: baseUrl,
        weight,
        verify_now: true,
      });
      if (res.ok) {
        setIsAddOpen(false);
        setApiKey('');
        setKeyName('');
        setBaseUrl('');
        setTestResult(null);
        await loadKeys();
      }
    } catch (err: any) {
      setFormError(err.message || 'Failed to add key');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (id: string) => {
    try {
      await api.toggleKey(id);
      await loadKeys();
    } catch (err) {
      console.error('Failed to toggle key:', err);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to remove this key from the pool? Accumulated earnings remain in your account.')) {
      return;
    }
    try {
      await api.deleteKey(id);
      await loadKeys();
    } catch (err) {
      console.error('Failed to delete key:', err);
    }
  };

  return (
    <div className="space-y-6 p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">Contributed API Keys</h1>
          <p className="text-xs text-slate-400 mt-1">
            Register your official AI keys. Traffic is load-balanced and rewarded at market rates.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={loadKeys}
            className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-white transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={() => setIsAddOpen(true)}
            className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:opacity-95 transition shadow-lg shadow-emerald-500/20"
          >
            <Plus className="h-4 w-4" />
            Add API Key
          </button>
        </div>
      </div>

      {/* Keys Table / List */}
      <div className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/60 shadow-xl backdrop-blur-md">
        {keys.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-800/80 text-emerald-400 mb-3">
              <KeyRound className="h-7 w-7" />
            </div>
            <h3 className="text-base font-bold text-white mb-1">No API Keys Contributed Yet</h3>
            <p className="text-xs text-slate-400 max-w-md mb-6">
              Add your OpenAI, Claude, DeepSeek, or Gemini API keys to join the global token pool and start earning daily crypto payouts.
            </p>
            <button
              onClick={() => setIsAddOpen(true)}
              className="flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition"
            >
              <Plus className="h-4 w-4" /> Add Your First Key
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/50 font-semibold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-3.5 px-4">Provider / Label</th>
                  <th className="py-3.5 px-4">API Key Mask</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4">Weight</th>
                  <th className="py-3.5 px-4">Processed Tokens</th>
                  <th className="py-3.5 px-4">USD Earned</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {keys.map((k) => (
                  <tr key={k.id} className="transition hover:bg-slate-850/50">
                    <td className="py-4 px-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-800 font-bold text-[10px] text-emerald-400 uppercase">
                          {k.provider.slice(0, 3)}
                        </div>
                        <div>
                          <div className="font-bold text-white">{k.key_name || `${k.provider.toUpperCase()} Key`}</div>
                          <div className="text-[11px] text-slate-400 capitalize">{k.provider}</div>
                        </div>
                      </div>
                    </td>

                    <td className="py-4 px-4 font-mono font-medium text-slate-300">
                      {k.key_mask}
                    </td>

                    <td className="py-4 px-4">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        k.status === 'active'
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                          : k.status === 'paused'
                          ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                          : 'bg-red-500/10 text-red-400 border border-red-500/20'
                      }`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${
                          k.status === 'active' ? 'bg-emerald-400' : k.status === 'paused' ? 'bg-amber-400' : 'bg-red-400'
                        }`}></span>
                        {k.status}
                      </span>
                      {k.last_error && (
                        <div className="text-[10px] text-red-400 mt-1 max-w-xs truncate" title={k.last_error}>
                          {k.last_error}
                        </div>
                      )}
                    </td>

                    <td className="py-4 px-4 font-mono text-slate-300">
                      {k.weight}x
                    </td>

                    <td className="py-4 px-4 font-mono text-slate-300">
                      <div>{(k.total_tokens / 1000).toFixed(1)}k tokens</div>
                      <div className="text-[10px] text-slate-500">{k.total_requests} calls</div>
                    </td>

                    <td className="py-4 px-4 font-mono font-extrabold text-emerald-400">
                      +$${Number(k.total_earned_usd).toFixed(4)}
                    </td>

                    <td className="py-4 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => handleToggle(k.id)}
                          title={k.status === 'active' ? 'Pause Key' : 'Resume Key'}
                          className={`rounded-lg p-1.5 transition ${
                            k.status === 'active'
                              ? 'text-amber-400 hover:bg-amber-500/10'
                              : 'text-emerald-400 hover:bg-emerald-500/10'
                          }`}
                        >
                          {k.status === 'active' ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                        </button>
                        <button
                          onClick={() => handleDelete(k.id)}
                          title="Delete Key"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-red-500/10 hover:text-red-400 transition"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Key Modal */}
      <Modal isOpen={isAddOpen} onClose={() => setIsAddOpen(false)} title="Contribute API Key to Pool">
        <form onSubmit={handleAddKey} className="space-y-4">
          {formError && (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">AI Provider</label>
            <select
              value={provider}
              onChange={(e) => {
                setProvider(e.target.value);
                setTestResult(null);
              }}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
            >
              <option value="openai">OpenAI Official (GPT-4o, o1, o3-mini)</option>
              <option value="anthropic">Anthropic Claude (Claude 3.5 Sonnet / Haiku)</option>
              <option value="deepseek">DeepSeek Official (DeepSeek V3 / R1)</option>
              <option value="gemini">Google Gemini (Gemini 2.0 Flash / Pro)</option>
              <option value="openrouter">OpenRouter API</option>
              <option value="groq">Groq (Llama-3.3)</option>
              <option value="custom">Custom Compatible OpenAI Endpoint</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">API Key String</label>
            <div className="relative">
              <input
                type="password"
                required
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  setTestResult(null);
                }}
                placeholder="sk-proj-... / sk-ant-..."
                className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 font-mono text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Key Label (Optional)</label>
            <input
              type="text"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="e.g. My Tier 4 OpenAI Key"
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {provider === 'custom' && (
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Base URL</label>
              <input
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.myproxy.com/v1"
                className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          )}

          <div>
            <div className="flex justify-between items-center text-xs font-semibold text-slate-300 mb-1.5">
              <span>Pool Scheduling Weight:</span>
              <span className="font-mono text-emerald-400 font-bold">{weight}x</span>
            </div>
            <input
              type="range"
              min="1"
              max="100"
              value={weight}
              onChange={(e) => setWeight(Number(e.target.value))}
              className="w-full accent-emerald-500 cursor-pointer"
            />
          </div>

          {/* Test connection output */}
          {testResult && (
            <div className={`flex items-center gap-2 rounded-xl p-3 text-xs border ${
              testResult.ok
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-red-500/30 bg-red-500/10 text-red-400'
            }`}>
              {testResult.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
              <span>{testResult.message} {testResult.latencyMs ? `(${testResult.latencyMs}ms)` : ''}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || !apiKey}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50 transition"
            >
              {testing ? 'Verifying...' : 'Test Key'}
            </button>

            <button
              type="submit"
              disabled={submitting || !apiKey}
              className="flex-1 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 py-2.5 text-xs font-bold text-slate-950 hover:opacity-90 disabled:opacity-50 transition shadow-lg shadow-emerald-500/20"
            >
              {submitting ? 'Saving...' : 'Contribute to Pool'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
