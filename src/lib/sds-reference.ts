/** Metadata attached to the synthetic PDFs produced by the original workbook seed.
 * These are not supplier-issued safety data sheets, whatever their status/date. */
export function isWorkbookReference(doc: {title?: unknown; issuer?: unknown} | null | undefined): boolean {
 const label=`${doc?.title ?? ''} ${doc?.issuer ?? ''}`;
 return /safety data sheet\s*\(workbook reference\)|reference copy generated from the (?:wtnsb )?workbook|copie de r[ée]f[ée]rence g[ée]n[ée]r[ée]e (?:à partir|du classeur)/i.test(label);
}
/** Exact notices carried inside the old generated PDF; not a generic keyword
 * such as "example" that could incorrectly reject a real supplier document. */
export function isGeneratedReferenceText(text:string):boolean {
 return /this simplified document is generated for demonstration purposes inside the leoni hsee platform/i.test(text.replace(/\s+/g,' ')) || /reference copy generated from the wtnsb workbook\s*\(upload the official supplier sds to replace\)/i.test(text.replace(/\s+/g,' '));
}
