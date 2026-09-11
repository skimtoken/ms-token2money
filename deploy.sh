#!/usr/bin/env bash
set -e

echo "=== Building Token2Money Frontend ==="
cd frontend
npm run build
cd ..

echo "=== Deploying Token2Money Worker API & Web SPA to Cloudflare ==="
if [ -z "$CLOUDFLARE_API_TOKEN" ]; then
  if [ -f "../prod-env/vault_admin_token" ]; then
    VAULT_TOKEN=$(tr -d '\r\n' < ../prod-env/vault_admin_token)
    export CLOUDFLARE_API_TOKEN=$(curl -s --noproxy '*' -X POST https://admin-vault.ryvius.win/api/vault/inject \
      -H "Authorization: Bearer $VAULT_TOKEN" \
      -H "Content-Type: application/json" \
      -d '{"keys":[{"key":"cloudflare-token"}]}' \
      | python -c "import sys,json; d=json.load(sys.stdin); print(d.get('env',{}).get('CLOUDFLARE_TOKEN',''))")
  fi
fi

npx wrangler deploy --config wrangler.api.jsonc
echo "=== Token2Money Deployed Successfully ==="
