SELECT request.number AS "cererea", request.reason AS "motivul păstrării", request.keep_until AS "până la",
    request.acceptance_id AS "dovada", review.now AS "decizia de acum"
FROM private.data_requests request
CROSS JOIN LATERAL (SELECT private.review_acceptance(request.acceptance_id,
    p_received => request.received_on) AS now) review
WHERE request.acceptance_id IS NOT NULL AND request.outcome = 'KEPT'
    AND (request.reason IS DISTINCT FROM review.now ->> 'reason' OR request.reason IN ('DISPUTE', 'CARD_OPEN')
        OR request.keep_until <= (now() AT TIME ZONE 'Europe/Bucharest')::DATE)
ORDER BY request.keep_until NULLS FIRST, request.number;
