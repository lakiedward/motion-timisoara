BEGIN;
DO $$
DECLARE
  i int;
  before public.payments;
  p public.payments;
  change text;
BEGIN
  FOR i IN 1..4 LOOP
    SET LOCAL ROLE service_role;
    PERFORM public.test_refused(format('SELECT public.test_refund(%s,1000,false)',i),'22023');
    SET LOCAL ROLE authenticated;
    PERFORM public.test_collect(i,'DEPOSIT');
    SET LOCAL ROLE service_role;
    PERFORM public.test_refused(format('SELECT public.test_refund(%s,3000,true)',i),'22023');
    PERFORM public.test_refused(format('UPDATE public.payments SET status=''SUCCEEDED'' WHERE id=%L',public.test_id(300+i)),'23514');
    SET LOCAL ROLE authenticated;
    PERFORM public.test_collect(i,'BALANCE');
    SET LOCAL ROLE service_role;
    SELECT * INTO STRICT before FROM public.payments WHERE id=public.test_id(300+i);
    ASSERT before.status='SUCCEEDED';
    FOREACH change IN ARRAY ARRAY['status=''PARTIAL''','status=''REFUNDED''','status=''PENDING''','status=''FAILED''',
      'amount_refunded=5000','status=''PARTIAL'',amount_refunded=5000','status=''REFUNDED'',amount_refunded=12000',
      'paid_at=now()-interval ''1 day''','deposit_paid_at=null','deposit_amount=0','amount=11000'] LOOP
      PERFORM public.test_refused(format('UPDATE public.payments SET %s WHERE id=%L',change,before.id),'23514');
    END LOOP;
    UPDATE public.payments SET updated_at=now() WHERE id=before.id;
    IF i<3 THEN
      PERFORM public.test_refund(i,5000,false);
      SELECT * INTO STRICT p FROM public.payments WHERE id=before.id;
      ASSERT p.status='PARTIAL' AND p.amount_refunded=5000;
      ASSERT (SELECT status='ACTIVE' FROM public.enrollments WHERE id=p.enrollment_id);
      PERFORM public.test_refused(format('UPDATE public.payments SET status=''SUCCEEDED'',amount_refunded=0 WHERE id=%L',p.id),'23514');
      PERFORM public.test_refused(format('SELECT public.test_refund(%s,7001,false)',i),'22023');
      PERFORM set_config('request.jwt.claim.sub',public.test_id(4)::text,true);
      SET LOCAL ROLE authenticated;
      ASSERT EXISTS(SELECT FROM public.get_admin_payments(now()-interval '1 day',now()+interval '1 day')
        WHERE id=before.id AND status='PARTIAL' AND collected_amount=7000 AND balance_amount=0);
      ASSERT EXISTS(SELECT FROM public.get_cash_payments() WHERE payment_id=before.id AND collected_amount=7000 AND balance_amount=0);
      SET LOCAL ROLE service_role;
      PERFORM public.test_refund(i,7000,true);
    ELSE
      PERFORM public.test_refused(format('SELECT public.test_refund(%s,12001,true)',i),'22023');
      PERFORM public.test_refund(i,12000,true);
    END IF;
    SELECT * INTO STRICT p FROM public.payments WHERE id=before.id;
    ASSERT p.status='REFUNDED' AND p.amount_refunded=12000 AND p.paid_at=before.paid_at
      AND p.deposit_paid_at=before.deposit_paid_at AND p.deposit_amount=3000;
    ASSERT (SELECT status='CANCELLED' FROM public.enrollments WHERE id=p.enrollment_id);
    PERFORM public.test_refused(format('SELECT public.test_refund(%s,12000,true)',i),'22023');
    ASSERT (SELECT sum(amount)=12000 AND bool_and(status='succeeded') FROM public.payment_refunds WHERE payment_id=p.id);
    SET LOCAL ROLE authenticated;
    PERFORM public.test_refused(format('SELECT public.test_refund(%s,1,false)',i),'42501');
    RESET ROLE;
  END LOOP;
END $$;
ROLLBACK;
