import React, { useState } from 'react';
import { FileCode2, Copy, Check, Terminal, ExternalLink, ShieldCheck, Zap } from 'lucide-react';

export const PoolDocs: React.FC = () => {
  const [copied, setCopied] = useState<string | null>(null);

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 2000);
  };

  const curlExample = `curl https://token2money.com/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_T2M_TOKEN" \\
  -d '{
    "model": "gpt-4o",
    "messages": [{"role": "user", "content": "Hello, world!"}]
  }'`;

  const pythonExample = `from openai import OpenAI

client = OpenAI(
    base_url="https://token2money.com/v1",
    api_key="YOUR_T2M_TOKEN", # or public pool token
)

response = client.chat.completions.create(
    model="gpt-4o",
    messages=[{"role": "user", "content": "Explain quantum computing in one sentence."}],
)
print(response.choices[0].message.content)`;

  const nodeExample = `import OpenAI from 'openai';

const client = new OpenAI({
  baseURL: 'https://token2money.com/v1',
  apiKey: 'YOUR_T2M_TOKEN',
});

const chatCompletion = await client.chat.completions.create({
  messages: [{ role: 'user', content: 'Say hello!' }],
  model: 'gpt-4o',
});
console.log(chatCompletion.choices[0].message.content);`;

  return (
    <div className="space-y-8 p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-black text-white tracking-tight">Key Pool & Gateway Architecture</h1>
        <p className="text-xs text-slate-400 mt-1">
          Learn how Token2Money aggregates contributed API keys into an ultra-reliable, high-throughput AI gateway.
        </p>
      </div>

      {/* Architecture Highlights */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 shadow-lg">
          <div className="flex items-center gap-2 font-bold text-emerald-400 text-sm mb-1.5">
            <Zap className="h-4 w-4" /> Weighted Load Balancing
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Traffic is dynamically distributed across contributor keys using least-connections and weight scheduling to prevent individual key rate limits.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 shadow-lg">
          <div className="flex items-center gap-2 font-bold text-blue-400 text-sm mb-1.5">
            <ShieldCheck className="h-4 w-4" /> Automatic Health Check & Failover
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            If a key hits 429 rate limit or 401 expiration, the gateway instantly reroutes the request to another live key in the pool with zero client disruption.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 shadow-lg">
          <div className="flex items-center gap-2 font-bold text-purple-400 text-sm mb-1.5">
            <FileCode2 className="h-4 w-4" /> 100% OpenAI Compatible
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Supports standard <span className="font-mono text-slate-200">/v1/chat/completions</span> and <span className="font-mono text-slate-200">/v1/models</span> formats for official OpenAI, LangChain, LlamaIndex, and curl clients.
          </p>
        </div>
      </div>

      {/* Code Examples */}
      <div className="space-y-6">
        {/* cURL */}
        <div className="rounded-3xl border border-slate-800 bg-[#0c121e] p-6 shadow-xl">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-300">
              <Terminal className="h-4 w-4 text-emerald-400" /> cURL Example
            </div>
            <button
              onClick={() => copyToClipboard(curlExample, 'curl')}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-700 transition"
            >
              {copied === 'curl' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied === 'curl' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-2xl bg-[#070b13] p-4 font-mono text-xs text-emerald-400">
            {curlExample}
          </pre>
        </div>

        {/* Python */}
        <div className="rounded-3xl border border-slate-800 bg-[#0c121e] p-6 shadow-xl">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-300">
              <Terminal className="h-4 w-4 text-blue-400" /> Python (Official OpenAI SDK)
            </div>
            <button
              onClick={() => copyToClipboard(pythonExample, 'python')}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-700 transition"
            >
              {copied === 'python' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied === 'python' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-2xl bg-[#070b13] p-4 font-mono text-xs text-blue-300">
            {pythonExample}
          </pre>
        </div>

        {/* Node.js */}
        <div className="rounded-3xl border border-slate-800 bg-[#0c121e] p-6 shadow-xl">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-300">
              <Terminal className="h-4 w-4 text-amber-400" /> Node.js (OpenAI SDK)
            </div>
            <button
              onClick={() => copyToClipboard(nodeExample, 'node')}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-700 transition"
            >
              {copied === 'node' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied === 'node' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-2xl bg-[#070b13] p-4 font-mono text-xs text-amber-300">
            {nodeExample}
          </pre>
        </div>
      </div>
    </div>
  );
};
