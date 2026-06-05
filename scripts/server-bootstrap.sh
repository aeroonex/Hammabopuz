#!/bin/bash
# =========================================================
# HammaBop Server Bootstrap  —  bir marta ishga tushiring
# Serverda root sifatida: bash scripts/server-bootstrap.sh
# =========================================================
set -e

APP_DIR="/var/www/smart-cam"
REPO_URL="https://github.com/aeroonex/Hammabopuz.git"
BRANCH="main"

echo "=== [1/8] Node.js 20 tekshirish ==="
if ! command -v node &>/dev/null || [[ "$(node --version)" != v20* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
echo "Node: $(node --version)"

echo "=== [2/8] pnpm o'rnatish ==="
if ! command -v pnpm &>/dev/null; then
  npm install -g pnpm@latest
fi
echo "pnpm: $(pnpm --version)"

echo "=== [3/8] pm2 o'rnatish ==="
if ! command -v pm2 &>/dev/null; then
  npm install -g pm2
fi
echo "pm2: $(pm2 --version | head -1)"

echo "=== [4/8] nginx o'rnatish ==="
if ! command -v nginx &>/dev/null; then
  apt-get update && apt-get install -y nginx
fi

echo "=== [5/8] Repo klonlash ==="
mkdir -p "$APP_DIR"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch origin "$BRANCH"
  git -C "$APP_DIR" reset --hard "origin/$BRANCH"
else
  git clone --depth=1 -b "$BRANCH" "$REPO_URL" "$APP_DIR"
fi

echo "=== [6/8] .env sozlash ==="
if [ ! -f "$APP_DIR/.env" ]; then
  DEPLOY_TOKEN="$(openssl rand -hex 32)"
  cat > "$APP_DIR/.env" << ENVEOF
PORT=3001
NODE_ENV=production
DEPLOY_TOKEN=${DEPLOY_TOKEN}
ENVEOF
else
  # Mavjud .env da DEPLOY_TOKEN bo'lmasa — qo'shish
  if ! grep -q "^DEPLOY_TOKEN=" "$APP_DIR/.env"; then
    DEPLOY_TOKEN="$(openssl rand -hex 32)"
    echo "DEPLOY_TOKEN=${DEPLOY_TOKEN}" >> "$APP_DIR/.env"
  else
    DEPLOY_TOKEN="$(grep '^DEPLOY_TOKEN=' "$APP_DIR/.env" | cut -d= -f2)"
  fi
fi

echo "=== [7/8] Build va pm2 start ==="
cd "$APP_DIR"
pnpm install --frozen-lockfile
pnpm run build
if pm2 list | grep -q "smart-cam"; then
  pm2 restart smart-cam
else
  NODE_ENV=production pm2 start server/index.cjs --name smart-cam --env production
fi
pm2 save --force
pm2 startup systemd -u root --hp /root 2>/dev/null || true

echo "=== [8/8] nginx konfiguratsiyasi ==="
cat > /etc/nginx/sites-available/smart-cam << 'NGINX'
server {
    listen 80 default_server;
    server_name _;
    client_max_body_size 300M;
    proxy_read_timeout 600s;
    proxy_send_timeout 600s;

    location / {
        proxy_pass http://localhost:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
NGINX

ln -sf /etc/nginx/sites-available/smart-cam /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl restart nginx
systemctl enable nginx

echo ""
echo "============================================"
echo " Bootstrap muvaffaqiyatli yakunlandi!"
echo "============================================"
echo " App URL : http://103.195.6.110"
echo ""
echo " GitHub Secrets qo'shing:"
echo " https://github.com/aeroonex/Hammabopuz/settings/secrets/actions"
echo ""
echo "   DEPLOY_TOKEN       = ${DEPLOY_TOKEN}"
echo "   SUPABASE_URL       = https://vhbrbptcnkzkfdbxehgt.supabase.co"
echo "   DEPLOY_NOTIFY_TOKEN= (telegram notify token)"
echo "============================================"
