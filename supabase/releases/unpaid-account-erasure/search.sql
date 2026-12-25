WITH request AS (
    SELECT 'REFERINTA'::TEXT AS reference, 0::BIGINT AS amount, 'AAAA-LL-ZZ'::TEXT AS day
), unpaid AS (
    SELECT coalesce(child.parent_id, enrollment.adult_profile_id) AS profile_id, payment.*,
        to_char(payment.created_at AT TIME ZONE 'Europe/Bucharest', 'YYYY-MM-DD') AS day,
        CASE enrollment.kind
            WHEN 'COURSE' THEN (SELECT name FROM public.courses WHERE id = enrollment.entity_id)
            WHEN 'ACTIVITY' THEN (SELECT name FROM public.activities WHERE id = enrollment.entity_id)
            WHEN 'CAMP' THEN (SELECT title FROM public.camps WHERE id = enrollment.entity_id)
            WHEN 'COMPETITION' THEN (SELECT title FROM public.competitions WHERE id = enrollment.entity_id)
        END AS offer
    FROM public.payments payment
    JOIN public.enrollments enrollment ON enrollment.id = payment.enrollment_id
    LEFT JOIN public.children child ON child.id = enrollment.child_id
    WHERE payment.method = 'CARD' AND payment.status IN ('PENDING', 'FAILED') AND payment.paid_at IS NULL
)
SELECT unpaid.profile_id, unpaid.gateway_txn_id AS "referința Stripe", sum(unpaid.amount) AS "suma în bani",
    min(unpaid.day) AS "ziua", string_agg(DISTINCT coalesce(unpaid.offer, 'ofertă ștearsă'), ', ') AS "oferta",
    CASE WHEN bool_and(unpaid.release_confirmed_at IS NOT NULL) THEN 'da' ELSE 'nu' END AS "închisă la Stripe"
FROM unpaid
JOIN public.profiles profile ON profile.id = unpaid.profile_id AND profile.deleted_at IS NOT NULL
CROSS JOIN request
GROUP BY unpaid.profile_id, unpaid.gateway_txn_id, coalesce(unpaid.gateway_txn_id, unpaid.id::TEXT),
    request.reference, request.amount, request.day
HAVING unpaid.gateway_txn_id = request.reference
    OR (sum(unpaid.amount) = request.amount AND bool_or(unpaid.day = request.day))
ORDER BY min(unpaid.created_at), unpaid.profile_id;
