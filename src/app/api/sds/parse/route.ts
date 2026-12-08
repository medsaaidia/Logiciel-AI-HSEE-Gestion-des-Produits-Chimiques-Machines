import { NextRequest } from 'next/server';
import { bad, ok, secured } from '@/lib/api';
import { EDIT_ROLES } from '@/lib/auth';
import { parseSdsPdf, parseSdsText } from '@/lib/sds-parse';

/**
 * POST multipart { file } or { text } — read a safety data sheet and return a
 * pre-filled draft for review.
 *
 * Accepted: any PDF (any producer language, 16-section REACH/CLP, the older
 * 91/155/EEC or ANSI wording, table-heavy layouts), or plain text — `.txt`,
 * `.md`, `.csv` or a `text` field, which is the workflow for a *scanned* sheet:
 * run it through any OCR (or copy from the viewer) and paste the text.
 */
export const POST = secured(EDIT_ROLES, async (req: NextRequest) => {
  const form = await req.formData().catch(() => null);
  if (!form) return bad('Expected multipart form data');

  const file = form.get('file');
  const pasted = typeof form.get('text') === 'string' ? String(form.get('text')) : '';

  if (file instanceof File && file.size > 0) {
    if (file.size > 25 * 1024 * 1024) return bad('File too large (max 25 MB)');
    const lower = file.name.toLowerCase();
    const isPdf = lower.endsWith('.pdf') || file.type === 'application/pdf';
    const buf = Buffer.from(await file.arrayBuffer());

    if (isPdf) {
      if (!buf.subarray(0, 5).toString('latin1').startsWith('%PDF-')) return bad('This file is not a valid PDF');
      let parsed;
      try {
        parsed = await parseSdsPdf(buf);
      } catch (e: any) {
        // the layout-aware reader is best-effort: fall back to the plain extractor
        const { extractPdfText } = await import('@/lib/sds-parse');
        try {
          parsed = parseSdsText(await extractPdfText(buf));
        } catch (e2: any) {
          return bad(`Could not read the PDF: ${e?.message ?? e2?.message ?? 'unknown error'}`);
        }
      }
      return ok({ ...parsed, meta: { ...parsed.meta, fileName: file.name, size: file.size } });
    }

    if (/\.(txt|md|csv|text)$/.test(lower) || file.type.startsWith('text/')) {
      const parsed = parseSdsText(buf.toString('utf8'));
      return ok({ ...parsed, meta: { ...parsed.meta, fileName: file.name, size: file.size } });
    }
    return bad('Fichier non pris en charge : PDF, TXT ou texte collé.');
  }

  if (pasted.trim().length) {
    const parsed = parseSdsText(pasted);
    return ok({ ...parsed, meta: { ...parsed.meta, fileName: 'texte collé', size: pasted.length } });
  }

  return bad('Ajoutez un fichier PDF/TXT ou collez le texte de la FDS.');
});
