import { useEffect, useState } from "react";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type Log = { id: string; actor_id: string | null; entity_type: string; action: string; summary: string; changes: any; created_at: string };
const FILTERS = [
  { key: "all", label: "All" },
  { key: "order", label: "Orders" },
  { key: "product", label: "Products" },
  { key: "account", label: "Accounts" },
  { key: "role", label: "Roles" },
];

export function AdminActivityTab() {
  const [logs, setLogs] = useState<Log[]>([]);
  const [filter, setFilter] = useState("all");
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    let q = supabase.from("activity_logs").select("*").order("created_at", { ascending: false }).limit(200);
    if (filter !== "all") q = q.eq("entity_type", filter);
    q.then(async ({ data }) => {
      const rows = (data ?? []) as Log[];
      setLogs(rows);
      const ids = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))] as string[];
      if (ids.length) {
        const { data: p } = await supabase.from("profiles").select("user_id,full_name").in("user_id", ids);
        setNames(Object.fromEntries((p ?? []).map((x) => [x.user_id, x.full_name || "User"])));
      }
      setLoading(false);
    });
  }, [filter]);

  return (
    <Card className="rounded-xl">
      <CardHeader>
        <CardTitle>Activity Log</CardTitle>
        <CardDescription>Recent changes to orders, products and account settings.</CardDescription>
        <div className="flex gap-2 overflow-x-auto pt-2">
          {FILTERS.map((f) => (
            <Button key={f.key} size="sm" variant={filter === f.key ? "default" : "outline"} onClick={() => setFilter(f.key)}>{f.label}</Button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? <p className="text-muted-foreground text-sm">Loading...</p> :
          logs.length === 0 ? <p className="text-muted-foreground text-sm">No activity yet.</p> :
          logs.map((l) => (
            <div key={l.id} className="p-3 rounded-xl border border-border/50 bg-muted/20">
              <div className="flex flex-wrap items-center gap-2 justify-between">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="capitalize">{l.entity_type}</Badge>
                  <span className="font-medium text-sm">{l.summary}</span>
                </div>
                <span className="text-xs text-muted-foreground">{format(new Date(l.created_at), "PPP p")}</span>
              </div>
              <p className="text-xs text-muted-foreground mt-1">By {l.actor_id ? names[l.actor_id] ?? "User" : "System"}</p>
              {l.changes && (
                <ul className="mt-2 text-xs space-y-0.5">
                  {Object.entries(l.changes).slice(0, 6).map(([k, v]: any) => (
                    <li key={k} className="break-all"><span className="font-medium">{k}</span>: {JSON.stringify(v.from)} → {JSON.stringify(v.to)}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
      </CardContent>
    </Card>
  );
}
