-- Owner decision 2026-12-14: coach and club accounts are free. No feature
-- depends on a subscription any more (docs/project-decisions.md).
--
-- Until now the access rules of 00107/00116/00117/00123 were dormant only
-- while subscription_settings.launch_at stayed NULL, and the club coach limit
-- applied as soon as a club row carried a plan, a scheduled plan or a
-- Checkout hold, whatever launch_at said. This migration makes both rules
-- permanently open, so setting launch_at or an old Stripe subscription
-- event can no longer hide a coach, a club or their offers, refuse a new
-- enrollment, a course renewal or a package checkout, or cap the coaches of
-- a club:
--   * private.subscriber_has_access_at() returns true for every well formed
--     subscriber (exactly one of club or coach). offer_has_access(),
--     subscriber_has_access(), coach_has_access(), offer_listed(),
--     club_listed(), coach_listed(), enrollment_offer_has_access(),
--     my_covering_club_ids() and the SUBSCRIPTION_INACTIVE checks in the
--     enrollment trigger, 00147 and 00149 all read it.
--   * private.club_coach_limit() returns NULL (no limit), which the
--     club_coaches trigger and club_coach_capacity() already treat as open.
-- Tables, plans, triggers, Stripe billing functions and the existing rows stay
-- in place for a possible return; restoring the bodies from 00107 and 00123
-- brings the rules back. Grants are unchanged (CREATE OR REPLACE keeps them).

CREATE OR REPLACE FUNCTION private.subscriber_has_access_at(
    p_club_id UUID,
    p_coach_user_id UUID,
    p_at TIMESTAMPTZ
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT (p_club_id IS NULL) <> (p_coach_user_id IS NULL)
$$;

CREATE OR REPLACE FUNCTION private.club_coach_limit(p_club_id UUID)
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT NULL::INTEGER
$$;
