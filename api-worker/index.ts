// Token2Money Cloudflare Worker Entrypoint
import { Env } from "./src/types";
import { getCorsHeaders, json, errorResponse } from "./src/utils";
import { handleAuthRoutes } from "./src/routes/auth";
import { handleWalletRoutes } from "./src/routes/wallets";
import { handleKeysRoutes } from "./src/routes/keys";
import { handleStatsRoutes } from "./src/routes/stats";
import { handlePayoutRoutes } from "./src/routes/payouts";
import { handlePricingRoutes } from "./src/routes/pricing";
import { handleGatewayRoutes } from "./src/routes/gateway";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const cors = getCorsHeaders(request);

    // 1. CORS Preflight
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    // Helper to wrap response with CORS headers
    const withCors = (res: Response): Response => {
      const h = new Headers(res.headers);
      cors.forEach((v, k) => {
        if (!h.has(k)) h.set(k, v);
      });
      return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers: h,
      });
    };

    try {
      // 2. Health check
      if (pathname === "/healthz" || pathname === "/api/healthz") {
        return withCors(
          json({
            ok: true,
            service: "ms-token2money",
            domain: "token2money.com",
            status: "healthy",
            time: new Date().toISOString(),
          })
        );
      }

      // 3. API Routes
      if (pathname.startsWith("/api/auth")) {
        return withCors(await handleAuthRoutes(request, env, pathname));
      }

      if (pathname.startsWith("/api/wallets")) {
        return withCors(await handleWalletRoutes(request, env, pathname));
      }

      if (pathname.startsWith("/api/keys")) {
        return withCors(await handleKeysRoutes(request, env, pathname));
      }

      if (pathname.startsWith("/api/stats")) {
        return withCors(await handleStatsRoutes(request, env, pathname));
      }

      if (pathname.startsWith("/api/payouts")) {
        return withCors(await handlePayoutRoutes(request, env, pathname));
      }

      if (pathname === "/api/pricing") {
        return withCors(await handlePricingRoutes(request, env, pathname));
      }

      // 4. OpenAI-compatible Gateway / Key Pool
      if (pathname.startsWith("/v1/") || pathname.startsWith("/api/v1/")) {
        return withCors(await handleGatewayRoutes(request, env, pathname, ctx));
      }

      // 5. Static Assets / SPA Fallback
      if (env.ASSETS) {
        let assetRes = await env.ASSETS.fetch(request);
        if (assetRes.status === 404 && request.method === "GET" && !pathname.startsWith("/api/")) {
          // Fallback to index.html for SPA client-side routes (e.g. /dashboard, /keys, /wallets)
          const indexUrl = new URL("/index.html", request.url);
          assetRes = await env.ASSETS.fetch(new Request(indexUrl, request));
        }
        return assetRes;
      }

      return withCors(
        json({
          name: "Token2Money API",
          domain: "token2money.com",
          version: "1.0.0",
          docs: "/docs",
        })
      );
    } catch (err: any) {
      console.error("Worker unhandled error:", err);
      if (err instanceof Response) {
        return withCors(err);
      }
      return withCors(
        errorResponse(err.message || "Internal Server Error", 500, "INTERNAL_ERROR")
      );
    }
  },
};