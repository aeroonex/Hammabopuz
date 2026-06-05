'use strict';
// Polls Supabase deploy_triggers every 15s and runs git pull + build + pm2 restart

const { execSync } = require('child_process');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
require('dotenv').config({ path: path.join(__dirname, '..', '.env.local') });

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const APP_DIR = process.env.APP_DIR || path.join(__dirname, '..');
const CHECK_INTERVAL = 15_000;
const LOG_PREFIX = '[deploy-daemon]';

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error(LOG_PREFIX, 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set — exiting');
  process.exit(1);
}

async function api(path, opts = {}) {
  const url = `${SUPABASE_URL}/rest/v1${path}`;
  const res = await fetch(url, {
    ...opts,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
      ...(opts.headers ?? {}),
    },
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function sendTelegram(chatIds, text) {
  if (!BOT_TOKEN || !chatIds?.length) return;
  for (const chatId of chatIds) {
    await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    }).catch(() => {});
  }
}

async function getAdminChatIds() {
  const { body } = await api('/bot_settings?select=value&key=eq.admin_telegram_ids&limit=1');
  try {
    const raw = body?.[0]?.value;
    const ids = Array.isArray(raw) ? raw : JSON.parse(raw ?? '[]');
    return ids.map(Number).filter(Boolean);
  } catch {
    return [];
  }
}

async function checkAndDeploy() {
  try {
    const { body: triggers } = await api(
      '/deploy_triggers?status=eq.pending&order=triggered_at.asc&limit=1',
    );
    if (!triggers?.length) return;

    const trigger = triggers[0];
    console.log(LOG_PREFIX, `Trigger: id=${trigger.id} source=${trigger.source}`);

    await api(`/deploy_triggers?id=eq.${trigger.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'in_progress' }),
    });

    let notes = '';
    let success = false;
    try {
      const out = execSync(
        `cd "${APP_DIR}" && git pull origin main && pnpm install --frozen-lockfile && pnpm run build && (pm2 restart smart-cam 2>/dev/null || pm2 start server/index.cjs --name smart-cam --env production) && pm2 save --force`,
        { stdio: 'pipe', timeout: 600_000 },
      );
      notes = out.toString().slice(-500);
      success = true;
      console.log(LOG_PREFIX, 'Deploy OK');
    } catch (err) {
      notes = (err.stderr?.toString() ?? err.message ?? '').slice(-500);
      console.error(LOG_PREFIX, 'Deploy FAILED:', notes);
    }

    await api(`/deploy_triggers?id=eq.${trigger.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        status: success ? 'done' : 'failed',
        deployed_at: new Date().toISOString(),
        notes,
      }),
    });

    const adminIds = await getAdminChatIds();
    const msg = success
      ? '✅ Deploy muvaffaqiyatli!\n\nYangi versiya ishga tushdi 🎉'
      : `❌ Deploy muvaffaqiyatsiz:\n${notes.slice(0, 300)}`;
    await sendTelegram(adminIds, msg);
  } catch (err) {
    console.error(LOG_PREFIX, 'Unexpected error:', err.message);
  }
}

console.log(LOG_PREFIX, `Starting — checking every ${CHECK_INTERVAL / 1000}s`);
setInterval(checkAndDeploy, CHECK_INTERVAL);
checkAndDeploy();
