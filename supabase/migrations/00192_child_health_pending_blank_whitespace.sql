-- 00192 — A health field that holds only whitespace (tabs, line breaks, spaces) is empty, not health data.
--
-- Number 00192, reserved in Shared/Motion/migratii-rezervate.md. Apply after 00188 (it reads child_health_pending).
--
-- 00188 moved existing values to public.child_health_pending with nullif(btrim(value), ''), and btrim() removes
-- only spaces, so a value such as E'\t \n' was kept as pending health data and would come back on consent
-- (Tudor's QA of PR #557). This migration empties such fields in the pending rows and deletes a pending row that
-- is left with no field. Real text is not changed.

UPDATE public.child_health_pending
SET allergies = CASE WHEN allergies ~ '^[[:space:]]*$' THEN NULL ELSE allergies END,
    medical_notes = CASE WHEN medical_notes ~ '^[[:space:]]*$' THEN NULL ELSE medical_notes END,
    dietary_restrictions = CASE WHEN dietary_restrictions ~ '^[[:space:]]*$' THEN NULL ELSE dietary_restrictions END
WHERE allergies ~ '^[[:space:]]*$'
   OR medical_notes ~ '^[[:space:]]*$'
   OR dietary_restrictions ~ '^[[:space:]]*$';

DELETE FROM public.child_health_pending
WHERE allergies IS NULL AND medical_notes IS NULL AND dietary_restrictions IS NULL;
