# Token2Money (token2money.com)

**Token2Money** 是一个面向个人与机构开发者的 **AI API Key 号池变现与加密货币收益结算平台**。

用户可以自由注册账号，绑定加密货币提现钱包（USDT TRC20/ERC20、USDC、Polygon、Solana、TON、Bitcoin），并登记贡献自己的 OpenAI 官方 Key、Claude Key、DeepSeek Key 等。平台将这些 Key 汇聚入智能号池，根据调用量统计 Token 产出并以美金结算，支持一键提现至用户的加密货币钱包。

---

## 核心特性

1. **开放注册（Open Auth）**
   - 独立用户鉴权系统，无需内部 SSO。
   - WebCrypto PBKDF2 (100,000 轮) + SHA-256 密码加盐哈希，HMAC-SHA256 JWT 会话。

2. **加密货币钱包管理（Crypto Wallets）**
   - 支持主流网络：`USDT-TRC20`、`USDT-ERC20`、`USDC-ERC20`、`USDT-POLYGON`、`SOL`、`TON`、`BTC`。
   - 支持交易所充值地址（附带 Memo/Tag），支持设置主提现钱包。

3. **号池调度与贡献（Key Pool & Scheduler）**
   - 支持添加 OpenAI 官方、Anthropic Claude、DeepSeek、Google Gemini、OpenRouter 等 API Key。
   - 自动掩码脱敏存储，入池前实时可用性探测与模型识别。
   - 支持权重加权调度、最少连接、实时 401 / 429 自动熔断与秒级故障转移（Failover）。

4. **产出计量与美金折算（Accounting & Settlement）**
   - 每次调用精确计量 Prompt / Completion Tokens。
   - 按模型定价规则（如 GPT-4o: $2.00 / $8.00 每百万 tokens）实时折算美金产出。
   - 自动记入用户可用余额并生成财务审计流水（Ledger）。

5. **加密货币提现（Payouts & Ledger）**
   - 满最低门槛（$5.00 USD）即可发起提现。
   - 自动扣除对应网络 Gas 费并按 1:1 折算稳定币。
   - 提现单生命周期跟踪（Pending -> Processing -> Completed/Rejected）与区块链浏览器 TxID 查验。

6. **OpenAI 兼容网关（Gateway Proxy）**
   - 对外提供标准 `/v1/chat/completions` 与 `/v1/models` 端点，支持流式 SSE 和标准 JSON 响应。

---

## 技术架构

- **Worker API**: Cloudflare Workers (TypeScript + ESNext)
- **数据库**: PostgreSQL 16 (经 Cloudflare Hyperdrive 绑定 `DB`)
- **前端 SPA**: React 18 + TypeScript + Vite + Tailwind CSS (Cyber-Finance Dark 风格)
- **静态托管**: Cloudflare Worker Assets (`frontend/dist` 直接内嵌)

---

## 数据表结构 (`t2m_*`)

| 表名 | 作用 |
|---|---|
| `t2m_users` | 开放注册用户表（Email、密码哈希、Salt、角色） |
| `t2m_user_wallets` | 用户绑定的加密货币提现钱包 |
| `t2m_provider_keys` | 用户贡献的 API Key 号池（掩码、权重、状态、产出汇总） |
| `t2m_pricing_rules` | 模型贡献者报酬定价规则（$/1M Tokens） |
| `t2m_usage_logs` | 每次 API 调用的审计记录（Tokens、美金产出、延迟） |
| `t2m_user_balances` | 用户资金账户（已赚美金、可用余额、冻结金额、已提现） |
| `t2m_payout_requests` | 加密货币提现申请单（网络、地址、TxHash、状态） |
| `t2m_payout_ledger` | 资金变动流水明细 |

---

## 快速构建与部署

```bash
# 1. 安装与构建前端
cd frontend
npm install
npm run build
cd ..

# 2. Worker 类型检查
cd api-worker
npm install
npm run typecheck
cd ..

# 3. 部署到 Cloudflare
./deploy.sh
# 或
npx wrangler deploy --config wrangler.api.jsonc
```
