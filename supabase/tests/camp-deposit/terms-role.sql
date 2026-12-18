\set ON_ERROR_STOP on
SELECT 1 / (NOT rolsuper)::INTEGER FROM pg_roles WHERE rolname = 'postgres';
SELECT 1 / (NOT has_parameter_privilege('postgres', 'motion.camp_terms_expected', 'SET'))::INTEGER;
GRANT ALL ON SCHEMA public, private TO postgres;
GRANT ALL ON ALL TABLES IN SCHEMA public, private TO postgres;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public, private TO postgres;
ALTER TABLE public.camps OWNER TO postgres;
SELECT format('ALTER FUNCTION %s OWNER TO postgres', oid::regprocedure)
    FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'save_camp_offer' \gexec
SET SESSION AUTHORIZATION postgres;
\i /tmp/migrations/00210_camp_terms_revision.sql
RESET SESSION AUTHORIZATION;
SELECT 1 / (count(*) = 1)::INTEGER FROM pg_proc WHERE pronamespace = 'public'::regnamespace
    AND proname = 'save_camp_offer' AND proowner = 'postgres'::regrole AND NOT proconfig::TEXT LIKE '%motion.%';
