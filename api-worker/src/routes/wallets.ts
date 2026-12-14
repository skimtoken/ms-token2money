// Crypto Wallets Management Routes
import { Env, UserWallet } from "../types";
import { getDb } from "../db";
import { requireAuth } from "../auth/middleware";
import { uid, okResponse, errorResponse } from "../utils";

export const SUPPORTED_NETWORKS = [
  "USDT-TRC20",
  "USDT-ERC20",
  "USDC-ERC20",
  "USDT-POLYGON",
  "SOL",
  "TON",
  "BTC",
];

export async function handleWalletRoutes(
  request: Request,
  env: Env,
  pathname: string
): Promise<Response> {
  const claims = await requireAuth(request, env);
  const method = request.method;
  const sql = getDb(env);

  // GET /api/wallets
  if (method === "GET" && pathname === "/api/wallets") {
    const wallets = (await sql`
      SELECT * FROM t2m_user_wallets
      WHERE user_id = ${claims.sub}
      ORDER BY is_primary DESC, created_at DESC
    `) as unknown as UserWallet[];

    return okResponse({ wallets, supported_networks: SUPPORTED_NETWORKS });
  }

  // POST /api/wallets
  if (method === "POST" && pathname === "/api/wallets") {
    let body: {
      network?: string;
      address?: string;
      memo?: string;
      label?: string;
      is_primary?: boolean;
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return errorResponse("Invalid JSON request body.", 400);
    }

    const network = body.network?.trim().toUpperCase();
    const address = body.address?.trim();
    const memo = body.memo?.trim() || "";
    const label = body.label?.trim() || network || "My Wallet";
    let isPrimary = Boolean(body.is_primary);

    if (!network || !SUPPORTED_NETWORKS.includes(network)) {
      return errorResponse(
        `Invalid network. Supported networks: ${SUPPORTED_NETWORKS.join(", ")}`,
        400
      );
    }

    if (!address || address.length < 10) {
      return errorResponse("Please provide a valid cryptocurrency wallet address.", 400);
    }

    // Check if this is user's first wallet, make it primary automatically
    const countRes = await sql`SELECT count(*) as count FROM t2m_user_wallets WHERE user_id = ${claims.sub}`;
    if (Number(countRes[0]?.count || 0) === 0) {
      isPrimary = true;
    }

    // If setting as primary, unset previous primaries
    if (isPrimary) {
      await sql`UPDATE t2m_user_wallets SET is_primary = FALSE WHERE user_id = ${claims.sub}`;
    }

    const walletId = uid("wlt");
    await sql`
      INSERT INTO t2m_user_wallets (
        id, user_id, network, address, memo, label, is_primary, status, created_at, updated_at
      ) VALUES (
        ${walletId}, ${claims.sub}, ${network}, ${address}, ${memo}, ${label}, ${isPrimary}, 'active', NOW(), NOW()
      )
    `;

    const created = (await sql`SELECT * FROM t2m_user_wallets WHERE id = ${walletId}`) as unknown as UserWallet[];
    return okResponse({ wallet: created[0] });
  }

  // POST /api/wallets/:id/set-primary
  const primaryMatch = pathname.match(/^\/api\/wallets\/([^/]+)\/set-primary$/);
  if (method === "POST" && primaryMatch) {
    const id = primaryMatch[1];
    const owned = await sql`
      SELECT id FROM t2m_user_wallets WHERE id = ${id} AND user_id = ${claims.sub} LIMIT 1
    `;
    if (owned.length === 0) {
      return errorResponse("Wallet not found", 404);
    }

    await sql`UPDATE t2m_user_wallets SET is_primary = FALSE WHERE user_id = ${claims.sub}`;
    const res = await sql`
      UPDATE t2m_user_wallets SET is_primary = TRUE, updated_at = NOW()
      WHERE id = ${id} AND user_id = ${claims.sub}
      RETURNING *
    `;

    return okResponse({ wallet: res[0] });
  }

  // DELETE /api/wallets/:id
  const deleteMatch = pathname.match(/^\/api\/wallets\/([^/]+)$/);
  if (method === "DELETE" && deleteMatch) {
    const id = deleteMatch[1];

    // Check pending payouts (scoped to caller to avoid IDOR oracle)
    const pending = await sql`
      SELECT id FROM t2m_payout_requests
      WHERE wallet_id = ${id} AND user_id = ${claims.sub} AND status IN ('pending', 'processing')
      LIMIT 1
    `;
    if (pending.length > 0) {
      return errorResponse("Cannot delete wallet with pending payout requests.", 400);
    }

    const deleted = await sql`
      DELETE FROM t2m_user_wallets
      WHERE id = ${id} AND user_id = ${claims.sub}
      RETURNING id
    `;

    if (deleted.length === 0) {
      return errorResponse("Wallet not found", 404);
    }

    return okResponse({ deleted_id: id });
  }

  return errorResponse("Not Found", 404);
}
