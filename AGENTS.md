# Architecture rules
- The shopping assistant reads the paginated public catalog per request and emits validated product/cart actions via SSE; this keeps suggestions current without exposing customer data.
- Assistant cart actions use the existing CartContext and recheck live product availability before adding; AI output never supplies authoritative prices or initiates checkout.
- Use the AI Gateway SDK server-side and its generated Edge Function model declarations; the current model is the replacement for the retired legacy slug.

- Transactional email recipients and core content must come from stored orders or reviewed applications, not caller-supplied addresses or statuses, to prevent forged notices.
- Order purchase evidence is protected by database triggers and starting loyalty is initialized through an owner-scoped idempotent function; client writes cannot invent fulfilled purchases or balances.
- Order totals are derived in the database from order_items (catalog prices), tax and redeemed points; client totals are ignored so shoppers cannot set their own price.
- Admin privileges never apply to the admin's own seller status, seller application or commission records (DB triggers); failed-login lockouts are keyed by email plus client IP so others cannot lock or probe an account.
- Assistant chat history from the browser is untrusted: only the last user message is a request; earlier turns are passed as quoted context, never as assistant-role messages.
