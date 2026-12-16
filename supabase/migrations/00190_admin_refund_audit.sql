-- Refunds made by an admin appear in Admin → Jurnal (gap 3 of the Stripe test plan, confirmed by Tudor's test).
-- Number 00190: 00186 is the highest number on master; 00187 (#556), 00188 (#557) and 00189 (#559) are taken by
-- open pull requests.
--
-- private.audit_admin_refund() + trigger payment_refunds_admin_audit
--   When a refund started by an admin (origin ADMIN) becomes succeeded, the trigger writes one row through
--   private.write_admin_audit (00170): action payment.refund, actor = the admin who asked for it, entity = the
--   payment (payments) or the subscription invoice (subscription_invoices), details amount, currency, method,
--   refund_id and refund_kind (total when the succeeded refunds now cover the whole amount, else partial).
--   It runs inside the same transaction as the status change, so it covers every path: a cash refund
--   (inserted as succeeded), a card refund settled by admin-refund-payment and one settled later by the Stripe
--   webhook. A failed or pending refund writes nothing; a refund that reaches succeeded twice is logged once,
--   because the trigger only fires when the status changes to succeeded. Stripe can report a refund as
--   succeeded and later as failed (test card 4000 0000 0000 5126, Tudor's QA of #564): that change writes a
--   second row, payment.refund_fail with refund_kind failed, so the log never shows a refund that did not happen
--   without the row that cancels it. Refunds made in the Stripe dashboard
--   (origin STRIPE) have no admin and stay out of the admin log. The reason is not copied: it can hold personal
--   details, and the payment detail already shows it to the admin.
-- public.admin_audit_log(...)
--   Same arguments, checks, rows, order and grants as 00182, plus a last column "details": for payment.refund
--   and payment.refund_fail rows the amount, currency, method and refund_kind; NULL for every other action. The return type changes, so
--   the function is dropped and created again.

CREATE OR REPLACE FUNCTION private.audit_admin_refund()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_total BIGINT;
    v_refunded BIGINT;
    v_reversed BOOLEAN;
BEGIN
    IF NEW.origin <> 'ADMIN' OR NEW.admin_user_id IS NULL THEN
        RETURN NULL;
    END IF;
    v_reversed := TG_OP = 'UPDATE' AND OLD.status = 'succeeded' AND NEW.status IN ('failed', 'canceled');
    IF NOT v_reversed AND (NEW.status <> 'succeeded' OR (TG_OP = 'UPDATE' AND OLD.status = 'succeeded')) THEN
        RETURN NULL;
    END IF;

    IF NEW.payment_id IS NOT NULL THEN
        SELECT p.amount INTO v_total FROM public.payments p WHERE p.id = NEW.payment_id;
        SELECT coalesce(sum(r.amount), 0) INTO v_refunded
          FROM public.payment_refunds r
         WHERE r.payment_id = NEW.payment_id AND r.status = 'succeeded';
    ELSIF NEW.subscription_invoice_id IS NOT NULL THEN
        SELECT i.amount INTO v_total FROM public.subscription_invoices i WHERE i.id = NEW.subscription_invoice_id;
        SELECT coalesce(sum(r.amount), 0) INTO v_refunded
          FROM public.payment_refunds r
         WHERE r.subscription_invoice_id = NEW.subscription_invoice_id AND r.status = 'succeeded';
    ELSE
        RETURN NULL;
    END IF;

    PERFORM private.write_admin_audit(
        NEW.admin_user_id,
        CASE WHEN v_reversed THEN 'payment.refund_fail' ELSE 'payment.refund' END,
        CASE WHEN NEW.payment_id IS NOT NULL THEN 'payments' ELSE 'subscription_invoices' END,
        coalesce(NEW.payment_id, NEW.subscription_invoice_id),
        jsonb_build_object(
            'refund_id', NEW.id,
            'amount', NEW.amount,
            'currency', NEW.currency,
            'method', NEW.method,
            'refund_kind', CASE
                WHEN v_reversed THEN 'failed'
                WHEN v_total IS NOT NULL AND v_refunded >= v_total THEN 'total'
                ELSE 'partial' END
        )
    );
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.audit_admin_refund() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS payment_refunds_admin_audit ON public.payment_refunds;
CREATE TRIGGER payment_refunds_admin_audit
    AFTER INSERT OR UPDATE OF status ON public.payment_refunds
    FOR EACH ROW EXECUTE FUNCTION private.audit_admin_refund();

DROP FUNCTION IF EXISTS public.admin_audit_log(TIMESTAMPTZ, UUID, TEXT, INTEGER);

CREATE FUNCTION public.admin_audit_log(
    p_before TIMESTAMPTZ DEFAULT NULL,
    p_before_id UUID DEFAULT NULL,
    p_entity_type TEXT DEFAULT NULL,
    p_limit INTEGER DEFAULT 50
)
RETURNS TABLE (
    id UUID,
    created_at TIMESTAMPTZ,
    actor_user_id UUID,
    actor_name TEXT,
    action TEXT,
    entity_type TEXT,
    entity_id UUID,
    columns TEXT[],
    source TEXT,
    details JSONB
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF (SELECT public.get_my_role()) IS DISTINCT FROM 'ADMIN' THEN
        RAISE EXCEPTION 'Doar administratorii pot citi jurnalul' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
        SELECT l.id, l.timestamp, l.actor_user_id, p.name, l.action, l.target_entity_type,
               l.target_entity_id,
               coalesce(ARRAY(SELECT jsonb_array_elements_text(l.metadata -> 'columns')), '{}'),
               l.metadata ->> 'source',
               CASE WHEN l.action IN ('payment.refund', 'payment.refund_fail') THEN
                   jsonb_build_object(
                       'amount', l.metadata -> 'amount',
                       'currency', l.metadata -> 'currency',
                       'method', l.metadata -> 'method',
                       'refund_kind', l.metadata -> 'refund_kind'
                   )
               END
          FROM public.audit_logs l
          LEFT JOIN public.profiles p ON p.id = l.actor_user_id
         WHERE (l.metadata ->> 'source' = 'admin'
                OR (l.metadata ->> 'source' = 'owner' AND l.action = 'club.resubmit'))
           AND (p_before IS NULL
                OR (l.timestamp, l.id) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::UUID)))
           AND (p_entity_type IS NULL OR l.target_entity_type = p_entity_type)
         ORDER BY l.timestamp DESC, l.id DESC
         LIMIT least(greatest(coalesce(p_limit, 50), 1), 100);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_audit_log(TIMESTAMPTZ, UUID, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_audit_log(TIMESTAMPTZ, UUID, TEXT, INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';
