import { useState, useEffect, useRef } from "react";
import { MessageCircle, X, Send, Bot, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { Link } from "react-router-dom";
import { useCart } from "@/context/CartContext";
import { Product } from "@/types/product";
import { formatNepaliPrice } from "@/lib/formatNepali";

interface Message {
  role: "user" | "assistant";
  content: string;
  products?: Product[];
}

export function ChatAssistant() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    { role: "assistant", content: "Hi, I'm Gyal-Zeen! Your virtual assistant. So how can I help you today?" }
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { addToCart } = useCart();
  const busy = useRef(false);

  const addFreshProduct = async (id: string, quantity = 1) => {
    const { data, error } = await supabase.from("products").select("*").eq("id", id).maybeSingle();
    if (error || !data?.in_stock) throw new Error("That item is no longer available.");
    const product: Product = {
      id: data.id, name: data.name, brand: data.brand, category: data.category,
      price: Number(data.price), description: data.description ?? "", image: data.image ?? "",
      inStock: !!data.in_stock, rating: Number(data.rating ?? 0), reviews: data.reviews ?? 0,
    };
    addToCart(product, quantity);
    return `${quantity} × ${product.name}`;
  };

  const CHAT_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chat-assistant`;

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    if (scrollRef.current) {
      const scrollContainer = scrollRef.current.querySelector('[data-radix-scroll-area-viewport]');
      if (scrollContainer) {
        scrollContainer.scrollTop = scrollContainer.scrollHeight;
      }
    }
  }, [messages]);

  const sendMessage = async () => {
    if (!input.trim() || busy.current) return;
    busy.current = true;
    const userMessage: Message = { role: "user", content: input.trim() };
    const history = [...messages, userMessage].slice(-50).map(m => ({
      role: m.role,
      content: (m.content + (m.products?.length ? "\nShown items in order: " + m.products.map(p => `${p.name} [${p.id}]`).join("; ") : "")).slice(0, 2000),
    }));
    setMessages(prev => [...prev, userMessage, { role: "assistant", content: "Checking the latest products…" }]);
    setInput("");
    setIsLoading(true);
    const update = (message: Message) => setMessages(prev => [...prev.slice(0, -1), message]);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(CHAT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}` },
        body: JSON.stringify({ messages: history }),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => ({}));
        throw new Error(failure.error || "The assistant is temporarily unavailable.");
      }
      const reader = response.body?.getReader();
      if (!reader) throw new Error("No response received.");
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;
      const executed = new Set<string>();
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        let end = buffer.indexOf("\n");
        while (end >= 0) {
          const line = buffer.slice(0, end).trim();
          buffer = buffer.slice(end + 1);
          if (line.startsWith("data: ")) {
            const event = JSON.parse(line.slice(6));
            if (event.type === "error") throw new Error(event.error);
            if (event.type === "progress") update({ role: "assistant", content: event.content });
            if (event.type === "result" && !finished) {
              finished = true;
              const additions: string[] = [];
              const failures: string[] = [];
              for (const action of event.cartActions ?? []) {
                if (executed.has(action.productId) || !Number.isInteger(action.quantity) || action.quantity < 1 || action.quantity > 100) continue;
                executed.add(action.productId);
                try { additions.push(await addFreshProduct(action.productId, action.quantity)); }
                catch { failures.push("An item could not be added; please try its Add to cart button."); }
              }
              update({ role: "assistant", content: [event.reply, additions.length ? "Added to your cart: " + additions.join(", ") + "." : "", ...failures].filter(Boolean).join("\n\n"), products: event.products });
            }
          }
          end = buffer.indexOf("\n");
        }
        if (done) break;
      }
      if (!finished) throw new Error("The response was interrupted. Please try again.");
    } catch (error) {
      setInput(userMessage.content);
      update({ role: "assistant", content: error instanceof Error ? error.message : "Sorry, please try again." });
    } finally { busy.current = false; setIsLoading(false); }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <>
      {/* Chat Toggle Button */}
      <Button
        aria-label="Open shopping assistant"
        onClick={() => setIsOpen(true)}
        className={cn(
          "fixed bottom-6 right-6 z-50 h-14 w-14 rounded-full gradient-hero shadow-lg",
          "flex items-center justify-center text-primary-foreground",
          "hover:scale-105 transition-transform duration-200",
          isOpen && "hidden"
        )}
      >
        <MessageCircle className="h-6 w-6" />
        {/* Notification badge */}
        <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-xs font-bold text-destructive-foreground">
          1
        </span>
      </Button>

      {/* Chat Window */}
      <div
        className={cn(
          "fixed bottom-6 right-6 z-50 w-96 max-w-[calc(100vw-3rem)]",
          "bg-card border border-border rounded-2xl shadow-xl",
          "flex flex-col overflow-hidden transition-all duration-300",
          isOpen ? "h-[min(600px,calc(100dvh-3rem))] opacity-100" : "h-0 opacity-0 pointer-events-none"
        )}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/50">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-full gradient-hero flex items-center justify-center">
              <Bot className="h-4 w-4 text-primary-foreground" />
            </div>
            <div>
              <h3 className="font-semibold text-foreground text-sm">Gyal-Zeen</h3>
              <p className="text-xs text-muted-foreground">AI-powered help</p>
            </div>
          </div>
          <Button aria-label="Close shopping assistant" variant="ghost" size="icon" onClick={() => setIsOpen(false)}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Messages */}
        <ScrollArea className="flex-1 p-4" ref={scrollRef}>
          <div className="space-y-4">
            {messages.map((message, i) => (
              <div
                key={i}
                className={cn(
                  "flex gap-2",
                  message.role === "user" ? "justify-end" : "justify-start"
                )}
              >
                {message.role === "assistant" && (
                  <div className="h-7 w-7 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                    <Bot className="h-4 w-4 text-primary" />
                  </div>
                )}
                <div
                  className={cn(
                    "max-w-[85%] min-w-0 rounded-2xl px-4 py-2 text-sm whitespace-pre-wrap break-words",
                    message.role === "user"
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground"
                  )}
                >
                  {message.content || (
                    <span className="inline-flex gap-1">
                      <span className="animate-bounce">.</span>
                      <span className="animate-bounce delay-100">.</span>
                      <span className="animate-bounce delay-200">.</span>
                    </span>
                  )}
                  {message.products?.map(product => (
                    <div key={product.id} className="mt-3 border-t border-border pt-3 space-y-2">
                      <Link to={`/product/${product.id}`} className="flex gap-2 items-start">
                        {product.image && <img src={product.image} alt={product.name} className="h-12 w-12 object-contain rounded shrink-0 bg-background" />}
                        <div className="min-w-0"><p className="text-primary font-medium">{product.name}</p><p>{formatNepaliPrice(product.price)}</p></div>
                      </Link>
                      <Button size="sm" variant="outline" disabled={!product.inStock || isLoading} onClick={async () => {
                        try { await addFreshProduct(product.id); }
                        catch { setMessages(prev => [...prev, { role: "assistant", content: "That item could not be added. Please try again." }]); }
                      }}>{product.inStock ? "Add to cart" : "Out of stock"}</Button>
                    </div>
                  ))}
                </div>
                {message.role === "user" && (
                  <div className="h-7 w-7 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                    <User className="h-4 w-4 text-primary" />
                  </div>
                )}
              </div>
            ))}
          </div>
        </ScrollArea>

        {/* Input */}
        <div className="p-4 border-t border-border">
          <div className="flex gap-2">
            <Input
              aria-label="Message Gyal-Zeen"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyPress}
                            disabled={isLoading}
              className="flex-1"
            />
            <Button
              aria-label="Send message"
              onClick={sendMessage}
              disabled={!input.trim() || isLoading}
              size="icon"
              className="gradient-hero text-primary-foreground"
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
