import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

interface Profile {
  id: string;
  user_id: string;
  company_id: string | null;
  name: string;
  email: string;
}

interface Company {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  gst_number: string | null;
  invoice_prefix: string;
  next_invoice_number: number;
  bank_details: string | null;
  footer_notes: string | null;
  logo_url: string | null;
  upi_id: string | null;
  show_logo_on_invoice: boolean | null;
  date_format: string | null;
  enable_vendor_r?: boolean | null;
  invoice_print_size?: string | null;
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  company: Company | null;
  loading: boolean;
  /** True while the user arrived via a password-recovery link. */
  isRecoveryMode: boolean;
  signUp: (email: string, password: string, name: string, companyName: string) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  /** Set a new password (used by the recovery flow). */
  updatePassword: (newPassword: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);
  const [isRecoveryMode, setIsRecoveryMode] = useState(false);

  const fetchProfile = async (userId: string) => {
    const { data: existingProfile } = await supabase
      .from('profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    let profileData = existingProfile;

    // Self-heal: a previous signup may have created the auth user but failed
    // before the setup RPC finished (network blip, etc.). The name/company
    // are kept in user_metadata, so complete the setup here on next login
    // instead of leaving a half-created account stuck forever.
    if (!profileData) {
      const { data: { user } } = await supabase.auth.getUser();
      const meta = user?.user_metadata as { name?: string; company_name?: string } | undefined;
      if (user && meta?.name && meta?.company_name) {
        const { error: repairError } = await supabase.rpc('handle_new_user_signup', {
          p_user_id: user.id,
          p_name: meta.name,
          p_email: user.email || '',
          p_company_name: meta.company_name,
        });
        if (!repairError) {
          const { data: repaired } = await supabase
            .from('profiles')
            .select('*')
            .eq('user_id', userId)
            .maybeSingle();
          profileData = repaired;
        }
      }
    }

    if (profileData) {
      setProfile(profileData);
      
      if (profileData.company_id) {
        const { data: companyData } = await supabase
          .from('companies')
          .select('*')
          .eq('id', profileData.company_id)
          .maybeSingle();
        
        if (companyData) {
          setCompany(companyData);
        }
      }
    }
  };

  const refreshProfile = async () => {
    if (user) {
      await fetchProfile(user.id);
    }
  };

  useEffect(() => {
    // Set up auth state listener
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        setSession(session);
        setUser(session?.user ?? null);

        if (event === 'PASSWORD_RECOVERY') {
          setIsRecoveryMode(true);
        }

        if (session?.user) {
          // Defer profile fetch to avoid deadlock
          setTimeout(() => {
            fetchProfile(session.user.id);
          }, 0);
        } else {
          setProfile(null);
          setCompany(null);
        }
        setLoading(false);
      }
    );

    // A password-recovery link leaves `type=recovery` in the URL hash;
    // supabase-js exchanges the token but does not always emit the
    // PASSWORD_RECOVERY event on initial load, so check the hash too.
    if (window.location.hash.includes('type=recovery')) {
      setIsRecoveryMode(true);
    }

    // Check existing session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        fetchProfile(session.user.id);
      }
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const signUp = async (email: string, password: string, name: string, companyName: string) => {
    try {
      // 1. Create user. Name/company go into user_metadata so the account can
      //    self-heal (fetchProfile completes the setup) if step 2 fails.
      const { data: authData, error: authError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/dashboard`,
          data: { name, company_name: companyName },
        },
      });

      if (authError) throw authError;
      if (!authData.user) throw new Error('User creation failed');

      // 2. Use secure function to create company, profile, role, and units atomically
      const setupArgs = {
        p_user_id: authData.user.id,
        p_name: name,
        p_email: email,
        p_company_name: companyName,
      };
      let { error: setupError } = await supabase.rpc('handle_new_user_signup', setupArgs);

      // Retry once — a transient network failure shouldn't strand the account
      if (setupError) {
        await new Promise(resolve => setTimeout(resolve, 800));
        ({ error: setupError } = await supabase.rpc('handle_new_user_signup', setupArgs));
      }

      if (setupError) {
        // The auth user exists but has no company/profile. Sign the session
        // out so no half-created account is used; signing in again triggers
        // the self-heal in fetchProfile (user_metadata has everything needed).
        await supabase.auth.signOut();
        throw new Error(
          'Account created, but company setup failed. Please sign in again — setup will complete automatically.'
        );
      }

      // Refresh profile data
      await fetchProfile(authData.user.id);

      return { error: null };
    } catch (error) {
      return { error: error as Error };
    }
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    return { error };
  };

  const updatePassword = async (newPassword: string) => {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (!error) {
      // Password changed via the recovery link — leave recovery mode so the
      // app can continue into the dashboard with the existing session.
      setIsRecoveryMode(false);
    }
    return { error };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setSession(null);
    setProfile(null);
    setCompany(null);
    setIsRecoveryMode(false);
  };

  return (
    <AuthContext.Provider value={{
      user,
      session,
      profile,
      company,
      loading,
      isRecoveryMode,
      signUp,
      signIn,
      updatePassword,
      signOut,
      refreshProfile,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
