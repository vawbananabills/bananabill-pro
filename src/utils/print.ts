/**
 * Shared helpers for the print dialogs (invoice, weekly invoice, vendor
 * receipt, vendor statement).
 */

/**
 * Escape a value for safe interpolation into print HTML templates.
 * All dynamic (database / user-entered) data going into a print template
 * must pass through this so a stray `<` or `"` in a name or note cannot
 * break the printed document.
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Open a print window, write the given HTML document, and print it once the
 * document (including images such as QR codes and logos) has finished
 * loading — instead of guessing with a fixed timeout.
 *
 * Returns false when the popup was blocked, so callers can surface a toast.
 */
export function printHtmlDocument(html: string): boolean {
  const printWindow = window.open('', '_blank', 'width=900,height=700');
  if (!printWindow) return false;

  printWindow.document.write(html);
  printWindow.document.close();

  let printed = false;
  const print = () => {
    if (printed) return;
    printed = true;
    try {
      printWindow.focus();
      printWindow.print();
    } catch {
      // The user may have closed the window before printing; nothing to do.
    }
  };

  if (printWindow.document.readyState === 'complete') {
    // Everything inline (data-URL images, styles) is ready; a short delay
    // lets the layout settle before the print dialog opens.
    window.setTimeout(print, 100);
  } else {
    // Wait for external resources (fonts, images) before printing.
    printWindow.addEventListener('load', () => window.setTimeout(print, 100), {
      once: true,
    });
    // Safety net: never leave the user with a blank window if `load` never
    // fires (e.g. a font CDN that hangs).
    window.setTimeout(print, 3000);
  }

  return true;
}