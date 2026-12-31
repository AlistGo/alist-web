/**
 * The page to show after a successful refresh. When the page is gone, for
 * example after deleting all its files, this is the last page that is left.
 */
export const pageAfterRefresh = (
  page: number,
  count: number,
  total: number,
  perPage: number,
) => {
  if (count > 0) return page
  return Math.min(page, Math.max(1, Math.ceil(total / perPage)))
}
