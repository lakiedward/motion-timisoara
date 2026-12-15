-- Owner request 2026-12-15: organizers can add locations outside Romania
-- (for example Radstadt, Austria, for a camp abroad).
--
-- `country` is the ISO 3166-1 alpha-2 code of the location. Every existing row
-- is in Romania, so the default 'RO' keeps them unchanged and old clients that
-- do not send the column keep creating Romanian locations. For other countries
-- `county` holds the free-text region (for example "Salzburg") and `city` the
-- locality; both columns were already free text.
--
-- Table grants are table-level (no column grants on locations), so the new
-- column is readable and writable exactly like `county`.

ALTER TABLE public.locations
    ADD COLUMN country TEXT NOT NULL DEFAULT 'RO'
        CONSTRAINT locations_country_iso_ck CHECK (country ~ '^[A-Z]{2}$');

COMMENT ON COLUMN public.locations.country IS
    'ISO 3166-1 alpha-2 country code; RO by default. For RO, county is a Romanian county; otherwise a free-text region.';
