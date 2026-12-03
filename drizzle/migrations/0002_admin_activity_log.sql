CREATE TABLE public.activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  entity_type text NOT NULL,
  entity_id text,
  action text NOT NULL,
  summary text NOT NULL,
  changes jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.activity_logs TO authenticated;
GRANT ALL ON public.activity_logs TO service_role;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can view activity logs" ON public.activity_logs FOR SELECT TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin')));
CREATE INDEX activity_logs_created_at_idx ON public.activity_logs (created_at DESC);
CREATE INDEX activity_logs_entity_idx ON public.activity_logs (entity_type, created_at DESC);

CREATE OR REPLACE FUNCTION public.log_activity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_old jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  v_new jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  v_changes jsonb := '{}'::jsonb;
  v_key text;
  v_entity text := TG_ARGV[0];
  v_id text := COALESCE(v_new->>'id', v_old->>'id');
  v_summary text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    FOR v_key IN SELECT jsonb_object_keys(v_new) LOOP
      IF v_key NOT IN ('updated_at') AND (v_old->v_key) IS DISTINCT FROM (v_new->v_key) THEN
        v_changes := v_changes || jsonb_build_object(v_key, jsonb_build_object('from', v_old->v_key, 'to', v_new->v_key));
      END IF;
    END LOOP;
    IF v_changes = '{}'::jsonb THEN RETURN NEW; END IF;
  END IF;

  v_summary := CASE v_entity
    WHEN 'order' THEN CASE TG_OP
      WHEN 'INSERT' THEN 'Order placed'
      WHEN 'DELETE' THEN 'Order deleted'
      ELSE CASE WHEN v_changes ? 'status' THEN 'Order status: ' || (v_old->>'status') || ' → ' || (v_new->>'status') ELSE 'Order updated' END END
    WHEN 'product' THEN CASE TG_OP
      WHEN 'INSERT' THEN 'Product added: ' || (v_new->>'name')
      WHEN 'DELETE' THEN 'Product deleted: ' || (v_old->>'name')
      ELSE 'Product updated: ' || (v_new->>'name') END
    WHEN 'role' THEN CASE TG_OP
      WHEN 'DELETE' THEN 'Role removed: ' || (v_old->>'role')
      ELSE 'Role granted: ' || (v_new->>'role') END
    ELSE CASE TG_OP WHEN 'INSERT' THEN 'Account created' WHEN 'DELETE' THEN 'Account deleted' ELSE 'Account settings updated' END
  END;

  INSERT INTO public.activity_logs (actor_id, entity_type, entity_id, action, summary, changes)
  VALUES (auth.uid(), v_entity, v_id, lower(TG_OP), v_summary,
    CASE WHEN TG_OP = 'UPDATE' THEN v_changes ELSE NULL END);
  RETURN COALESCE(NEW, OLD);
END; $$;
REVOKE EXECUTE ON FUNCTION public.log_activity() FROM public, anon, authenticated;

CREATE TRIGGER log_orders_activity AFTER INSERT OR UPDATE OR DELETE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.log_activity('order');
CREATE TRIGGER log_products_activity AFTER INSERT OR UPDATE OR DELETE ON public.products FOR EACH ROW EXECUTE FUNCTION public.log_activity('product');
CREATE TRIGGER log_profiles_activity AFTER UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.log_activity('account');
CREATE TRIGGER log_user_roles_activity AFTER INSERT OR DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.log_activity('role');