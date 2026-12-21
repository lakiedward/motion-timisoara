REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.profiles FROM anon, authenticated;
GRANT UPDATE (name, phone) ON public.profiles TO authenticated;

ALTER POLICY profiles_update ON public.profiles
    USING (
        (id = (SELECT auth.uid()) AND (SELECT public.get_my_role()) IS NOT NULL)
        OR (SELECT public.get_my_role()) = 'ADMIN'
    )
    WITH CHECK (
        (id = (SELECT auth.uid()) AND (SELECT public.get_my_role()) IS NOT NULL)
        OR (SELECT public.get_my_role()) = 'ADMIN'
    );
