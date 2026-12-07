CREATE OR REPLACE FUNCTION public.guard_commission_self_edit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND (OLD.seller_id = auth.uid() OR NEW.seller_id = auth.uid()) THEN
    RAISE EXCEPTION 'You cannot change commission records for your own sales';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_commission_self_edit() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS guard_commission_self_edit ON public.commission_transactions;
CREATE TRIGGER guard_commission_self_edit BEFORE UPDATE ON public.commission_transactions
FOR EACH ROW EXECUTE FUNCTION public.guard_commission_self_edit();

CREATE OR REPLACE FUNCTION public.guard_application_self_review()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NEW.user_id = auth.uid() AND NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status <> 'pending' THEN
    RAISE EXCEPTION 'You cannot review your own seller application';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_application_self_review() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS guard_application_self_review ON public.seller_applications;
CREATE TRIGGER guard_application_self_review BEFORE UPDATE ON public.seller_applications
FOR EACH ROW EXECUTE FUNCTION public.guard_application_self_review();

CREATE OR REPLACE FUNCTION public.protect_is_seller()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF has_role(auth.uid(), 'admin') AND NEW.user_id IS DISTINCT FROM auth.uid() THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.is_seller := false;
  ELSIF OLD.is_seller IS DISTINCT FROM NEW.is_seller THEN
    NEW.is_seller := OLD.is_seller;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.get_seller_commission_rate(p_seller_id uuid)
 RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_confirmed_sales integer; v_default_rate numeric; v_loyalty_rate numeric; v_loyalty_threshold integer;
BEGIN
  IF p_seller_id IS NULL OR NOT coalesce(p_seller_id = auth.uid() OR auth.role() = 'service_role' OR public.has_role(auth.uid(), 'admin'), false) THEN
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
END $function$;