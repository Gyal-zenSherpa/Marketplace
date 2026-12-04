CREATE TABLE public.assistant_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.assistant_access TO authenticated;
GRANT ALL ON public.assistant_access TO service_role;
ALTER TABLE public.assistant_access ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own or admin can view assistant access" ON public.assistant_access FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Users request own assistant access" ON public.assistant_access FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id AND status = 'pending' AND reviewed_by IS NULL);
CREATE POLICY "Admins update assistant access" ON public.assistant_access FOR UPDATE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin'))) WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Admins delete assistant access" ON public.assistant_access FOR DELETE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')));
CREATE TRIGGER update_assistant_access_updated_at BEFORE UPDATE ON public.assistant_access
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();