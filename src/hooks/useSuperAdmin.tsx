import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useUserRole } from './useUserRole';
import { toast } from 'sonner';

export interface CompanyWithStats {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  is_active: boolean | null;
  created_at: string | null;
  userCount?: number;
  invoiceCount?: number;
}

export function useSuperAdmin() {
  const queryClient = useQueryClient();

  // Shared role query (same cache key as the sidebars / header), so the
  // super-admin flag is fetched once per session, not once per component.
  const { isSuperAdmin, isLoading: checkingRole } = useUserRole();

  // Get all companies with per-company user/invoice counts.
  const { data: companies = [], isLoading: loadingCompanies } = useQuery({
    queryKey: ['admin-companies'],
    queryFn: async () => {
      const { data: companiesData, error } = await supabase
        .from('companies')
        .select('*')
        .order('created_at', { ascending: false });
      
      if (error) throw error;

      // Prefer the grouped `admin_company_stats()` RPC (a single round trip
      // instead of 2N+1 count queries). If the migration providing it has
      // not been applied yet, fall back to counting per company.
      const stats = new Map<string, { userCount: number; invoiceCount: number }>();
      // The RPC is created by migration 20261203160000_admin_company_stats.sql,
      // which post-dates the generated database types.
      // @ts-expect-error rpc name not present in generated Supabase types yet
      const { data: rpcRows, error: rpcError } = await supabase.rpc('admin_company_stats');

      if (!rpcError && Array.isArray(rpcRows)) {
        for (const row of rpcRows as {
          company_id: string;
          user_count: number;
          invoice_count: number;
        }[]) {
          stats.set(row.company_id, {
            userCount: Number(row.user_count || 0),
            invoiceCount: Number(row.invoice_count || 0),
          });
        }
      } else {
        const fallbackCounts = await Promise.all(
          (companiesData || []).map(async (company) => {
            const { count: userCount } = await supabase
              .from('profiles')
              .select('*', { count: 'exact', head: true })
              .eq('company_id', company.id);

            const { count: invoiceCount } = await supabase
              .from('invoices')
              .select('*', { count: 'exact', head: true })
              .eq('company_id', company.id);

            return {
              id: company.id as string,
              userCount: userCount || 0,
              invoiceCount: invoiceCount || 0,
            };
          })
        );
        for (const c of fallbackCounts) {
          stats.set(c.id, { userCount: c.userCount, invoiceCount: c.invoiceCount });
        }
      }

      const companiesWithStats: CompanyWithStats[] = (companiesData || []).map((company) => ({
        ...company,
        userCount: stats.get(company.id)?.userCount ?? 0,
        invoiceCount: stats.get(company.id)?.invoiceCount ?? 0,
      }));

      return companiesWithStats;
    },
    enabled: isSuperAdmin,
  });

  // Get all users with their companies
  const { data: allUsers = [], isLoading: loadingUsers } = useQuery({
    queryKey: ['admin-users'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select(`
          *,
          companies:company_id (name),
          user_roles!inner (role)
        `)
        .order('created_at', { ascending: false });
      
      if (error) throw error;
      return data;
    },
    enabled: isSuperAdmin,
  });

  // Toggle company active status
  const toggleCompanyStatus = useMutation({
    mutationFn: async ({ companyId, isActive }: { companyId: string; isActive: boolean }) => {
      const { error } = await supabase
        .from('companies')
        .update({ is_active: isActive })
        .eq('id', companyId);
      
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-companies'] });
      toast.success('Company status updated');
    },
    onError: (error) => {
      toast.error('Failed to update company: ' + error.message);
    },
  });

  // Get platform stats (all counts fetched in parallel)
  const { data: platformStats } = useQuery({
    queryKey: ['admin-platform-stats'],
    queryFn: async () => {
      const [
        { count: totalCompanies },
        { count: totalUsers },
        { count: totalInvoices },
        { data: revenueData },
      ] = await Promise.all([
        supabase.from('companies').select('*', { count: 'exact', head: true }),
        supabase.from('profiles').select('*', { count: 'exact', head: true }),
        supabase.from('invoices').select('*', { count: 'exact', head: true }),
        supabase.from('invoices').select('total'),
      ]);

      const totalRevenue = revenueData?.reduce((sum, inv) => sum + (inv.total || 0), 0) || 0;

      return {
        totalCompanies: totalCompanies || 0,
        totalUsers: totalUsers || 0,
        totalInvoices: totalInvoices || 0,
        totalRevenue,
      };
    },
    enabled: isSuperAdmin,
  });

  return {
    isSuperAdmin,
    checkingRole,
    companies,
    loadingCompanies,
    allUsers,
    loadingUsers,
    toggleCompanyStatus,
    platformStats,
  };
}