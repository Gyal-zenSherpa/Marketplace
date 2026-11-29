DROP POLICY IF EXISTS "Authenticated users can upload review media" ON storage.objects;
CREATE POLICY "Users upload review media to own folder" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'review-media' AND (storage.foldername(name))[1] = (select auth.uid()::text));

DROP POLICY IF EXISTS "Sellers can view commission config" ON public.commission_config;
CREATE POLICY "Sellers can view commission config" ON public.commission_config FOR SELECT TO authenticated
USING ((select public.has_role((select auth.uid()), 'seller')) OR (select public.has_role((select auth.uid()), 'admin')));