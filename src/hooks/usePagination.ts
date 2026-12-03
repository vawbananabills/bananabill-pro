import { useEffect, useState } from 'react';

/**
 * Client-side pagination for already-loaded lists (invoices, customers,
 * payments). Keeps rendering cost bounded when a company has thousands of
 * rows, and clamps the page when filters shrink the list.
 */
export function usePagination<T>(items: T[], pageSize = 25) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const currentPage = Math.min(page, totalPages);

  // If the underlying list shrinks (filter change, delete), fall back to the
  // last valid page instead of showing an empty one.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const start = (currentPage - 1) * pageSize;
  const pageItems = items.slice(start, start + pageSize);

  return {
    page: currentPage,
    pageSize,
    totalPages,
    totalItems: items.length,
    start,
    pageItems,
    nextPage: () => setPage((p) => Math.min(p + 1, totalPages)),
    prevPage: () => setPage((p) => Math.max(p - 1, 1)),
    goToPage: (p: number) => setPage(Math.min(Math.max(1, p), totalPages)),
  };
}