import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { Resend } from "https://esm.sh/resend@2.0.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { z } from "npm:zod@3";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

// HTML escape helper to prevent injection
function escapeHtml(str: string): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

interface ApplicationEmailRequest {
  userId: string;
  businessName: string;
  status: "approved" | "rejected";
  adminNotes?: string;
}

const handler = async (req: Request): Promise<Response> => {
  console.log("send-application-email function invoked");

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Verify authentication with cryptographic signature verification
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      console.error("Missing or invalid authorization header");
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const token = authHeader.replace('Bearer ', '');
    const authClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: claimsData, error: claimsError } = await authClient.auth.getClaims(token);
    if (claimsError || !claimsData?.claims?.sub) {
      console.error("Invalid token:", claimsError);
      return new Response(
        JSON.stringify({ error: 'Invalid or expired token' }),
        { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const callerUserId = claimsData.claims.sub as string;
    console.log(`Authenticated user: ${callerUserId}`);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Verify caller is an admin
    const { data: isAdmin } = await supabase.rpc('has_role', {
      _user_id: callerUserId,
      _role: 'admin',
    });
    if (!isAdmin) {
      console.error("Non-admin attempted to send application email");
      return new Response(
        JSON.stringify({ error: 'Forbidden: admin access required' }),
        { status: 403, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const input = z.object({ userId: z.string().uuid() }).safeParse(await req.json().catch(() => null));
    if (!input.success) return new Response(JSON.stringify({ error: 'Valid applicant required' }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    const { userId } = input.data;
    const { data: application } = await supabase.from('seller_applications').select('business_name,status,admin_notes,reviewed_at').eq('user_id',userId).order('created_at',{ascending:false}).limit(1).maybeSingle();
    if (!application?.reviewed_at || !['approved','rejected'].includes(application.status)) return new Response(JSON.stringify({ error: 'Reviewed application required' }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    const businessName = application.business_name;
    const status = application.status;
    const adminNotes = application.admin_notes;
    console.log('Sending reviewed application update');

    // Get user email from auth.users
    const { data: userData, error: userError } = await supabase.auth.admin.getUserById(userId);

    if (userError || !userData.user?.email) {
      console.error("Error getting user email:", userError);
      return new Response(
        JSON.stringify({ error: "Could not find user email" }),
        { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const userEmail = userData.user.email;
    console.log('Sending application email');

    const isApproved = status === "approved";
    const subject = isApproved
      ? `Congratulations! Your Seller Application for "${escapeHtml(businessName)}" is Approved`
      : `Update on Your Seller Application for "${escapeHtml(businessName)}"`;

    const html = isApproved
      ? `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <h1 style="color: #16a34a;">🎉 Congratulations!</h1>
          <p>Your seller application for <strong>${escapeHtml(businessName)}</strong> has been <span style="color: #16a34a; font-weight: bold;">approved</span>!</p>
          <p>You can now start listing your products on our marketplace.</p>
          ${adminNotes ? `<p><strong>Admin Notes:</strong> ${escapeHtml(adminNotes)}</p>` : ""}
          <div style="margin-top: 30px; padding: 20px; background-color: #f0fdf4; border-radius: 8px;">
            <h3 style="margin-top: 0;">Next Steps:</h3>
            <ol>
              <li>Log in to your account</li>
              <li>Go to Seller Dashboard</li>
              <li>Start adding your products</li>
            </ol>
          </div>
          <p style="margin-top: 30px; color: #666;">Thank you for joining our marketplace!</p>
        </div>
      `
      : `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <h1 style="color: #dc2626;">Application Update</h1>
          <p>We regret to inform you that your seller application for <strong>${escapeHtml(businessName)}</strong> was not approved at this time.</p>
          ${adminNotes ? `<p><strong>Reason:</strong> ${escapeHtml(adminNotes)}</p>` : ""}
          <div style="margin-top: 30px; padding: 20px; background-color: #fef2f2; border-radius: 8px;">
            <h3 style="margin-top: 0;">What's Next?</h3>
            <p>You can reapply after addressing the feedback provided. If you have questions, please contact our support team.</p>
          </div>
          <p style="margin-top: 30px; color: #666;">Thank you for your interest in our marketplace.</p>
        </div>
      `;

    const emailResponse = await resend.emails.send({
      from: "Marketplace <onboarding@resend.dev>",
      to: [userEmail],
      subject,
      html,
    });

    console.log("Email sent successfully:", emailResponse);

    return new Response(JSON.stringify({ success: true, emailResponse }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  } catch (error: any) {
    console.error("Error in send-application-email function:", error);
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  }
};

serve(handler);
