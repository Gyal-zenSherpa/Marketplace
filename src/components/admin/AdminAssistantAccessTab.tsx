import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/hooks/use-toast";

interface Row { id: string; user_id: string; status: string; created_at: string; name?: string | null }

export function AdminAssistantAccessTab({ adminId }: { adminId: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase.from("assistant_access").select("id,user_id,status,created_at").order("created_at", { ascending: false });
    const list = (data ?? []) as Row[];
    const ids = list.map(r => r.user_id);
    if (ids.length) {
      const { data: profiles } = await supabase.from("profiles").select("user_id,full_name").in("user_id", ids);
      const map = new Map((profiles ?? []).map(p => [p.user_id, p.full_name]));
      list.forEach(r => { r.name = map.get(r.user_id); });
    }
    setRows(list);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const setStatus = async (id: string, status: "approved" | "rejected") => {
    const { error } = await supabase.from("assistant_access")
      .update({ status, reviewed_by: adminId, reviewed_at: new Date().toISOString() }).eq("id", id);
    if (error) { toast({ title: "Could not update", description: error.message, variant: "destructive" }); return; }
    toast({ title: status === "approved" ? "Access approved" : "Access rejected" });
    load();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Shopping assistant access</CardTitle>
        <CardDescription>Shoppers can only chat with Gyal-Zeen after you approve them.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? <p className="text-sm text-muted-foreground">Loading…</p> :
          rows.length === 0 ? <p className="text-sm text-muted-foreground">No requests yet.</p> :
          rows.map(r => (
            <div key={r.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-border p-3">
              <div>
                <p className="font-medium text-sm">{r.name || "Unnamed shopper"}</p>
                <p className="text-xs text-muted-foreground">Requested {new Date(r.created_at).toLocaleString()}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={r.status === "approved" ? "default" : r.status === "rejected" ? "destructive" : "secondary"}>{r.status}</Badge>
                {r.status !== "approved" && <Button size="sm" onClick={() => setStatus(r.id, "approved")}>Approve</Button>}
                {r.status !== "rejected" && <Button size="sm" variant="outline" onClick={() => setStatus(r.id, "rejected")}>Reject</Button>}
              </div>
            </div>
          ))}
      </CardContent>
    </Card>
  );
}
