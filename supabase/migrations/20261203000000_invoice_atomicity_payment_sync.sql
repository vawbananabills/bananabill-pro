-- ============================================================================
-- 1. Atomic invoice create/update via Postgres RPCs (single transaction).
--
--    Previously the client issued 5+ separate statements (invoice -> items ->
--    loose items -> payment -> company counter). A failure midway left an
--    orphan invoice with no items, and updateInvoice deleted all items before
--    re-inserting them, so a failure left an empty invoice. Both operations
--    now run inside one plpgsql function = one transaction.
--
--    The functions are SECURITY INVOKER, so all existing RLS policies still
--    apply exactly as they do for direct table access.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_invoice_with_items(
  p_invoice jsonb,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_loose_items jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_company_id uuid := (p_invoice->>'company_id')::uuid;
  v_created_by uuid := (p_invoice->>'created_by')::uuid;
  v_customer_id uuid := (p_invoice->>'customer_id')::uuid;
  v_invoice_date date := (p_invoice->>'date')::date;
  v_invoice_number text := p_invoice->>'invoice_number';
  v_received numeric := GREATEST(COALESCE((p_invoice->>'received_amount')::numeric, 0), 0);
  v_payment_method text;
  v_invoice public.invoices;
  v_item jsonb;
BEGIN
  IF v_company_id IS NULL OR v_invoice_number IS NULL THEN
    RAISE EXCEPTION 'company_id and invoice_number are required';
  END IF;

  -- 1. Invoice header
  INSERT INTO public.invoices (
    company_id, invoice_number, customer_id, date, subtotal, discount,
    other_charges, total, received_amount, payment_type, status, notes, created_by
  ) VALUES (
    v_company_id,
    v_invoice_number,
    v_customer_id,
    COALESCE(v_invoice_date, CURRENT_DATE),
    GREATEST(COALESCE((p_invoice->>'subtotal')::numeric, 0), 0),
    GREATEST(COALESCE((p_invoice->>'discount')::numeric, 0), 0),
    GREATEST(COALESCE((p_invoice->>'other_charges')::numeric, 0), 0),
    GREATEST(COALESCE((p_invoice->>'total')::numeric, 0), 0),
    v_received,
    COALESCE(p_invoice->>'payment_type', 'cash'),
    COALESCE(p_invoice->>'status', 'pending'),
    p_invoice->>'notes',
    v_created_by
  )
  RETURNING * INTO v_invoice;

  -- 2. Regular items (fires the purchases trigger, same as direct inserts)
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) LOOP
    INSERT INTO public.invoice_items (
      invoice_id, vendor_id, product_id, quantity,
      gross_weight, box_weight, benches_weight, net_weight, rate, total
    ) VALUES (
      v_invoice.id,
      (v_item->>'vendor_id')::uuid,
      (v_item->>'product_id')::uuid,
      COALESCE((v_item->>'quantity')::numeric, 1),
      GREATEST(COALESCE((v_item->>'gross_weight')::numeric, 0), 0),
      GREATEST(COALESCE((v_item->>'box_weight')::numeric, 0), 0),
      GREATEST(COALESCE((v_item->>'benches_weight')::numeric, 0), 0),
      GREATEST(COALESCE((v_item->>'net_weight')::numeric, 0), 0),
      GREATEST(COALESCE((v_item->>'rate')::numeric, 0), 0),
      GREATEST(COALESCE((v_item->>'total')::numeric, 0), 0)
    );
  END LOOP;

  -- 3. Loose items
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_loose_items, '[]'::jsonb)) LOOP
    INSERT INTO public.loose_invoice_items (
      invoice_id, vendor_id, loose_product_id, product_name,
      net_weight, weight_unit, rate, total
    ) VALUES (
      v_invoice.id,
      (v_item->>'vendor_id')::uuid,
      (v_item->>'loose_product_id')::uuid,
      v_item->>'product_name',
      GREATEST(COALESCE((v_item->>'net_weight')::numeric, 0), 0),
      COALESCE(v_item->>'weight_unit', 'kg'),
      GREATEST(COALESCE((v_item->>'rate')::numeric, 0), 0),
      GREATEST(COALESCE((v_item->>'total')::numeric, 0), 0)
    );
  END LOOP;

  -- 4. Payment record for the received amount (kept in step with received_amount)
  IF v_received > 0 THEN
    v_payment_method := CASE COALESCE(p_invoice->>'payment_type', 'cash')
      WHEN 'credit' THEN 'credit'
      WHEN 'bank' THEN 'bank_transfer'
      ELSE 'cash'
    END;

    INSERT INTO public.payments (
      company_id, invoice_id, customer_id, amount, payment_date,
      payment_method, notes, created_by
    ) VALUES (
      v_company_id,
      v_invoice.id,
      v_customer_id,
      v_received,
      COALESCE(v_invoice_date, CURRENT_DATE),
      v_payment_method,
      'Payment received with invoice ' || v_invoice_number,
      v_created_by
    );
    -- The payments trigger below re-derives received_amount/status from the
    -- payments table; the values inserted above already match it.
  END IF;

  -- 5. Advance the company invoice counter
  UPDATE public.companies
  SET next_invoice_number = COALESCE(next_invoice_number, 1) + 1
  WHERE id = v_company_id;

  RETURN to_jsonb(v_invoice);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_invoice_with_items(
  p_invoice_id uuid,
  p_invoice jsonb,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_loose_items jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_invoice public.invoices;
  v_item jsonb;
  v_received numeric;
  v_payment_method text;
  v_auto_payment_id uuid;
  v_other_payments_sum numeric;
  v_auto_amount numeric;
BEGIN
  -- 1. Invoice header (RLS ensures the invoice belongs to the caller's company)
  UPDATE public.invoices
  SET
    invoice_number = p_invoice->>'invoice_number',
    customer_id = (p_invoice->>'customer_id')::uuid,
    date = COALESCE((p_invoice->>'date')::date, CURRENT_DATE),
    subtotal = GREATEST(COALESCE((p_invoice->>'subtotal')::numeric, 0), 0),
    discount = GREATEST(COALESCE((p_invoice->>'discount')::numeric, 0), 0),
    other_charges = GREATEST(COALESCE((p_invoice->>'other_charges')::numeric, 0), 0),
    total = GREATEST(COALESCE((p_invoice->>'total')::numeric, 0), 0),
    received_amount = GREATEST(COALESCE((p_invoice->>'received_amount')::numeric, 0), 0),
    payment_type = COALESCE(p_invoice->>'payment_type', 'cash'),
    status = COALESCE(p_invoice->>'status', 'pending'),
    notes = p_invoice->>'notes'
  WHERE id = p_invoice_id
  RETURNING * INTO v_invoice;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found or not accessible';
  END IF;

  -- 2. Replace items. Deleting first is safe here because the whole function
  --    is one transaction: any failure below rolls the deletes back too.
  --    (purchases rows cascade-delete with invoice_items and are recreated
  --    by the on_invoice_item_created trigger.)
  DELETE FROM public.invoice_items WHERE invoice_id = p_invoice_id;
  DELETE FROM public.loose_invoice_items WHERE invoice_id = p_invoice_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) LOOP
    INSERT INTO public.invoice_items (
      invoice_id, vendor_id, product_id, quantity,
      gross_weight, box_weight, benches_weight, net_weight, rate, total
    ) VALUES (
      p_invoice_id,
      (v_item->>'vendor_id')::uuid,
      (v_item->>'product_id')::uuid,
      COALESCE((v_item->>'quantity')::numeric, 1),
      GREATEST(COALESCE((v_item->>'gross_weight')::numeric, 0), 0),
      GREATEST(COALESCE((v_item->>'box_weight')::numeric, 0), 0),
      GREATEST(COALESCE((v_item->>'benches_weight')::numeric, 0), 0),
      GREATEST(COALESCE((v_item->>'net_weight')::numeric, 0), 0),
      GREATEST(COALESCE((v_item->>'rate')::numeric, 0), 0),
      GREATEST(COALESCE((v_item->>'total')::numeric, 0), 0)
    );
  END LOOP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_loose_items, '[]'::jsonb)) LOOP
    INSERT INTO public.loose_invoice_items (
      invoice_id, vendor_id, loose_product_id, product_name,
      net_weight, weight_unit, rate, total
    ) VALUES (
      p_invoice_id,
      (v_item->>'vendor_id')::uuid,
      (v_item->>'loose_product_id')::uuid,
      v_item->>'product_name',
      GREATEST(COALESCE((v_item->>'net_weight')::numeric, 0), 0),
      COALESCE(v_item->>'weight_unit', 'kg'),
      GREATEST(COALESCE((v_item->>'rate')::numeric, 0), 0),
      GREATEST(COALESCE((v_item->>'total')::numeric, 0), 0)
    );
  END LOOP;

  -- 3. Sync the auto-created payment so the sum of ALL payments linked to the
  --    invoice equals the received amount from the form. Any extra manual
  --    payments stay untouched; the auto payment absorbs the difference.
  v_received := GREATEST(COALESCE((p_invoice->>'received_amount')::numeric, 0), 0);

  SELECT id INTO v_auto_payment_id
  FROM public.payments
  WHERE invoice_id = p_invoice_id
    AND notes LIKE 'Payment received%'
  ORDER BY created_at
  LIMIT 1;

  SELECT COALESCE(SUM(amount + discount), 0) INTO v_other_payments_sum
  FROM public.payments
  WHERE invoice_id = p_invoice_id
    AND (v_auto_payment_id IS NULL OR id <> v_auto_payment_id);

  v_auto_amount := v_received - v_other_payments_sum;

  v_payment_method := CASE COALESCE(p_invoice->>'payment_type', 'cash')
    WHEN 'credit' THEN 'credit'
    WHEN 'bank' THEN 'bank_transfer'
    ELSE 'cash'
  END;

  IF v_auto_payment_id IS NOT NULL THEN
    IF v_auto_amount > 0 THEN
      UPDATE public.payments
      SET amount = v_auto_amount,
          payment_date = COALESCE((p_invoice->>'date')::date, CURRENT_DATE),
          payment_method = v_payment_method
      WHERE id = v_auto_payment_id;
    ELSE
      DELETE FROM public.payments WHERE id = v_auto_payment_id;
    END IF;
  ELSIF v_auto_amount > 0 THEN
    INSERT INTO public.payments (
      company_id, invoice_id, customer_id, amount, payment_date,
      payment_method, notes, created_by
    ) VALUES (
      v_invoice.company_id,
      p_invoice_id,
      (p_invoice->>'customer_id')::uuid,
      v_auto_amount,
      COALESCE((p_invoice->>'date')::date, CURRENT_DATE),
      v_payment_method,
      'Payment received for invoice ' || COALESCE(p_invoice->>'invoice_number', ''),
      v_invoice.created_by
    );
  END IF;

  RETURN to_jsonb(v_invoice);
END;
$$;

-- ============================================================================
-- 2. Keep invoices.received_amount + status derived from the payments table.
--
--    Before this trigger, received_amount was maintained by incremental
--    client-side arithmetic (received += amount + discount on create,
--    received -= amount on delete). Deleting or editing a payment that had a
--    discount ("less amount") or that had been edited left received_amount
--    stale, so the invoice outstanding and the customer balance drifted
--    apart. The trigger now re-derives both values from the payments table
--    after EVERY payment insert/update/delete.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.recalc_invoice_payment_sync(p_invoice_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_paid numeric;
BEGIN
  IF p_invoice_id IS NULL THEN
    RETURN;
  END IF;

  SELECT COALESCE(SUM(amount + discount), 0) INTO v_paid
  FROM public.payments
  WHERE invoice_id = p_invoice_id;

  UPDATE public.invoices
  SET received_amount = v_paid,
      status = CASE
        WHEN v_paid >= COALESCE(total, 0) THEN 'paid'
        WHEN v_paid > 0 THEN 'partial'
        ELSE 'pending'
      END
  WHERE id = p_invoice_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_invoice_received_amount()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.recalc_invoice_payment_sync(OLD.invoice_id);
    RETURN OLD;
  END IF;

  -- Payment re-linked to a different invoice? Recalculate both sides.
  IF TG_OP = 'UPDATE' AND OLD.invoice_id IS DISTINCT FROM NEW.invoice_id THEN
    PERFORM public.recalc_invoice_payment_sync(OLD.invoice_id);
  END IF;

  PERFORM public.recalc_invoice_payment_sync(NEW.invoice_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payments_sync_invoice ON public.payments;
CREATE TRIGGER trg_payments_sync_invoice
  AFTER INSERT OR UPDATE OR DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.sync_invoice_received_amount();

-- One-time backfill so existing invoices match the derived values.
DO $$
DECLARE
  v_invoice record;
BEGIN
  FOR v_invoice IN SELECT id FROM public.invoices LOOP
    PERFORM public.recalc_invoice_payment_sync(v_invoice.id);
  END LOOP;
END;
$$;