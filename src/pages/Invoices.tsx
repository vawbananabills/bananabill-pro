import { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Search, Filter, Download, Eye, Printer, Plus, Loader2, Edit, Trash } from 'lucide-react';
import { toast } from 'sonner';
import { Pagination, PaginationContent, PaginationItem, PaginationNext, PaginationPrevious } from '@/components/ui/pagination';
import { usePagination } from '@/hooks/usePagination';
import { useDateFormat } from '@/hooks/useDateFormat';
import { exportToCsv } from '@/utils/exportToCsv';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useInvoices } from '@/hooks/useInvoices';
import { useInvoiceDetails } from '@/hooks/useInvoiceDetails';
import { InvoiceViewDialog } from '@/components/invoice/InvoiceViewDialog';

export default function Invoices() {
  const navigate = useNavigate();
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [viewDialogOpen, setViewDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [invoiceToDelete, setInvoiceToDelete] = useState<string | null>(null);
  const { data: invoiceDetails, isLoading: isLoadingDetails } = useInvoiceDetails(selectedInvoiceId);
  const { invoices, isLoading, listError, refetchList, deleteInvoice } = useInvoices();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchParams] = useSearchParams();
  const { formatDate } = useDateFormat();

  // Support deep links like /invoices?q=INV-0001 (used by quick search).
  useEffect(() => {
    const q = searchParams.get('q');
    if (q) setSearch(q);
  }, [searchParams]);

  const filteredInvoices = invoices.filter(inv => {
    const customerName = inv.customers?.name || '';
    const matchesSearch = customerName.toLowerCase().includes(search.toLowerCase()) || 
                          inv.invoice_number.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'all' || inv.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const pagination = usePagination(filteredInvoices, 25);

  const handleExport = () => {
    if (filteredInvoices.length === 0) {
      toast.error('Nothing to export');
      return;
    }
    exportToCsv(
      `invoices-${new Date().toISOString().slice(0, 10)}`,
      filteredInvoices,
      [
        { header: 'Invoice #', value: (inv) => inv.invoice_number },
        { header: 'Date', value: (inv) => inv.date },
        { header: 'Customer', value: (inv) => inv.customers?.name || '' },
        { header: 'Total', value: (inv) => Number(inv.total) },
        { header: 'Status', value: (inv) => inv.status },
      ],
    );
    toast.success(`Exported ${filteredInvoices.length} invoice${filteredInvoices.length === 1 ? '' : 's'}`);
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 0,
    }).format(value);
  };

  const handleDeleteClick = (invoiceId: string) => {
    setInvoiceToDelete(invoiceId);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (invoiceToDelete) {
      await deleteInvoice.mutateAsync(invoiceToDelete);
      setDeleteDialogOpen(false);
      setInvoiceToDelete(null);
    }
  };

  if (listError) {
    return (
      <DashboardLayout title="Invoices" subtitle="Manage all your sales invoices">
        <Card className="shadow-card">
          <CardContent className="py-12 text-center space-y-3">
            <p className="text-muted-foreground">Failed to load invoices. Please check your connection.</p>
            <Button variant="outline" onClick={() => refetchList()}>Retry</Button>
          </CardContent>
        </Card>
      </DashboardLayout>
    );
  }

  if (isLoading) {
    return (
      <DashboardLayout title="Invoices" subtitle="Loading...">
        <div className="flex items-center justify-center h-64">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout title="Invoices" subtitle="Manage all your sales invoices">
      <div className="space-y-6 animate-fade-in">
        {/* Filters */}
        <Card className="shadow-card">
          <CardContent className="pt-6">
            <div className="flex flex-col md:flex-row gap-4">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  placeholder="Search by invoice number or customer..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9"
                />
              </div>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full md:w-40">
                  <Filter className="w-4 h-4 mr-2" />
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="partial">Partial</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="outline" className="gap-2" onClick={handleExport}>
                <Download className="w-4 h-4" />
                Export
              </Button>
              <Link to="/invoice/new">
                <Button className="gap-2 w-full md:w-auto">
                  <Plus className="w-4 h-4" />
                  New Invoice
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>

        {/* Invoice List */}
        <Card className="shadow-card overflow-hidden">
          {filteredInvoices.length === 0 ? (
            <CardContent className="py-12 text-center text-muted-foreground">
              {invoices.length === 0 ? (
                <>
                  <p className="mb-2">No invoices yet</p>
                  <Link to="/invoice/new">
                    <Button variant="outline">Create Your First Invoice</Button>
                  </Link>
                </>
              ) : (
                <p>No invoices found matching your criteria.</p>
              )}
            </CardContent>
          ) : (
            <>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="bg-muted/50 border-b border-border">
                    <th className="invoice-cell text-left font-semibold text-muted-foreground">Invoice #</th>
                    <th className="invoice-cell text-left font-semibold text-muted-foreground">Customer</th>
                    <th className="invoice-cell text-left font-semibold text-muted-foreground">Date</th>
                    <th className="invoice-cell text-right font-semibold text-muted-foreground">Amount</th>
                    <th className="invoice-cell text-center font-semibold text-muted-foreground">Status</th>
                    <th className="invoice-cell text-right font-semibold text-muted-foreground">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pagination.pageItems.map((invoice) => (
                    <tr key={invoice.id} className="data-table-row">
                      <td className="invoice-cell font-mono font-medium text-primary">
                        {invoice.invoice_number}
                      </td>
                      <td className="invoice-cell font-medium">
                        {invoice.customers?.name || 'Unknown'}
                      </td>
                      <td className="invoice-cell text-muted-foreground">{formatDate(invoice.date)}</td>
                      <td className="invoice-cell text-right font-mono font-semibold">
                        {formatCurrency(Number(invoice.total))}
                      </td>
                      <td className="invoice-cell text-center">
                        <Badge 
                          variant="secondary" 
                          className={
                            invoice.status === 'paid' ? 'badge-paid' : 
                            invoice.status === 'pending' ? 'badge-pending' : 
                            invoice.status === 'partial' ? 'badge-partial' :
                            'badge-credit'
                          }
                        >
                          {invoice.status.charAt(0).toUpperCase() + invoice.status.slice(1)}
                        </Badge>
                      </td>
                        <td className="invoice-cell">
                          <div className="flex items-center justify-end gap-1">
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-8 w-8"
                              title="View"
                              onClick={() => {
                                setSelectedInvoiceId(invoice.id);
                                setViewDialogOpen(true);
                              }}
                            >
                              <Eye className="w-4 h-4" />
                            </Button>
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-8 w-8"
                              title="Edit"
                              onClick={() => navigate(`/invoice/edit/${invoice.id}`)}
                            >
                              <Edit className="w-4 h-4" />
                            </Button>
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-8 w-8"
                              title="Print"
                              onClick={() => {
                                setSelectedInvoiceId(invoice.id);
                                setViewDialogOpen(true);
                              }}
                            >
                              <Printer className="w-4 h-4" />
                            </Button>
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-8 w-8"
                              title="Download"
                              onClick={() => {
                                setSelectedInvoiceId(invoice.id);
                                setViewDialogOpen(true);
                              }}
                            >
                              <Download className="w-4 h-4" />
                            </Button>
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-8 w-8 text-destructive hover:text-destructive"
                              title="Delete"
                              onClick={() => handleDeleteClick(invoice.id)}
                            >
                              <Trash className="w-4 h-4" />
                            </Button>
                          </div>
                        </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
              {pagination.totalPages > 1 && (
                <div className="border-t border-border px-3 py-2">
                  <Pagination>
                    <PaginationContent>
                      <PaginationItem>
                        <PaginationPrevious
                          href="#"
                          onClick={(e) => { e.preventDefault(); pagination.prevPage(); }}
                          className={pagination.page <= 1 ? 'pointer-events-none opacity-50' : ''}
                        >
                          Previous
                        </PaginationPrevious>
                      </PaginationItem>
                      <PaginationItem>
                        <span className="px-3 py-1 text-sm text-muted-foreground tabular-nums">
                          Page {pagination.page} of {pagination.totalPages} · {pagination.totalItems} invoices
                        </span>
                      </PaginationItem>
                      <PaginationItem>
                        <PaginationNext
                          href="#"
                          onClick={(e) => { e.preventDefault(); pagination.nextPage(); }}
                          className={pagination.page >= pagination.totalPages ? 'pointer-events-none opacity-50' : ''}
                        >
                          Next
                        </PaginationNext>
                      </PaginationItem>
                    </PaginationContent>
                  </Pagination>
                </div>
              )}
            </>
          )}
        </Card>

        {/* Invoice View Dialog */}
        <InvoiceViewDialog
          invoice={invoiceDetails || null}
          open={viewDialogOpen}
          onOpenChange={setViewDialogOpen}
        />

        {/* Delete Confirmation Dialog */}
        <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Invoice</AlertDialogTitle>
              <AlertDialogDescription>
                Are you sure you want to delete this invoice? This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction 
                onClick={handleConfirmDelete}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {deleteInvoice.isPending ? 'Deleting...' : 'Delete'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </DashboardLayout>
  );
}