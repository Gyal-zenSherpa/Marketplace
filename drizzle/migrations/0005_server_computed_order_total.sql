CREATE OR REPLACE FUNCTION public.recompute_order_total(p_order_id uuid)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_sub numeric; v_pts numeric; v_total numeric;
BEGIN
  SELECT coalesce(sum(product_price * quantity),0) INTO v_sub FROM public.order_items WHERE order_id = p_order_id;
  SELECT coalesce(-sum(points),0) INTO v_pts FROM public.points_transactions
    WHERE reference_id = p_order_id::text AND type = 'redeem' AND status = 'completed';
  v_total := greatest(0, round(v_sub * 1.10 - v_pts, 2));
  PERFORM set_config('app.recompute_total','on',true);
  UPDATE public.orders SET total = v_total WHERE id = p_order_id;
  PERFORM set_config('app.recompute_total','off',true);
  RETURN v_total;
END $$;
REVOKE EXECUTE ON FUNCTION public.recompute_order_total(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recompute_order_total(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.guard_order_purchase_evidence()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
 IF coalesce(current_setting('app.recompute_total',true),'off') = 'on' THEN RETURN NEW; END IF;
 IF auth.role() = 'service_role' OR (auth.uid() IS NULL AND coalesce(current_setting('role',true),'none') NOT IN ('anon','authenticated')) OR public.has_role(auth.uid(),'admin') THEN RETURN NEW; END IF;
 IF TG_OP = 'INSERT' THEN
   IF NEW.status IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'New orders must be pending'; END IF;
   NEW.total := 0;
 END IF;
 IF TG_OP = 'UPDATE' THEN
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN RAISE EXCEPTION 'Order progress is managed by administrators'; END IF;
  NEW.total := OLD.total;
 END IF;
 RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.order_items_recompute_total()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.recompute_order_total(coalesce(NEW.order_id, OLD.order_id));
  IF TG_OP = 'UPDATE' AND NEW.order_id IS DISTINCT FROM OLD.order_id THEN
    PERFORM public.recompute_order_total(OLD.order_id);
  END IF;
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION public.order_items_recompute_total() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS order_items_recompute_total ON public.order_items;
CREATE TRIGGER order_items_recompute_total AFTER INSERT OR UPDATE OR DELETE ON public.order_items
FOR EACH ROW EXECUTE FUNCTION public.order_items_recompute_total();