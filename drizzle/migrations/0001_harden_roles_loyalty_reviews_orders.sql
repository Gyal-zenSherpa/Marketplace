CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT (_user_id = auth.uid() OR auth.role() = 'service_role' OR current_user IN ('postgres','supabase_admin'))
    AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

CREATE OR REPLACE FUNCTION public.get_user_roles(_user_id uuid)
 RETURNS app_role[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT COALESCE(array_agg(role), ARRAY[]::app_role[])
  FROM public.user_roles
  WHERE user_id = _user_id
    AND (_user_id = auth.uid() OR auth.role() = 'service_role')
$$;

CREATE OR REPLACE FUNCTION public.get_seller_commission_rate(p_seller_id uuid)
 RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_confirmed_sales integer; v_default_rate numeric; v_loyalty_rate numeric; v_loyalty_threshold integer;
BEGIN
  IF NOT (p_seller_id = auth.uid() OR auth.role() = 'service_role' OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  SELECT COUNT(*) INTO v_confirmed_sales FROM public.commission_transactions
  WHERE seller_id = p_seller_id AND payment_status != 'cancelled';
  SELECT value::numeric INTO v_default_rate FROM public.commission_config WHERE key = 'default_rate';
  SELECT value::numeric INTO v_loyalty_rate FROM public.commission_config WHERE key = 'loyalty_rate';
  SELECT value::integer INTO v_loyalty_threshold FROM public.commission_config WHERE key = 'loyalty_threshold';
  v_default_rate := COALESCE(v_default_rate, 10);
  v_loyalty_rate := COALESCE(v_loyalty_rate, 7);
  v_loyalty_threshold := COALESCE(v_loyalty_threshold, 100);
  IF v_confirmed_sales >= v_loyalty_threshold THEN RETURN v_loyalty_rate; ELSE RETURN v_default_rate; END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_user_roles(uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.get_seller_commission_rate(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_user_roles(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_seller_commission_rate(uuid) TO authenticated, service_role;

-- Loyalty: only the standard signup balance can be self-inserted
DROP POLICY IF EXISTS "System can insert loyalty" ON public.user_loyalty;
CREATE POLICY "Users can create own starting loyalty" ON public.user_loyalty FOR INSERT TO authenticated
WITH CHECK (
  (select auth.uid()) = user_id
  AND total_points <= 100 AND available_points <= 100 AND lifetime_points <= 100
  AND pending_points = 0 AND COALESCE(first_order_bonus_claimed, false) = false
);

-- Profiles: is_seller cannot be set on insert by non-admins
CREATE OR REPLACE FUNCTION public.protect_is_seller()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NULL OR has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.is_seller := false;
  ELSIF OLD.is_seller IS DISTINCT FROM NEW.is_seller THEN
    NEW.is_seller := OLD.is_seller;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS protect_is_seller_insert_trigger ON public.profiles;
CREATE TRIGGER protect_is_seller_insert_trigger BEFORE INSERT ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.protect_is_seller();

-- Reviews: compute verified purchase server-side
CREATE OR REPLACE FUNCTION public.set_review_verified_purchase()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL AND NOT has_role(auth.uid(), 'admin') THEN
    NEW.is_verified_purchase := OLD.is_verified_purchase;
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.is_verified_purchase := EXISTS (
      SELECT 1 FROM public.orders o JOIN public.order_items oi ON oi.order_id = o.id
      WHERE o.user_id = NEW.user_id AND oi.product_id = NEW.product_id
        AND o.status NOT IN ('cancelled','pending')
    );
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS set_review_verified_purchase_trigger ON public.product_reviews;
CREATE TRIGGER set_review_verified_purchase_trigger BEFORE INSERT OR UPDATE ON public.product_reviews
FOR EACH ROW EXECUTE FUNCTION public.set_review_verified_purchase();

-- Order items: price always comes from products
CREATE OR REPLACE FUNCTION public.set_order_item_price()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_price numeric; v_name text;
BEGIN
  IF auth.uid() IS NULL OR has_role(auth.uid(), 'admin') THEN RETURN NEW; END IF;
  IF NEW.quantity IS NULL OR NEW.quantity < 1 OR NEW.quantity > 100 THEN
    RAISE EXCEPTION 'Invalid quantity';
  END IF;
  SELECT price, name INTO v_price, v_name FROM public.products WHERE id = NEW.product_id;
  IF v_price IS NULL THEN RAISE EXCEPTION 'Product not found'; END IF;
  NEW.product_price := v_price;
  NEW.product_name := v_name;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS set_order_item_price_trigger ON public.order_items;
CREATE TRIGGER set_order_item_price_trigger BEFORE INSERT OR UPDATE ON public.order_items
FOR EACH ROW EXECUTE FUNCTION public.set_order_item_price();