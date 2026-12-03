import { Search, Plus, RefreshCw, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Link } from 'react-router-dom';
import { MobileSidebar } from './MobileSidebar';
import { NotificationDropdown } from '@/components/notifications/NotificationDropdown';
import { SendNotificationDialog } from '@/components/notifications/SendNotificationDialog';
import { OPEN_SEARCH_EVENT } from '@/components/QuickSearchDialog';
import { useUserRole } from '@/hooks/useUserRole';
import { KeyboardShortcutsHelp } from '@/components/KeyboardShortcutsHelp';
import { useAppUpdate } from '@/hooks/useAppUpdate';

interface HeaderProps {
  title: string;
  subtitle?: string;
}

export function Header({ title, subtitle }: HeaderProps) {
  const { isSuperAdmin } = useUserRole();
  const { updateAvailable, applyUpdate } = useAppUpdate();

  return (
    <header className="h-14 md:h-16 bg-card border-b border-border flex items-center justify-between px-3 md:px-6">
      <div className="flex items-center gap-3">
        <MobileSidebar />
        <div>
          <h1 className="text-lg md:text-xl font-semibold text-foreground">{title}</h1>
          {subtitle && (
            <p className="text-xs md:text-sm text-muted-foreground hidden sm:block">{subtitle}</p>
          )}
        </div>
      </div>
      
      <div className="flex items-center gap-2 md:gap-3">
        {updateAvailable ? (
          <Button
            size="sm"
            onClick={applyUpdate}
            className="gap-2 h-9 bg-emerald-600 hover:bg-emerald-700 text-white animate-pulse"
          >
            <RefreshCw className="w-4 h-4" />
            <span className="hidden sm:inline">Update Available</span>
            <span className="sm:hidden">Update</span>
          </Button>
        ) : (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground px-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            <span className="hidden sm:inline">Up to date</span>
          </div>
        )}

        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent(OPEN_SEARCH_EVENT))}
          className="hidden lg:flex items-center gap-2 w-64 h-9 rounded-md border border-input bg-background px-3 text-sm text-muted-foreground shadow-sm transition-colors hover:bg-muted/50"
          aria-label="Search invoices, customers (Ctrl+K)"
        >
          <Search className="w-4 h-4 shrink-0" />
          <span className="flex-1 text-left">Search invoices, customers...</span>
          <kbd className="pointer-events-none select-none rounded border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            Ctrl K
          </kbd>
        </button>

        <KeyboardShortcutsHelp />

        {isSuperAdmin && <SendNotificationDialog />}
        
        <NotificationDropdown />
        
        <Link to="/invoice/new">
          <Button size="sm" className="gap-2 h-9">
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">New Invoice</span>
          </Button>
        </Link>
      </div>
    </header>
  );
}
