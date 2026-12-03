import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';
import { useCustomers } from './useCustomers';
import { startOfMonth, endOfMonth, subMonths, format } from 'date-fns';

export function useReportsData() {
  const { company } = useAuth();
  const now = new Date();
  const thisMonthStart = startOfMonth(now);
  const thisMonthEnd = endOfMonth(now);
  const lastMonthStart = startOfMonth(subMonths(now, 1));
  const lastMonthEnd = endOfMonth(subMonths(now, 1));

  // Outstanding balances must come from the canonical party-balance formula
  // (opening + invoices − payments + adjustments). The stored
  // customers.balance column is legacy and never maintained, so reading it
  // always reported ₹0 outstanding. useCustomers already computes the same
  // balances shown on the customer list, and shares the query cache.
  const { customers, isLoading: customersLoading } = useCustomers();

  const { data: stats, isLoading: salesLoading } = useQuery({
    queryKey: ['reports-stats', company?.id],
    queryFn: async () => {
      if (!company?.id) return null;

      // Fetch the three sales/purchase windows in parallel
      const [thisMonthRes, lastMonthRes, purchasesRes] = await Promise.all([
        supabase
          .from('invoices')
          .select('total')
          .eq('company_id', company.id)
          .gte('date', format(thisMonthStart, 'yyyy-MM-dd'))
          .lte('date', format(thisMonthEnd, 'yyyy-MM-dd')),
        supabase
          .from('invoices')
          .select('total')
          .eq('company_id', company.id)
          .gte('date', format(lastMonthStart, 'yyyy-MM-dd'))
          .lte('date', format(lastMonthEnd, 'yyyy-MM-dd')),
        supabase
          .from('purchases')
          .select('total')
          .eq('company_id', company.id)
          .gte('date', format(thisMonthStart, 'yyyy-MM-dd'))
          .lte('date', format(thisMonthEnd, 'yyyy-MM-dd')),
      ]);

      const thisMonthSales = thisMonthRes.data?.reduce((sum, inv) => sum + (inv.total || 0), 0) || 0;
      const lastMonthSales = lastMonthRes.data?.reduce((sum, inv) => sum + (inv.total || 0), 0) || 0;
      const thisMonthPurchaseTotal = purchasesRes.data?.reduce((sum, p) => sum + (p.total || 0), 0) || 0;

      const grossProfit = thisMonthSales - thisMonthPurchaseTotal;
      const profitMargin = thisMonthSales > 0 ? (grossProfit / thisMonthSales) * 100 : 0;
      const salesGrowth = lastMonthSales > 0 ? ((thisMonthSales - lastMonthSales) / lastMonthSales) * 100 : 0;

      return {
        thisMonthSales,
        lastMonthSales,
        thisMonthPurchases: thisMonthPurchaseTotal,
        grossProfit,
        profitMargin,
        salesGrowth,
      };
    },
    enabled: !!company?.id,
  });

  // Receivables from the canonical per-customer balances
  const totalOutstanding = customers.reduce(
    (sum, c) => sum + (Number(c.balance) > 0 ? Number(c.balance) : 0),
    0
  );
  const outstandingCustomers = customers.filter(c => Number(c.balance) > 0).length;

  return {
    stats: stats
      ? { ...stats, totalOutstanding, outstandingCustomers }
      : null,
    isLoading: salesLoading || customersLoading,
  };
}