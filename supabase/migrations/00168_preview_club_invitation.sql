-- Public preview of a club coach invitation, for the shareable link
-- /invitatie/:code (spec 2026-12-15-club-from-coach-account.md).
--
-- The landing page shows which club invited the coach before they sign in or
-- create an account. The function answers only the club name and the code
-- state; it never returns ids, use counts, expiry dates or the creator. An
-- unknown code returns no club name. Codes are 8 characters from a
-- 32-character alphabet (40 bits), so guessing a valid code is impractical.
-- Redemption is unchanged and still goes through join_club_by_invitation()
-- and redeem_coach_invitation().

CREATE OR REPLACE FUNCTION public.preview_club_invitation(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_code TEXT := btrim(coalesce(p_code, ''));
    v_invitation public.club_invitation_codes;
    v_club_name TEXT;
BEGIN
    IF length(v_code) NOT BETWEEN 5 AND 128 THEN
        RETURN jsonb_build_object('status', 'invalid', 'clubName', NULL);
    END IF;

    SELECT * INTO v_invitation FROM public.club_invitation_codes WHERE code = v_code;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'invalid', 'clubName', NULL);
    END IF;

    SELECT name INTO v_club_name FROM public.clubs WHERE id = v_invitation.club_id;

    RETURN jsonb_build_object(
        'status',
        CASE
            WHEN v_invitation.expires_at IS NOT NULL
                AND v_invitation.expires_at <= clock_timestamp() THEN 'expired'
            WHEN v_invitation.max_uses <= 0 OR v_invitation.current_uses < 0
                OR v_invitation.current_uses >= v_invitation.max_uses THEN 'used'
            ELSE 'valid'
        END,
        'clubName', v_club_name
    );
END;
$$;

REVOKE ALL ON FUNCTION public.preview_club_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preview_club_invitation(TEXT)
    TO anon, authenticated, service_role;
