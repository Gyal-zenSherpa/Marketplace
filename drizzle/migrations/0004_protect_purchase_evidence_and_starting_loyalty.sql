CREATE OR REPLACE FUNCTION public.guard_order_purchase_evidence() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF auth.role() = 'service_role' OR (auth.uid() IS NULL AND coalesce(current_setting('role',true),'none') NOT IN ('anon','authenticated')) OR public.has_role(auth.uid(),'admin') THEN RETURN NEW; END IF;
 IF TG_OP = 'INSERT' AND NEW.status IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'New orders must be pending'; END IF;
 IF TG_OP = 'UPDATE' THEN
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN RAISE EXCEPTION 'Order progress is managed by administrators'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_order_purchase_evidence BEFORE INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.guard_order_purchase_evidence();
CREATE OR REPLACE FUNCTION public.guard_order_item_purchase_evidence() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_owner uuid; v_status text;
BEGIN
 IF auth.role() = 'service_role' OR (auth.uid() IS NULL AND coalesce(current_setting('role',true),'none') NOT IN ('anon','authenticated')) OR public.has_role(auth.uid(),'admin') THEN RETURN COALESCE(NEW,OLD); END IF;
 IF TG_OP <> 'INSERT' THEN
  SELECT user_id,status INTO v_owner,v_status FROM public.orders WHERE id=OLD.order_id;
  IF v_owner IS DISTINCT FROM auth.uid() OR v_status IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'Processed order items cannot be changed'; END IF;
 END IF;
 IF TG_OP <> 'DELETE' THEN
  SELECT user_id,status INTO v_owner,v_status FROM public.orders WHERE id=NEW.order_id;
  IF v_owner IS DISTINCT FROM auth.uid() OR v_status IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'Items can only be added to your pending order'; END IF;
 END IF;
 RETURN COALESCE(NEW,OLD);
END $$;
CREATE TRIGGER guard_order_item_purchase_evidence BEFORE INSERT OR UPDATE OR DELETE ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.guard_order_item_purchase_evidence();
CREATE OR REPLACE FUNCTION public.set_review_verified_purchase() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF TG_OP='UPDATE' THEN NEW.is_verified_purchase := OLD.is_verified_purchase; RETURN NEW; END IF;
 NEW.is_verified_purchase := EXISTS (SELECT 1 FROM public.orders o JOIN public.order_items oi ON oi.order_id=o.id WHERE o.user_id=NEW.user_id AND oi.product_id=NEW.product_id AND o.status='delivered');
 RETURN NEW;
END $$;
DROP POLICY "Users can create own starting loyalty" ON public.user_loyalty;
CREATE OR REPLACE FUNCTION public.ensure_my_starting_loyalty() RETURNS public.user_loyalty LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_row public.user_loyalty;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 INSERT INTO public.user_loyalty(user_id,total_points,available_points,pending_points,lifetime_points,current_tier,signup_bonus_claimed,first_order_bonus_claimed)
 VALUES(auth.uid(),100,100,0,100,'Bronze',true,false) ON CONFLICT (user_id) DO NOTHING;
 SELECT * INTO v_row FROM public.user_loyalty WHERE user_id=auth.uid();
 RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION public.ensure_my_starting_loyalty() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_my_starting_loyalty() TO authenticated;
