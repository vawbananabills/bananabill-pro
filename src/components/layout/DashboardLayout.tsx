import React, { ReactNode, useState } from 'react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { QuickSearchDialog } from '@/components/QuickSearchDialog';
import { GlobalKeyboardShortcuts } from '@/components/GlobalKeyboardShortcuts';
import { OfflineBanner } from '@/components/sync/SyncStatusIndicator';
import { SubscriptionExpiredDialog } from '@/components/subscription/SubscriptionExpiredDialog';
import { cn } from '@/lib/utils';


interface DashboardLayoutProps {
  children: ReactNode;
  title: string;
  subtitle?: string;
}

export function DashboardLayout({ children, title, subtitle }: DashboardLayoutProps) {
  // Sidebar collapse state lives here (not inside the Sidebar) so the main
  // content area can shrink/grow with it instead of leaving a dead gap.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <GlobalKeyboardShortcuts />
      <QuickSearchDialog />
      <SubscriptionExpiredDialog />
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
      />
      <div
        className={cn(
          "transition-all duration-300 flex-1 flex flex-col",
          sidebarCollapsed ? "md:pl-[72px]" : "md:pl-[260px]"
        )}
      >
        <OfflineBanner />
        <Header title={title} subtitle={subtitle} />
        <main className="p-4 md:p-6 flex-1">
          {children}
        </main>
        <footer className="border-t border-border py-4 px-6">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <span className="text-base" aria-hidden>🍌</span>
              <p>© {new Date().getFullYear()} BananaBills. All rights reserved.</p>
            </div>
            <p>
              Designed & Developed by <a href="https://vawtech.in/" target="_blank" rel="noopener noreferrer" className="font-semibold text-primary hover:underline">VAW TECHNOLOGIES</a>
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}