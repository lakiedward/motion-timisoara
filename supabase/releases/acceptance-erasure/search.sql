WITH request AS (
    SELECT 'REFERINTA'::TEXT AS reference, 'OFERTA'::TEXT AS offer, 'AAAA-LL-ZZ'::TEXT AS day, 'METODA'::TEXT AS method
), proofs AS (
    SELECT proof.id, proof.kind, proof.payment_method, private.review_acceptance(proof.id) AS review,
        profile.deleted_at IS NOT NULL AS deleted,
        ARRAY(SELECT coalesce(payment.gateway_txn_id, 'paymentId:' || payment.id) FROM public.payments payment
            WHERE payment.enrollment_id = ANY (proof.enrollment_ids)
            UNION ALL SELECT invoice.smartbill_series || invoice.smartbill_number FROM public.invoices invoice
            JOIN public.payments payment ON payment.id = invoice.payment_id
            WHERE payment.enrollment_id = ANY (proof.enrollment_ids)
              AND invoice.smartbill_series || invoice.smartbill_number IS NOT NULL) AS payment_references
    FROM public.checkout_acceptances proof
    JOIN public.profiles profile ON profile.id = proof.user_id
)
SELECT proofs.id AS "dovada", proofs.review ->> 'offer' AS "oferta", proofs.review ->> 'accepted_on' AS "ziua",
    proofs.payment_method AS "metoda", proofs.payment_references AS "referințe",
    CASE WHEN proofs.deleted THEN 'da' ELSE 'nu' END AS "cont șters",
    concat_ws(' ', proofs.review ->> 'decision', proofs.review ->> 'reason', proofs.review ->> 'keep_until') AS "decizia de acum"
FROM proofs CROSS JOIN request
WHERE request.reference = ANY (proofs.payment_references)
    OR (proofs.review ->> 'accepted_on' = request.day AND proofs.payment_method = request.method
        AND strpos(lower(proofs.review ->> 'offer'), lower(request.offer)) > 0)
ORDER BY proofs.review ->> 'accepted_on', proofs.id;
