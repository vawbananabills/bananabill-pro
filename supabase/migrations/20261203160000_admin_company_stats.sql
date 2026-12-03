-- C3: One grouped stats query for the super-admin console.
--
-- Previously the super-admin companies list ran 2N+1 queries (one
-- companies fetch plus a user-count and an invoice-count per company).
-- This function returns all per-company counts in a single round trip.
--
-- Security: the function is SECURITY DEFINER (so it can count across
-- companies) but returns zero rows unless the caller is a super_admin,
-- so it cannot be used to leak data to ordinary tenants.

CREATE OR REPLACE FUNCTION public.admin_company_stats()
RETURNS TABLE (company_id uuid, user_count bigint, invoice_count bigint)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT
    c.id,
    (SELECT count(*) FROM public.profiles p WHERE p.company_id = c.id)::bigint,
    (SELECT count(*) FROM public.invoices i WHERE i.company_id = c.id)::bigint
  FROM public.companies c
  WHERE EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = auth.uid()
      AND ur.role = 'super_admin'
  );
$$;

REVOKE ALL ON FUNCTION public.admin_company_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_company_stats() TO authenticated;