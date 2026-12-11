import { COMPANY_ROLES, type CompanyRole } from '@/lib/constants';
import { isValidUrl } from '@/lib/url';

/**
 * A supplier, buyer or developer added by hand on a product page. Like
 * every entry found by ingest or research, it needs evidence: the URL of a
 * page showing the company's role for the product.
 */
export type ManualCompany = { name: string; role: CompanyRole; detail: string | null; evidenceUrl: string };

export function parseManualCompany(body: unknown): { value: ManualCompany } | { error: string } {
  const { name, role, detail, evidenceUrl } = (body ?? {}) as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim()) return { error: 'name must be a non-empty string' };
  if (!COMPANY_ROLES.includes(role as CompanyRole)) {
    return { error: `role must be one of: ${COMPANY_ROLES.join(', ')}` };
  }
  if (detail !== undefined && detail !== null && typeof detail !== 'string') {
    return { error: 'detail must be a string or null' };
  }
  if (typeof evidenceUrl !== 'string' || !isValidUrl(evidenceUrl.trim())) {
    return { error: 'A URL (http or https) showing the company’s role is required' };
  }
  return {
    value: {
      name: name.trim(),
      role: role as CompanyRole,
      detail: typeof detail === 'string' && detail.trim() ? detail.trim() : null,
      evidenceUrl: evidenceUrl.trim(),
    },
  };
}
