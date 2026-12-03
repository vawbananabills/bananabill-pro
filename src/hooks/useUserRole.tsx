import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';

export interface UserRoleInfo {
  /** Primary role name, e.g. 'super_admin' or 'user'. */
  userRole: string;
  isSuperAdmin: boolean;
  isLoading: boolean;
}

/**
 * Single source of truth for the signed-in user's role.
 *
 * Previously the desktop sidebar, mobile sidebar and super-admin hook each
 * ran their own `user_roles` query with different cache keys, so the role
 * was fetched several times per session. They now share this hook (and its
 * query key), so the role is fetched once and reused everywhere.
 */
export function useUserRole(): UserRoleInfo {
  const { user } = useAuth();

  const { data, isLoading } = useQuery({
    queryKey: ['user-role', user?.id],
    queryFn: async () => {
      if (!user?.id) return { role: 'user', roles: [] as string[] };

      const { data: rows } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', user.id);

      const roles = (rows || []).map((r) => r.role as string);
      const role = roles.includes('super_admin')
        ? 'super_admin'
        : roles[0] || 'user';

      return { role, roles };
    },
    enabled: !!user?.id,
  });

  return {
    userRole: data?.role ?? 'user',
    isSuperAdmin: data?.roles.includes('super_admin') ?? false,
    isLoading: !!user?.id && isLoading,
  };
}