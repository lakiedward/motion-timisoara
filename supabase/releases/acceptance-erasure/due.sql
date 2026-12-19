SELECT request.number AS "cererea", request.reason AS "motivul păstrării", request.keep_until AS "până la",
    request.acceptance_id AS "dovada", review.now AS "decizia de acum"
FROM private.data_requests request
CROSS JOIN LATERAL (SELECT private.review_acceptance(request.acceptance_id,
    CASE request.reason WHEN 'PAID_OR_PARTICIPATED' THEN 'PARTICIPATION' END) AS now) review
WHERE request.acceptance_id IS NOT NULL AND request.outcome = 'KEPT'
    AND (request.reason IS DISTINCT FROM review.now ->> 'reason' OR request.reason = 'DISPUTE')
ORDER BY request.keep_until NULLS FIRST, request.number;
