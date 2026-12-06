import { createClient } from "npm:@supabase/supabase-js@2.89.0";
import { z } from "npm:zod@3.23.8";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

const npr = (n: number) =>
  "Rs. " + Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const Body = z.object({ productId: z.string().uuid() });

// Sends a confirmation with the product's details to the seller who added it.
// Recipient and content come from the stored product and the caller's own account.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const token = authHeader.replace("Bearer ", "");
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: { user }, error: userErr } = await admin.auth.getUser(token);
    if (userErr || !user?.email || !user.email_confirmed_at) return json({ error: "Unauthorized" }, 401);

    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);

    const { data: p } = await admin.from("products")
      .select("id,name,brand,category,price,original_price,description,image,in_stock,created_at,seller_id")
      .eq("id", parsed.data.productId).eq("seller_id", user.id).maybeSingle();
    if (!p) return json({ error: "Product not found" }, 404);

    const { data: profile } = await admin.from("profiles").select("full_name").eq("user_id", user.id).maybeSingle();

    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!resendApiKey) return json({ error: "Email not configured" }, 500);

    let img = "";
    try {
      const u = new URL(String(p.image));
      if (["http:", "https:"].includes(u.protocol))
        img = `<img src="${esc(u.href)}" alt="${esc(p.name)}" style="width:100%;max-height:300px;object-fit:cover;border-radius:12px;margin-bottom:16px;" />`;
    } catch { /* no image */ }

    const row = (k: string, v: string) =>
      `<tr><td style="padding:6px 0;color:#666;width:140px;">${k}</td><td style="padding:6px 0;color:#222;"><strong>${v}</strong></td></tr>`;
    const link = `https://marketplace-gzn.lovable.app/product/${p.id}`;
    const added = new Date(p.created_at).toLocaleString("en-GB", { timeZone: "Asia/Kathmandu" });

    const html = `
<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;background:#ffffff;">
  <h1 style="color:#0f766e;">Your product is now listed</h1>
  <p style="color:#333;">Hi ${esc(profile?.full_name || "there")}, your new product was added to the marketplace. Here are its details:</p>
  <div style="background:#f6f8fa;border-radius:12px;padding:20px;margin:16px 0;">
    ${img}
    <table style="width:100%;border-collapse:collapse;font-size:14px;">
      ${row("Name", esc(p.name))}
      ${row("Brand", esc(p.brand))}
      ${row("Category", esc(p.category))}
      ${row("Price", esc(npr(p.price)))}
      ${p.original_price ? row("Original price", esc(npr(p.original_price))) : ""}
      ${row("Stock", p.in_stock ? "In stock" : "Out of stock")}
      ${row("Added on", esc(added))}
      ${row("Product ID", esc(p.id))}
    </table>
    ${p.description ? `<p style="color:#444;margin-top:12px;">${esc(p.description)}</p>` : ""}
    <a href="${link}" style="display:inline-block;margin-top:16px;background:#f97316;color:#ffffff;padding:12px 24px;border-radius:12px;text-decoration:none;font-weight:bold;">View your product</a>
  </div>
  <p style="color:#999;font-size:12px;">You received this because you added this product to your seller account.</p>
</div>`;

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${resendApiKey}` },
      body: JSON.stringify({
        from: "Marketplace <onboarding@resend.dev>",
        to: [user.email],
        subject: `Product listed: ${p.name}`,
        html,
      }),
    });
    if (!res.ok) {
      console.error("Resend failed:", await res.text());
      return json({ error: "Email failed to send" }, 502);
    }
    return json({ sent: true });
  } catch (e) {
    console.error(e);
    return json({ error: "An internal error occurred" }, 500);
  }
});
