-- ============================================================================
-- A1: Invoice numbers must be unique and generated server-side.
--
-- Previously the number was built client-side from the (possibly stale)
-- cached company.next_invoice_number, so two invoices saved in the same
-- session — or by two devices — could get the SAME number. Nothing in the
-- schema stopped it.
--
-- This migration:
--   1. de-duplicates any existing numbers (keeps the oldest, suffixes the
--      later ones with -2, -3, ...),
--   2. adds a UNIQUE index on (company_id, invoice_number) as the hard
--      guarantee,
--   3. rewrites create_invoice_with_items so the number is derived from a
--      row-locked companies counter INSIDE the transaction (concurrent
--      creates serialize; the client-supplied number is ignored).
-- ============================================================================

-- 1. De-duplicate existing invoice numbers per company
WITH ranked AS (
  SELECT id, ROW_NUMBER() OVER (
    PARTITION BY company_id, invoice_number
    ORDER BY created_at, id
  ) AS rn
  FROM public.invoices
)
UPDATE public.invoices i
SET invoice_number = i.invoice_number || '-' || r.rn::text
FROM ranked r
WHERE i.id = r.id AND r.rn > 1;

-- 2. Hard guarantee going forward
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_company_number
  ON public.invoices (company_id, invoice_number);

-- 3. Atomic server-side numbering (same signature as before)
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
  v_invoice_number text;
  v_prefix text;
  v_next_num integer;
  v_received numeric := GREATEST(COALESCE((p_invoice->>'received_amount')::numeric, 0), 0);
  v_payment_method text;
  v_invoice public.invoices;
  v_item jsonb;
BEGIN
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'company_id is required';
  END IF;

  -- Reserve the next invoice number atomically. The FOR UPDATE lock
  -- serializes concurrent creates, so two devices can never take the same
  -- number. The client-supplied invoice_number is intentionally ignored.
  SELECT COALESCE(invoice_prefix, 'INV-'), COALESCE(next_invoice_number, 1)
  INTO v_prefix, v_next_num
  FROM public.companies
  WHERE id = v_company_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Company not found';
  END IF;

  v_invoice_number := v_prefix || LPAD(v_next_num::text, 3, '0');

  UPDATE public.companies
  SET next_invoice_number = v_next_num + 1
  WHERE id = v_company_id;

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
    -- The payments trigger re-derives received_amount/status from the
    -- payments table; the values inserted above already match it.
  END IF;

  RETURN to_jsonb(v_invoice);
END;
$$;