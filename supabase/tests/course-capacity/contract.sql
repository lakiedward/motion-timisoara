\set ON_ERROR_STOP on
BEGIN;
SET LOCAL session_replication_role = replica;
INSERT INTO public.profiles (id, email, name, role, enabled)
VALUES (md5('coach')::uuid, 'coach@local.test', 'Coach', 'COACH', true),
       (md5('owner')::uuid, 'owner@local.test', 'Owner', 'CLUB', true);
INSERT INTO public.clubs (id, owner_user_id, name, approved_at)
VALUES (md5('club')::uuid, md5('owner')::uuid, 'Club', now());
INSERT INTO public.sports (id, code, name) VALUES (md5('sport')::uuid, 'SWIM', 'Swim');
INSERT INTO public.locations (id, name, type) VALUES (md5('pool')::uuid, 'Pool', 'POOL');
SET LOCAL session_replication_role = origin;

CREATE FUNCTION pg_temp.add_course(p_club uuid, seats integer) RETURNS uuid LANGUAGE sql AS $$
    INSERT INTO public.courses (name, sport_id, coach_id, location_id, club_id, capacity)
    VALUES ('Swimming', md5('sport')::uuid, md5('coach')::uuid, md5('pool')::uuid, p_club, seats)
    RETURNING id
$$;

SELECT pg_temp.add_course(NULL, -3) AS course_id \gset
UPDATE public.courses SET capacity = -4 WHERE id = :'course_id';
UPDATE public.courses SET capacity = 1 WHERE id = :'course_id';
SET LOCAL session_replication_role = replica;
INSERT INTO public.enrollments (kind, entity_id, child_id, status)
VALUES ('COURSE', :'course_id', gen_random_uuid(), 'ACTIVE');
SET LOCAL session_replication_role = origin;
\i /tmp/migrations/00233_course_capacity_nonnegative.sql

DO $$
DECLARE
    club uuid;
    course uuid;
    seats integer;
    failed_constraint text;
BEGIN
    FOREACH club IN ARRAY ARRAY[NULL, md5('club')::uuid] LOOP
        BEGIN
            PERFORM pg_temp.add_course(club, -3);
            RAISE EXCEPTION 'Negative insert accepted';
        EXCEPTION WHEN check_violation THEN
            GET STACKED DIAGNOSTICS failed_constraint = CONSTRAINT_NAME;
            IF failed_constraint <> 'courses_capacity_nonnegative' THEN RAISE; END IF;
        END;
        FOREACH seats IN ARRAY ARRAY[NULL, 0, 3] LOOP
            course := pg_temp.add_course(club, seats);
            BEGIN
                UPDATE public.courses SET capacity = -3 WHERE id = course;
                RAISE EXCEPTION 'Negative update accepted';
            EXCEPTION WHEN check_violation THEN
                GET STACKED DIAGNOSTICS failed_constraint = CONSTRAINT_NAME;
                IF failed_constraint <> 'courses_capacity_nonnegative' THEN RAISE; END IF;
            END;
            IF NOT EXISTS (SELECT FROM public.courses WHERE id = course AND capacity IS NOT DISTINCT FROM seats)
            THEN RAISE EXCEPTION 'Capacity changed'; END IF;
            UPDATE public.courses SET capacity = 5 WHERE id = course;
            UPDATE public.courses SET capacity = seats WHERE id = course;
        END LOOP;
    END LOOP;
    IF NOT EXISTS (SELECT FROM public.courses c JOIN public.enrollments e ON c.id = e.entity_id
                   WHERE c.capacity = 1 AND e.status = 'ACTIVE' AND e.kind = 'COURSE')
    THEN RAISE EXCEPTION 'Existing enrollment changed'; END IF;
END $$;
ROLLBACK;
