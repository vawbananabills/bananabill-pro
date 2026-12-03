import { useState, useEffect } from 'react';
import { VendorReceiptDialog } from './VendorReceiptDialog';
import { OPEN_VENDOR_RECEIPT_DIALOG_EVENT } from '@/components/GlobalKeyboardShortcuts';

export function GlobalVendorReceiptDialog() {
    const [open, setOpen] = useState(false);
    // The dialog pulls in vendors/products/receipts queries. Mount it (and
    // therefore those queries) only the first time it is actually opened,
    // instead of on every app load.
    const [activated, setActivated] = useState(false);

    useEffect(() => {
        const handleOpen = () => {
            setActivated(true);
            setOpen(true);
        };
        window.addEventListener(OPEN_VENDOR_RECEIPT_DIALOG_EVENT, handleOpen);
        return () => window.removeEventListener(OPEN_VENDOR_RECEIPT_DIALOG_EVENT, handleOpen);
    }, []);

    if (!activated) return null;

    return <VendorReceiptDialog open={open} onOpenChange={setOpen} />;
}