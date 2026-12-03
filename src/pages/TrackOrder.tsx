import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { useNavigate, useParams, Link } from "react-router-dom";
import { addDays, format } from "date-fns";
import { ArrowLeft, Clock, Package, Truck, CheckCircle, XCircle, MapPin, Phone, User, CalendarDays } from "lucide-react";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { formatNepaliPrice } from "@/lib/formatNepali";

const STEPS = [
  { key: "pending", label: "Order placed", icon: Clock },
  { key: "processing", label: "Processing", icon: Package },
  { key: "shipped", label: "Shipped", icon: Truck },
  { key: "delivered", label: "Delivered", icon: CheckCircle },
];

type Addr = { fullName?: string; address?: string; city?: string; district?: string; province?: string; phone?: string; paymentMethod?: string } | null;
interface TrackedOrder {
  id: string; status: string; total: number; created_at: string; updated_at: string;
  shipping_address: Addr;
  order_items: { id: string; product_name: string; product_price: number; quantity: number }[];
}

export function estimateDelivery(createdAt: string) {
  const d = new Date(createdAt);
  return { from: addDays(d, 3), to: addDays(d, 7) };
}

export default function TrackOrder() {
  const { id } = useParams();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { navigate("/auth"); return; }
    if (!id) return;
    supabase.from("orders")
      .select("id,status,total,created_at,updated_at,shipping_address,order_items(id,product_name,product_price,quantity)")
      .eq("id", id).eq("user_id", user.id).maybeSingle()
      .then(({ data }) => { setOrder(data as any); setLoading(false); });
    const ch = supabase.channel(`track-${id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "orders", filter: `id=eq.${id}` },
        (p: any) => setOrder((o) => (o ? { ...o, status: p.new.status, updated_at: p.new.updated_at } : o)))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [id, user, authLoading, navigate]);

  const cancelled = order?.status === "cancelled";
  const current = order ? STEPS.findIndex((s) => s.key === order.status) : -1;
  const eta = order ? estimateDelivery(order.created_at) : null;
  const a = order?.shipping_address;

  return (
    <div className="min-h-screen bg-background">
      <Helmet><title>Track Order | Marketplace</title><meta name="robots" content="noindex" /></Helmet>
      <Header />
      <main className="container mx-auto px-4 py-8 max-w-3xl">
        <Button variant="ghost" size="sm" asChild className="mb-4">
          <Link to="/orders"><ArrowLeft className="h-4 w-4 mr-1" />My Orders</Link>
        </Button>
        {loading ? (
          <p className="text-muted-foreground">Loading order...</p>
        ) : !order ? (
          <Card className="rounded-xl"><CardContent className="py-10 text-center text-muted-foreground">Order not found.</CardContent></Card>
        ) : (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold">Track your order</h1>
              <p className="text-sm text-muted-foreground">Order #{order.id.slice(0, 8).toUpperCase()} · placed {format(new Date(order.created_at), "PPP")}</p>
            </div>

            <Card className="rounded-xl">
              <CardHeader><CardTitle className="text-lg">Order status</CardTitle></CardHeader>
              <CardContent>
                {cancelled ? (
                  <div className="flex items-center gap-3 text-destructive"><XCircle className="h-6 w-6" /><span className="font-semibold">This order was cancelled.</span></div>
                ) : (
                  <ol className="relative grid grid-cols-4 gap-2">
                    {STEPS.map((s, i) => {
                      const done = i <= current;
                      const Icon = s.icon;
                      return (
                        <li key={s.key} className="flex flex-col items-center text-center relative">
                          {i > 0 && <span className={`absolute top-5 right-1/2 w-full h-1 -z-0 ${i <= current ? "bg-primary" : "bg-muted"}`} />}
                          <span className={`relative z-10 h-10 w-10 rounded-full flex items-center justify-center border-2 ${done ? "bg-primary text-primary-foreground border-primary" : "bg-background text-muted-foreground border-muted"}`}>
                            <Icon className="h-5 w-5" />
                          </span>
                          <span className={`mt-2 text-xs sm:text-sm ${done ? "font-semibold" : "text-muted-foreground"}`}>{s.label}</span>
                        </li>
                      );
                    })}
                  </ol>
                )}
                <p className="text-xs text-muted-foreground mt-4">Last updated {format(new Date(order.updated_at), "PPP p")}</p>
              </CardContent>
            </Card>

            {!cancelled && eta && (
              <Card className="rounded-xl">
                <CardContent className="py-5 flex items-center gap-4">
                  <CalendarDays className="h-8 w-8 text-accent" />
                  <div>
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">{order.status === "delivered" ? "Delivered" : "Estimated delivery"}</p>
                    <p className="text-lg font-semibold">
                      {order.status === "delivered"
                        ? format(new Date(order.updated_at), "PPP")
                        : `${format(eta.from, "MMM d")} – ${format(eta.to, "MMM d, yyyy")}`}
                    </p>
                  </div>
                </CardContent>
              </Card>
            )}

            <Card className="rounded-xl">
              <CardHeader><CardTitle className="text-lg">Shipping details</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {a?.fullName && <p className="flex gap-2"><User className="h-4 w-4 text-muted-foreground" />{a.fullName}</p>}
                {(a?.address || a?.city) && (
                  <p className="flex gap-2"><MapPin className="h-4 w-4 text-muted-foreground" />
                    {[a?.address, a?.city, a?.district, a?.province].filter(Boolean).join(", ")}</p>
                )}
                {a?.phone && <p className="flex gap-2"><Phone className="h-4 w-4 text-muted-foreground" />{a.phone}</p>}
                <p className="text-muted-foreground">Payment: {a?.paymentMethod === "online" ? "Online Payment" : "Cash on Delivery"}</p>
              </CardContent>
            </Card>

            <Card className="rounded-xl">
              <CardHeader><CardTitle className="text-lg">Items</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                {order.order_items.map((it) => (
                  <div key={it.id} className="flex justify-between gap-4">
                    <span>{it.product_name} × {it.quantity}</span>
                    <span>Rs. {formatNepaliPrice(Number(it.product_price) * it.quantity)}</span>
                  </div>
                ))}
                <div className="flex justify-between font-semibold border-t pt-2">
                  <span>Total</span><span>Rs. {formatNepaliPrice(Number(order.total))}</span>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
