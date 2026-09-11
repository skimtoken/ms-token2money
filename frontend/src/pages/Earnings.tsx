import React, { useEffect, useState } from 'react';
import { api, UsageLog } from '../services/api';
import { 
  TrendingUp, 
  Activity, 
  Clock, 
  DollarSign, 
  RefreshCw, 
  ChevronLeft, 
  ChevronRight,
  Database
} from 'lucide-react';

export const Earnings: React.FC = () => {
  const [logs, setLogs] = useState<UsageLog[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadLogs = async (p = 1) => {
    setLoading(true);
    try {
      const res = await api.getUsageLogs(p, 20);
      if (res.ok) {
        setLogs(res.logs);
        setPage(res.pagination.page);
        setTotalPages(res.pagination.total_pages);
        setTotalCount(res.pagination.total);
      }
    } catch (err) {
      console.error('Failed to load usage logs:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs(page);
  }, [page]);

  return (
    <div className="space-y-6 p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">Earnings & Invocation Logs</h1>
          <p className="text-xs text-slate-400 mt-1">
            Real-time granular audit trail of every API call processed by your contributed keys.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => loadLogs(page)}
            className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-white transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Logs
          </button>
        </div>
      </div>

      {/* Usage Table */}
      <div className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/60 shadow-xl backdrop-blur-md">
        {logs.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-800/80 text-emerald-400 mb-3">
              <Database className="h-7 w-7" />
            </div>
            <h3 className="text-base font-bold text-white mb-1">No Invocation Records Yet</h3>
            <p className="text-xs text-slate-400 max-w-md">
              As consumers send requests to the token2money pool matching your active keys, execution logs and earnings will stream in live.
            </p>
          </div>
        ) : (
          <div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-950/50 font-semibold uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="py-3.5 px-4">Time</th>
                    <th className="py-3.5 px-4">Model / Provider</th>
                    <th className="py-3.5 px-4">Key In Use</th>
                    <th className="py-3.5 px-4">Prompt Tokens</th>
                    <th className="py-3.5 px-4">Completion Tokens</th>
                    <th className="py-3.5 px-4">Latency</th>
                    <th className="py-3.5 px-4 text-right">USD Output</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {logs.map((log) => (
                    <tr key={log.id} className="transition hover:bg-slate-850/50">
                      <td className="py-3.5 px-4 font-mono text-slate-400 whitespace-nowrap">
                        {new Date(log.request_time).toLocaleString()}
                      </td>

                      <td className="py-3.5 px-4 font-bold text-white">
                        <div className="flex items-center gap-1.5">
                          <span>{log.model}</span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] uppercase text-emerald-400 font-mono">
                            {log.provider}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-400">
                        {log.key_name || log.key_mask || 'Pooled Key'}
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-300">
                        {log.prompt_tokens.toLocaleString()}
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-300">
                        {log.completion_tokens.toLocaleString()}
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-400">
                        {log.latency_ms}ms
                      </td>

                      <td className="py-3.5 px-4 font-mono font-extrabold text-emerald-400 text-right">
                        +$${Number(log.earned_usd).toFixed(6)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            <div className="flex items-center justify-between border-t border-slate-800 px-4 py-3 text-xs text-slate-400">
              <div>
                Showing page <span className="font-bold text-white">{page}</span> of{' '}
                <span className="font-bold text-white">{totalPages || 1}</span> ({totalCount} total events)
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1 || loading}
                  className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:opacity-40 transition"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Prev
                </button>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages || loading}
                  className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:opacity-40 transition"
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
