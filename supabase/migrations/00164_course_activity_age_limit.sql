-- Owner decision 2026-12-14: course and activity age ranges stop at 25
-- years, like camp age categories (00037). Competitions keep 0-120 (00071).
--
-- Both ends stay optional (NULL means no limit on that side). When both are
-- set, the minimum may not exceed the maximum. The constraints cover every
-- write path: the coach and club forms, the admin pages, the MCP tools and
-- direct REST calls.
--
-- On 2026-12-14 the product database had no course or activity row, so the
-- constraints are added validated. Before applying elsewhere, count rows with
-- an age above 25 or a reversed range; a database with such rows needs a
-- decision first (fix them, or add the constraints NOT VALID).

ALTER TABLE public.courses
    ADD CONSTRAINT courses_age_from_range_ck CHECK (age_from IS NULL OR age_from BETWEEN 0 AND 25),
    ADD CONSTRAINT courses_age_to_range_ck CHECK (age_to IS NULL OR age_to BETWEEN 0 AND 25),
    ADD CONSTRAINT courses_age_order_ck CHECK (age_from IS NULL OR age_to IS NULL OR age_from <= age_to);

ALTER TABLE public.activities
    ADD CONSTRAINT activities_age_from_range_ck CHECK (age_from IS NULL OR age_from BETWEEN 0 AND 25),
    ADD CONSTRAINT activities_age_to_range_ck CHECK (age_to IS NULL OR age_to BETWEEN 0 AND 25),
    ADD CONSTRAINT activities_age_order_ck CHECK (age_from IS NULL OR age_to IS NULL OR age_from <= age_to);
