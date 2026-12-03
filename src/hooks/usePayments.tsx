import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { computeInvoiceStatus, sumPaymentCredits } from '@/utils/customerBalance';

export interface Payment {
  id: string;
  company_id: string;
  invoice_id: string | null;
  customer_id: string | null;
  amount: number;
  discount: number;
  payment_date: string;
  payment_method: string | null;
  notes: string | null;
  created_at: string | null;
  created_by: string | null;
}

export interface PaymentWithDetails extends Payment {
  customer_name?: string;
  invoice_number?: string;
}

/**
 * Re-derive an invoice's received_amount + status from the payments table.
 *
 * This replaces the old incremental arithmetic (received += amount + discount
 * on create, received -= amount on delete) which drifted whenever a payment
 * with a discount ("less amount") was edited or deleted: deleting such a
 * payment used to leave the invoice's received_amount inflated, so the
 * customer balance and the invoice outstanding no longer matched.
 *
 * (A database trigger does the same thing server-side once the
 * 20261203000000_invoice_atomicity_payment_sync migration is applied; this
 * client-side recalculation keeps things correct before/without it and is
 * idempotent.)
 */
async function recalcInvoiceReceivedAmount(invoiceId: string | null | undefined) {
  if (!invoiceId) return;

  const { data: invoice } = await supabase
    .from('invoices')
    .select('total')
    .eq('id', invoiceId)
    .maybeSingle() as any;

  if (!invoice) return;

  const { data: invoicePayments } = await supabase
    .from('payments' as any)
    .select('amount, discount')
    .eq('invoice_id', invoiceId) as any;

  const received = sumPaymentCredits(invoicePayments || []);
  const status = computeInvoiceStatus(received, Number(invoice.total) || 0);

  await supabase
    .from('invoices')
    .update({ received_amount: received, status } as any)
    .eq('id', invoiceId);
}

export function usePayments() {
  const { company, user } = useAuth();
  const queryClient = useQueryClient();

  const { data: payments = [], isLoading, isError: listError, refetch: refetchList } = useQuery({
    queryKey: ['payments', company?.id],
    queryFn: async () => {
      if (!company?.id) return [];

      const { data, error } = await supabase
        .from('payments' as any)
        .select(`
          *,
          customers (name),
          invoices (invoice_number)
        `)
        .eq('company_id', company.id)
        .order('payment_date', { ascending: false });

      if (error) throw error;

      return (data || []).map((payment: any) => ({
        ...payment,
        customer_name: payment.customers?.name,
        invoice_number: payment.invoices?.invoice_number,
      })) as PaymentWithDetails[];
    },
    enabled: !!company?.id,
  });

  const invalidateBalanceViews = () => {
    queryClient.invalidateQueries({ queryKey: ['payments'] });
    queryClient.invalidateQueries({ queryKey: ['invoices'] });
    queryClient.invalidateQueries({ queryKey: ['invoice-details'] });
    queryClient.invalidateQueries({ queryKey: ['party-statement'] });
    queryClient.invalidateQueries({ queryKey: ['party-adjustments'] });
    queryClient.invalidateQueries({ queryKey: ['cash-ledger'] });
    queryClient.invalidateQueries({ queryKey: ['day-book'] });
    queryClient.invalidateQueries({ queryKey: ['balance-sheet'] });
    queryClient.invalidateQueries({ queryKey: ['weekly-invoices'] });
    queryClient.invalidateQueries({ queryKey: ['customers'] });
    queryClient.invalidateQueries({ queryKey: ['vendor-statement'] });
  };

  const createPayment = useMutation({
    mutationFn: async (payment: Omit<Payment, 'id' | 'company_id' | 'created_at' | 'created_by'>) => {
      if (!company?.id) throw new Error('No company found');

      const { data, error } = await supabase
        .from('payments' as any)
        .insert({
          ...payment,
          amount: Number(payment.amount) || 0,
          discount: Number(payment.discount) || 0,
          company_id: company.id,
          created_by: user?.id,
        } as any)
        .select()
        .single();

      if (error) throw error;

      // Keep the linked invoice's received_amount/status in sync with the
      // payments table (derived, never incremental).
      if (payment.invoice_id) {
        await recalcInvoiceReceivedAmount(payment.invoice_id);
      }

      return data;
    },
    onSuccess: () => {
      invalidateBalanceViews();
      toast.success('Payment recorded successfully');
    },
    onError: (error) => {
      toast.error('Failed to record payment: ' + error.message);
    },
  });

  const createMultiplePayments = useMutation({
    mutationFn: async (payments: Omit<Payment, 'id' | 'company_id' | 'created_at' | 'created_by'>[]) => {
      if (!company?.id) throw new Error('No company found');

      const results = [];
      const touchedInvoiceIds = new Set<string>();

      for (const payment of payments) {
        const { data, error } = await supabase
          .from('payments' as any)
          .insert({
            ...payment,
            amount: Number(payment.amount) || 0,
            discount: Number(payment.discount) || 0,
            company_id: company.id,
            created_by: user?.id,
          } as any)
          .select()
          .single();

        if (error) throw error;
        results.push(data);

        if (payment.invoice_id) {
          touchedInvoiceIds.add(payment.invoice_id);
        }
      }

      for (const invoiceId of touchedInvoiceIds) {
        await recalcInvoiceReceivedAmount(invoiceId);
      }

      return results;
    },
    onSuccess: () => {
      invalidateBalanceViews();
      toast.success('Payments recorded successfully');
    },
    onError: (error) => {
      toast.error('Failed to record payments: ' + error.message);
    },
  });

  const updatePayment = useMutation({
    mutationFn: async ({ id, ...payment }: Partial<Payment> & { id: string }) => {
      // Capture the old linkage so the previously-targeted invoice can be
      // recalculated too (the invoice link or amount may have changed).
      const { data: oldPayment } = await supabase
        .from('payments' as any)
        .select('invoice_id')
        .eq('id', id)
        .maybeSingle() as any;

      const { data, error } = await supabase
        .from('payments' as any)
        .update({
          ...payment,
          ...(payment.amount !== undefined ? { amount: Number(payment.amount) || 0 } : {}),
          ...(payment.discount !== undefined ? { discount: Number(payment.discount) || 0 } : {}),
        } as any)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      // Previously editing a payment never touched the invoice's
      // received_amount, so the invoice and the customer balance drifted
      // apart. Recalculate both sides now.
      const invoiceIds = new Set<string>();
      if (oldPayment?.invoice_id) invoiceIds.add(oldPayment.invoice_id);
      if (payment.invoice_id) invoiceIds.add(payment.invoice_id);
      for (const invoiceId of invoiceIds) {
        await recalcInvoiceReceivedAmount(invoiceId);
      }

      return data;
    },
    onSuccess: () => {
      invalidateBalanceViews();
      toast.success('Payment updated successfully');
    },
    onError: (error) => {
      toast.error('Failed to update payment: ' + error.message);
    },
  });

  const deletePayment = useMutation({
    mutationFn: async (id: string) => {
      // Get the payment's invoice link so the invoice can be recalculated
      // after deletion.
      const { data: payment } = await supabase
        .from('payments' as any)
        .select('invoice_id')
        .eq('id', id)
        .maybeSingle() as any;

      const { error } = await supabase
        .from('payments' as any)
        .delete()
        .eq('id', id);

      if (error) throw error;

      // Restore the invoice from the REMAINING payments (never by
      // subtracting the deleted amount — that left discount/"less amount"
      // residue behind and inflated the customer balance).
      if (payment?.invoice_id) {
        await recalcInvoiceReceivedAmount(payment.invoice_id);
      }
    },
    onSuccess: () => {
      invalidateBalanceViews();
      toast.success('Payment deleted successfully');
    },
    onError: (error) => {
      toast.error('Failed to delete payment: ' + error.message);
    },
  });

  return {
    payments,
    isLoading,
    listError,
    refetchList,
    createPayment,
    createMultiplePayments,
    updatePayment,
    deletePayment,
  };
}