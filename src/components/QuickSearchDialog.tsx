import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import {
  BarChart3,
  BookOpen,
  ClipboardList,
  FileText,
  LayoutDashboard,
  Package,
  Scale,
  Search,
  Settings,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { useCustomers } from '@/hooks/useCustomers';
import { useInvoices } from '@/hooks/useInvoices';

/** Dispatch this event (e.g. from the header search trigger) to open quick search. */
export const OPEN_SEARCH_EVENT = 'open-quick-search';

interface QuickSearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const NAV_ITEMS = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { label: 'New Invoice', href: '/invoice/new', icon: FileText },
  { label: 'Invoices', href: '/invoices', icon: BookOpen },
  { label: 'Payments', href: '/payments', icon: Wallet },
  { label: 'Cash Daybook', href: '/cash-daybook', icon: ClipboardList },
  { label: 'Customers', href: '/customers', icon: Users },
  { label: 'Vendors', href: '/vendors', icon: Truck },
  { label: 'Products', href: '/products', icon: Package },
  { label: 'Units', href: '/units', icon: Scale },
  { label: 'Reports', href: '/reports', icon: BarChart3 },
  { label: 'Settings', href: '/settings', icon: Settings },
];

function QuickSearchInner({ open, onOpenChange }: QuickSearchDialogProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const { customers = [] } = useCustomers();
  const { invoices = [] } = useInvoices();

  const q = query.trim().toLowerCase();

  const matchedNav = NAV_ITEMS.filter((item) =>
    !q ? true : item.label.toLowerCase().includes(q),
  );
  const matchedCustomers = q
    ? customers.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 6)
    : [];
  const matchedInvoices = q
    ? invoices
        .filter(
          (inv) =>
            inv.invoice_number.toLowerCase().includes(q) ||
            (inv.customers?.name || '').toLowerCase().includes(q),
        )
        .slice(0, 6)
    : [];

  const go = (href: string) => {
    onOpenChange(false);
    setQuery('');
    navigate(href);
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Search invoices, customers, pages..." />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>

        {matchedNav.length > 0 && (
          <CommandGroup heading="Pages">
            {matchedNav.map((item) => (
              <CommandItem key={item.href} value={`page-${item.label}`} onSelect={() => go(item.href)}>
                <item.icon className="mr-2 h-4 w-4" />
                <span>{item.label}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {matchedCustomers.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Customers">
              {matchedCustomers.map((customer) => (
                <CommandItem
                  key={customer.id}
                  value={`customer-${customer.id}`}
                  onSelect={() => go(`/customers?q=${encodeURIComponent(customer.name)}`)}
                >
                  <Users className="mr-2 h-4 w-4" />
                  <span>{customer.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}

        {matchedInvoices.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Invoices">
              {matchedInvoices.map((invoice) => (
                <CommandItem
                  key={invoice.id}
                  value={`invoice-${invoice.id}`}
                  onSelect={() => go(`/invoices?q=${encodeURIComponent(invoice.invoice_number)}`)}
                >
                  <FileText className="mr-2 h-4 w-4" />
                  <span className="font-mono text-xs">{invoice.invoice_number}</span>
                  <span className="text-muted-foreground">
                    {invoice.customers?.name ? `— ${invoice.customers.name}` : ''}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
    </CommandDialog>
  );
}

/**
 * Global quick search (Ctrl/Cmd+K or the header search trigger).
 *
 * The data-backed part only mounts after the first open, so the customers /
 * invoices queries never fire on app load for users who don't search.
 */
export function QuickSearchDialog() {
  const [open, setOpen] = useState(false);
  const [activated, setActivated] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setActivated(true);
        setOpen(true);
      }
    };
    const handleOpen = () => {
      setActivated(true);
      setOpen(true);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener(OPEN_SEARCH_EVENT, handleOpen);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener(OPEN_SEARCH_EVENT, handleOpen);
    };
  }, []);

  if (!activated) return null;

  return <QuickSearchInner open={open} onOpenChange={setOpen} />;
}