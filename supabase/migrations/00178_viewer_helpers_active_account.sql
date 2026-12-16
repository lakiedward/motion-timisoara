-- Viewer helpers require an active caller account.
--
-- 00116 added two SECURITY DEFINER helpers behind offer_listed(), club_listed()
-- and coach_listed():
--   * private.viewer_reads_all_organizers() returned true for every COACH,
--     CLUB or ADMIN profile, so a disabled (profiles.enabled = false) or
--     soft-deleted (profiles.deleted_at IS NOT NULL) organizer kept reading
--     offers, club cards and coach profiles of organizers without access.
--   * private.viewer_enrolled_offers() returned the offers of the caller's
--     enrollments for a disabled or soft-deleted parent as well.
-- Both now also require private.caller_is_active() (00129: the caller's
-- profile is enabled and not soft-deleted), the same rule get_my_role() and
-- my_club_ids() already follow. An inactive caller gets false and an empty
-- set; active callers see exactly what they saw before.
--
-- Signatures, return types, SECURITY DEFINER, search_path = '' and the
-- privileges (no EXECUTE for PUBLIC, anon or authenticated) stay as in 00116.
-- offer_listed(), club_listed(), coach_listed() and the SELECT policies are
-- not redefined: they call these helpers, so they pick the rule up. Owner
-- branches (own courses, own club row, own coach profile) are unchanged.
--
-- Independent of 00175, 00176 and 00177 (open branches when this was written;
-- 00177 redefines offer_listed() and still calls these helpers). Apply after
-- 00116 and 00129.

CREATE OR REPLACE FUNCTION private.viewer_reads_all_organizers()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT COALESCE((SELECT p.role IN ('COACH', 'CLUB', 'ADMIN')
                     FROM public.profiles p WHERE p.id = auth.uid()), false)
        AND (SELECT private.caller_is_active())
$$;
REVOKE ALL ON FUNCTION private.viewer_reads_all_organizers() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.viewer_enrolled_offers()
RETURNS TABLE (kind TEXT, entity_id UUID, club_id UUID, coach_id UUID)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    WITH mine AS (
        SELECT DISTINCT e.kind, e.entity_id
        FROM public.enrollments e
        LEFT JOIN public.children ch ON ch.id = e.child_id
        WHERE auth.uid() IS NOT NULL
          AND (SELECT private.caller_is_active())
          AND (ch.parent_id = auth.uid() OR e.adult_profile_id = auth.uid())
    )
    SELECT m.kind, m.entity_id, o.club_id, o.coach_id
    FROM mine m
    JOIN LATERAL (
        SELECT c.club_id, c.coach_id FROM public.courses c WHERE m.kind = 'COURSE' AND c.id = m.entity_id
        UNION ALL
        SELECT c.club_id, c.coach_id FROM public.camps c WHERE m.kind = 'CAMP' AND c.id = m.entity_id
        UNION ALL
        SELECT a.club_id, a.coach_id FROM public.activities a WHERE m.kind = 'ACTIVITY' AND a.id = m.entity_id
        UNION ALL
        SELECT c.club_id, c.coach_id FROM public.competitions c WHERE m.kind = 'COMPETITION' AND c.id = m.entity_id
    ) o ON true
$$;
REVOKE ALL ON FUNCTION private.viewer_enrolled_offers() FROM PUBLIC, anon, authenticated;
