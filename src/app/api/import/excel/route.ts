import { NextRequest } from 'next/server';
import { bad, ok, secured, type Ctx } from '@/lib/api';
import { EDIT_ROLES } from '@/lib/auth';
import { importWorkbookBuffer } from '@/lib/excel-import';
import { isValidSite } from '@/lib/site-settings';
import { siteScope } from '@/lib/scope';

const MAX_BYTES = 15 * 1024 * 1024;

/**
 * POST /api/import/excel — multipart { file, site }
 * Uploads a LEONI "green chemical data collection" workbook and upserts its
 * chemicals into the given site (site-scoped upsert, never deletes).
 */
export const POST = secured(EDIT_ROLES, async (req: NextRequest, { user }: Ctx) => {
  const form = await req.formData().catch(() => null);
  if (!form) return bad('Expected multipart form data');

  const file = form.get('file');
  const site = String(form.get('site') ?? '').trim();
  if (!(file instanceof File)) return bad('Missing "file" field');
  if (!isValidSite(site)) return bad('Missing or unknown "site" field');
  // a plant-bound account may only import into its own plant
  if (siteScope(user) && site !== siteScope(user)) return bad(`Out of scope: this account only covers ${siteScope(user)}`, 403);
  if (file.size > MAX_BYTES) return bad('File too large (max 15 MB)');

  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.length < 4) return bad('Empty file');
  const head = bytes.subarray(0, 8);
  const isZip = head[0] === 0x50 && head[1] === 0x4b; // .xlsx
  const isOle = head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0; // legacy .xls
  if (!isZip && !isOle) return bad('Not an Excel file (.xlsx / .xls)');

  try {
    const summary = importWorkbookBuffer(bytes, site, user.name);
    return ok(summary);
  } catch (e) {
    return bad(e instanceof Error ? e.message : 'Workbook parsing failed', 400);
  }
});
