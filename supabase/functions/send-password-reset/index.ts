// Retired: password reset emails are sent only by the built-in sign-in system
// (resetPasswordForEmail), which emails the account's real address.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  return new Response(JSON.stringify({ error: "This endpoint is no longer available" }), {
    status: 410, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
