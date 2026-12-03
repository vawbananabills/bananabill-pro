import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { useAuth } from './useAuth';
import { toast } from 'sonner';
import { sumPaymentCredits } from '@/utils/customerBalance';

/**
 * True when PostgREST could not find the RPC at all (migration not applied
 * yet). In that case callers fall back to the step-by-step flow.
 */
function isMissingRpcError(error: unknown): boolean {
  const err = error as { code?: string; message?: string } | null;
  const code = String(err?.code ?? '');
  const message = String(err?.message ?? '');
  return (
    code === 'PGRST202' ||
    /could not find the function/i.test(message) ||
    /schema cache/i.test(message)
  );
}

export interface InvoiceItem {
  id?: string;
  invoice_id?: string;
  vendor_id: string | null;
  product_id: string | null;
  quantity: number;
  gross_weight: number;
  box_weight: number;
  benches_weight: number;
  net_weight: number;
  rate: number;
  total: number;
}

export interface LooseInvoiceItem {
  id?: string;
  invoice_id?: string;
  vendor_id: string | null;
  loose_product_id: string | null;
  product_name: string;
  net_weight: number;
  weight_unit: 'kg' | 'g';
  rate: number;
  total: number;
}

export interface Invoice {
  id: string;
  company_id: string;
  invoice_number: string;
  customer_id: string | null;
  date: string;
  subtotal: number;
  discount: number;
  other_charges: number;
  total: number;
  received_amount: number;
  payment_type: string;
  status: string;
  notes: string | null;
  created_at: string;
  customers?: { name: string } | null;
}

export interface InvoiceWithItems extends Invoice {
  invoice_items: InvoiceItem[];
  loose_invoice_items: LooseInvoiceItem[];
}

export function useInvoices() {
  const { company, user, refreshProfile } = useAuth();
  const queryClient = useQueryClient();

  const { data: invoices = [], isLoading, isError: listError, refetch: refetchList } = useQuery({
    queryKey: ['invoices', company?.id],
    queryFn: async () => {
      if (!company?.id) return [];
      const { data, error } = await supabase
        .from('invoices')
        .select('*, customers(name)')
        .eq('company_id', company.id)
        .order('created_at', { ascending: false });
      
      if (error) throw error;
      return data as Invoice[];
    },
    enabled: !!company?.id,
  });

  const getNextInvoiceNumber = async () => {
    if (!company) return 'INV-001';
    
    const prefix = company.invoice_prefix || 'INV-';
    const nextNum = company.next_invoice_number || 1;
    return `${prefix}${String(nextNum).padStart(3, '0')}`;
  };

  const createInvoice = useMutation({
    mutationFn: async ({ 
      invoice, 
      items,
      looseItems = []
    }: { 
      invoice: Omit<Invoice, 'id' | 'company_id' | 'created_at' | 'customers'>; 
      items: InvoiceItem[];
      looseItems?: LooseInvoiceItem[];
    }) => {
      if (!company?.id || !user?.id) throw new Error('Not authenticated');

      // Preferred path: single atomic Postgres RPC (invoice + items + loose
      // items + payment + counter in one transaction). Falls back to the
      // step-by-step flow with rollback when the migration is not applied.
      const { data: rpcData, error: rpcError } = await supabase.rpc(
        'create_invoice_with_items',
        {
          p_invoice: { ...invoice, company_id: company.id, created_by: user.id },
          p_items: items as unknown as Json[],
          p_loose_items: looseItems as unknown as Json[],
        }
      );

      if (!rpcError) return rpcData;
      if (!isMissingRpcError(rpcError)) throw rpcError;

      // ---- Fallback (legacy multi-call flow, now with rollback) ----
      let createdInvoiceId: string | null = null;

      try {
        // Create invoice
        const { data: invoiceData, error: invoiceError } = await supabase
          .from('invoices')
          .insert({
            ...invoice,
            company_id: company.id,
            created_by: user.id,
          })
          .select()
          .single();

        if (invoiceError) throw invoiceError;
        createdInvoiceId = invoiceData.id;

        // Create invoice items
        if (items.length > 0) {
          const itemsWithInvoiceId = items.map(item => ({
            invoice_id: invoiceData.id,
            vendor_id: item.vendor_id,
            product_id: item.product_id,
            quantity: item.quantity,
            gross_weight: item.gross_weight,
            box_weight: item.box_weight,
            benches_weight: item.benches_weight,
            net_weight: item.net_weight,
            rate: item.rate,
            total: item.total,
          }));

          const { error: itemsError } = await supabase
            .from('invoice_items')
            .insert(itemsWithInvoiceId);

          if (itemsError) throw itemsError;
        }

        // Create loose invoice items
        if (looseItems.length > 0) {
          const looseItemsWithInvoiceId = looseItems.map(item => ({
            invoice_id: invoiceData.id,
            vendor_id: item.vendor_id,
            loose_product_id: item.loose_product_id,
            product_name: item.product_name,
            net_weight: item.net_weight,
            weight_unit: item.weight_unit,
            rate: item.rate,
            total: item.total,
          }));

          const { error: looseItemsError } = await supabase
            .from('loose_invoice_items')
            .insert(looseItemsWithInvoiceId);

          if (looseItemsError) throw looseItemsError;
        }

        // Create payment record if received_amount > 0
        if (invoice.received_amount && invoice.received_amount > 0) {
          const { error: paymentError } = await supabase
            .from('payments')
            .insert({
              company_id: company.id,
              invoice_id: invoiceData.id,
              customer_id: invoice.customer_id,
              amount: invoice.received_amount,
              payment_date: invoice.date,
              payment_method: invoice.payment_type === 'credit' ? 'credit' : invoice.payment_type === 'bank' ? 'bank_transfer' : 'cash',
              notes: `Payment received with invoice ${invoice.invoice_number}`,
              created_by: user.id,
            });

          if (paymentError) throw paymentError;
        }
      } catch (error) {
        // Roll back the partially-created invoice so no orphan without items
        // is left behind.
        if (createdInvoiceId) {
          await supabase.from('payments').delete().eq('invoice_id', createdInvoiceId);
          await supabase.from('loose_invoice_items').delete().eq('invoice_id', createdInvoiceId);
          await supabase.from('invoices').delete().eq('id', createdInvoiceId);
        }
        throw error;
      }

      // Update next invoice number (non-critical; invoice is already saved)
      const { error: counterError } = await supabase
        .from('companies')
        .update({ next_invoice_number: (company.next_invoice_number || 1) + 1 })
        .eq('id', company.id);

      if (counterError) {
        console.warn('Failed to advance invoice counter:', counterError.message);
      }

      return { id: createdInvoiceId };
    },
    onSuccess: async () => {
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['payments'] });
      // Refresh the company row so next_invoice_number in context matches the
      // server (the counter advanced when the invoice was created). Without
      // this, a second invoice in the same session would reuse the number.
      await refreshProfile();
      toast.success('Invoice created successfully');
    },
    onError: (error) => {
      // Unique-violation: the number we sent was already taken (stale
      // counter or concurrent create). Reload the company so the form gets a
      // fresh number, and let the user save again.
      if ((error as { code?: string })?.code === '23505') {
        refreshProfile();
        toast.error('That invoice number was already used — a fresh number has been loaded, please save again');
        return;
      }
      toast.error('Failed to create invoice: ' + error.message);
    },
  });

  const updateInvoiceStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { data, error } = await supabase
        .from('invoices')
        .update({ status })
        .eq('id', id)
        .select()
        .single();
      
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      toast.success('Invoice status updated');
    },
    onError: (error) => {
      toast.error('Failed to update invoice: ' + error.message);
    },
  });

  const deleteInvoice = useMutation({
    mutationFn: async (id: string) => {
      // Delete payments linked to this invoice first. The FK is ON DELETE SET
      // NULL, so otherwise the payments would survive as orphans and keep
      // reducing the customer's balance after the invoice is gone.
      const { error: paymentsError } = await supabase
        .from('payments')
        .delete()
        .eq('invoice_id', id);

      if (paymentsError) throw paymentsError;

      // Delete loose invoice items (no FK cascade on this table)
      const { error: looseError } = await supabase
        .from('loose_invoice_items')
        .delete()
        .eq('invoice_id', id);

      if (looseError) throw looseError;

      // invoice_items cascade-delete with the invoice
      const { error } = await supabase
        .from('invoices')
        .delete()
        .eq('id', id);
      
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      toast.success('Invoice deleted successfully');
    },
    onError: (error) => {
      toast.error('Failed to delete invoice: ' + error.message);
    },
  });

  const updateInvoice = useMutation({
    mutationFn: async ({ 
      id,
      invoice, 
      items,
      looseItems = []
    }: { 
      id: string;
      invoice: Omit<Invoice, 'id' | 'company_id' | 'created_at' | 'customers'>; 
      items: InvoiceItem[];
      looseItems?: LooseInvoiceItem[];
    }) => {
      if (!company?.id || !user?.id) throw new Error('Not authenticated');

      // Preferred path: single atomic Postgres RPC (header + item replace +
      // payment sync in one transaction). Previously the items were deleted
      // before being re-inserted, so any failure in between left an invoice
      // with no items at all.
      const { data: rpcData, error: rpcError } = await supabase.rpc(
        'update_invoice_with_items',
        {
          p_invoice_id: id,
          p_invoice: invoice,
          p_items: items as unknown as Json[],
          p_loose_items: looseItems as unknown as Json[],
        }
      );

      if (!rpcError) return rpcData;
      if (!isMissingRpcError(rpcError)) throw rpcError;

      // ---- Fallback (legacy multi-call flow, reordered to be safe) ----
      const newReceivedAmount = Number(invoice.received_amount) || 0;

      // 1. Update invoice header
      const { data: invoiceData, error: invoiceError } = await supabase
        .from('invoices')
        .update({
          invoice_number: invoice.invoice_number,
          customer_id: invoice.customer_id,
          date: invoice.date,
          subtotal: invoice.subtotal,
          discount: invoice.discount,
          other_charges: invoice.other_charges,
          total: invoice.total,
          received_amount: newReceivedAmount,
          payment_type: invoice.payment_type,
          status: invoice.status,
          notes: invoice.notes,
        })
        .eq('id', id)
        .select()
        .single();

      if (invoiceError) throw invoiceError;

      // 2. Remember the old item ids FIRST, then insert the new items, and
      //    only delete the old ones after the inserts succeeded. A failure
      //    midway can no longer leave the invoice empty.
      const { data: oldItems } = await supabase
        .from('invoice_items')
        .select('id')
        .eq('invoice_id', id);

      const { data: oldLooseItems } = await supabase
        .from('loose_invoice_items')
        .select('id')
        .eq('invoice_id', id);

      if (items.length > 0) {
        const itemsWithInvoiceId = items.map(item => ({
          invoice_id: id,
          vendor_id: item.vendor_id,
          product_id: item.product_id,
          quantity: item.quantity,
          gross_weight: item.gross_weight,
          box_weight: item.box_weight,
          benches_weight: item.benches_weight,
          net_weight: item.net_weight,
          rate: item.rate,
          total: item.total,
        }));

        const { error: itemsError } = await supabase
          .from('invoice_items')
          .insert(itemsWithInvoiceId);

        if (itemsError) throw itemsError;
      }

      if (looseItems.length > 0) {
        const looseItemsWithInvoiceId = looseItems.map(item => ({
          invoice_id: id,
          vendor_id: item.vendor_id,
          loose_product_id: item.loose_product_id,
          product_name: item.product_name,
          net_weight: item.net_weight,
          weight_unit: item.weight_unit,
          rate: item.rate,
          total: item.total,
        }));

        const { error: looseItemsError } = await supabase
          .from('loose_invoice_items')
          .insert(looseItemsWithInvoiceId);

        if (looseItemsError) throw looseItemsError;
      }

      const oldItemIds = (oldItems || []).map((row) => row.id);
      const oldLooseItemIds = (oldLooseItems || []).map((row) => row.id);

      if (oldItemIds.length > 0) {
        const { error: deleteError } = await supabase
          .from('invoice_items')
          .delete()
          .in('id', oldItemIds);
        if (deleteError) throw deleteError;
      }

      if (oldLooseItemIds.length > 0) {
        const { error: deleteLooseError } = await supabase
          .from('loose_invoice_items')
          .delete()
          .in('id', oldLooseItemIds);
        if (deleteLooseError) throw deleteLooseError;
      }

      // 3. Sync the auto-created payment so the sum of ALL payments linked to
      //    this invoice equals the received amount. Manual payments are left
      //    untouched; the auto payment absorbs the difference.
      const { data: allPayments } = await supabase
        .from('payments')
        .select('id, amount, discount, notes')
        .eq('invoice_id', id);

      const paymentRows = allPayments || [];
      const autoPayment = paymentRows.find(p => (p.notes || '').startsWith('Payment received'));
      const otherSum = sumPaymentCredits(
        paymentRows.filter(p => !autoPayment || p.id !== autoPayment.id)
      );
      const autoAmount = newReceivedAmount - otherSum;

      const paymentMethod = invoice.payment_type === 'credit' ? 'credit' : invoice.payment_type === 'bank' ? 'bank_transfer' : 'cash';

      if (autoPayment) {
        if (autoAmount > 0) {
          const { error: updatePaymentError } = await supabase
            .from('payments')
            .update({
              amount: autoAmount,
              payment_date: invoice.date,
              payment_method: paymentMethod,
            })
            .eq('id', autoPayment.id);
          if (updatePaymentError) throw updatePaymentError;
        } else {
          const { error: deletePaymentError } = await supabase
            .from('payments')
            .delete()
            .eq('id', autoPayment.id);
          if (deletePaymentError) throw deletePaymentError;
        }
      } else if (autoAmount > 0) {
        const { error: insertPaymentError } = await supabase
          .from('payments')
          .insert({
            company_id: company.id,
            invoice_id: id,
            customer_id: invoice.customer_id,
            amount: autoAmount,
            payment_date: invoice.date,
            payment_method: paymentMethod,
            notes: `Payment received for invoice ${invoice.invoice_number}`,
            created_by: user.id,
          });
        if (insertPaymentError) throw insertPaymentError;
      }

      return invoiceData;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['invoice-details'] });
      queryClient.invalidateQueries({ queryKey: ['payments'] });
      toast.success('Invoice updated successfully');
    },
    onError: (error) => {
      if ((error as { code?: string })?.code === '23505') {
        toast.error('Another invoice already uses that number — pick a different invoice number');
        return;
      }
      toast.error('Failed to update invoice: ' + error.message);
    },
  });

  const getInvoiceWithItems = async (invoiceId: string): Promise<InvoiceWithItems | null> => {
    const { data: invoice, error: invoiceError } = await supabase
      .from('invoices')
      .select('*, customers(name)')
      .eq('id', invoiceId)
      .single();

    if (invoiceError) return null;

    const { data: items, error: itemsError } = await supabase
      .from('invoice_items')
      .select('*')
      .eq('invoice_id', invoiceId);

    if (itemsError) return null;

    const { data: looseItems, error: looseItemsError } = await supabase
      .from('loose_invoice_items')
      .select('*')
      .eq('invoice_id', invoiceId);

    if (looseItemsError) return null;

    return {
      ...invoice,
      invoice_items: items as InvoiceItem[],
      loose_invoice_items: (looseItems || []) as LooseInvoiceItem[],
    };
  };

  return {
    invoices,
    isLoading,
    listError,
    refetchList,
    getNextInvoiceNumber,
    createInvoice,
    updateInvoiceStatus,
    deleteInvoice,
    updateInvoice,
    getInvoiceWithItems,
  };
}
