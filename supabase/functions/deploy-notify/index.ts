import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { resolveAdminChatIds } from "../_shared/smartcam-bot.ts";
import { sendMessage } from "../_shared/bot-send.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }

  // Token tekshirish
  const notifyToken = Deno.env.get("DEPLOY_NOTIFY_TOKEN") ?? "";
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : authHeader;

  if (!notifyToken || bearer !== notifyToken) {
    return new Response("Unauthorized", { status: 401 });
  }

  const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

  if (!botToken || !supabaseUrl || !serviceRoleKey) {
    return new Response("Env vars missing", { status: 500 });
  }

  let body: Record<string, string> = {};
  try {
    body = await req.json();
  } catch {
    // body ixtiyoriy
  }

  const branch = body.branch ?? "main";
  const commit = body.commit ? body.commit.slice(0, 7) : "";
  const commitMsg = body.commit_message ?? "";
  const status = body.status ?? "success";
  const appUrl = Deno.env.get("APP_URL") ?? "http://103.195.6.110";

  const isSuccess = status === "success";

  const lines = [
    isSuccess ? "✅ Deploy muvaffaqiyatli!" : "❌ Deploy xatolik bilan yakunlandi!",
    `📦 Branch: \`${branch}\``,
    commit ? `🔖 Commit: \`${commit}\`` : null,
    commitMsg ? `📝 ${commitMsg.slice(0, 80)}` : null,
    `⏱️ ${new Date().toLocaleString("uz-UZ", { timeZone: "Asia/Tashkent" })}`,
    isSuccess ? `\n🌐 ${appUrl}` : null,
  ].filter(Boolean).join("\n");

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const chatIds = await resolveAdminChatIds(adminClient);

  const results = await Promise.allSettled(
    Array.from(chatIds).map((chatId) =>
      sendMessage(botToken, chatId, lines)
    )
  );

  const sent = results.filter((r) => r.status === "fulfilled").length;

  return new Response(JSON.stringify({ ok: true, sent, total: chatIds.size }), {
    headers: { "Content-Type": "application/json" },
  });
});
