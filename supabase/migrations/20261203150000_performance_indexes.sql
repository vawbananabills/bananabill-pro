-- C10: Indexes for the list/query patterns the app actually runs.
-- Each statement is idempotent, so this migration is safe to re-run.

-- Invoice list: company scoping + newest-first ordering / date-range filters.
CREATE INDEX IF NOT EXISTS idx_invoices_company_created_at
  ON public.invoices (company_id, created_at DESC);

-- Payments list & daybook: company scoping + payment_date ordering.
CREATE INDEX IF NOT EXISTS idx_payments_company_payment_date
  ON public.payments (company_id, payment_date DESC);

-- Weekly invoices: company scoping + newest-first listing.
CREATE INDEX IF NOT EXISTS idx_weekly_invoices_company_created_at
  ON public.weekly_invoices (company_id, created_at DESC);

-- Vendor receipts: company scoping + newest-first listing.
CREATE INDEX IF NOT EXISTS idx_vendor_receipts_company_created_at
  ON public.vendor_receipts (company_id, created_at DESC);

-- Units dropdowns (products form, weekly invoice form).
CREATE INDEX IF NOT EXISTS idx_units_company_id
  ON public.units (company_id);