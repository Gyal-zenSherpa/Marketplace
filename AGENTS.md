# Architecture rules
- The shopping assistant reads the paginated public catalog per request and emits validated product/cart actions via SSE; this keeps suggestions current without exposing customer data.
- Assistant cart actions use the existing CartContext and recheck live product availability before adding; AI output never supplies authoritative prices or initiates checkout.
- Use the AI Gateway SDK server-side and its generated Edge Function model declarations; the current model is the replacement for the retired legacy slug.
