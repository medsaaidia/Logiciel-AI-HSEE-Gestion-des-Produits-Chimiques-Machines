/* Supplier excerpts are selected, not invented. Every summary is explicitly incomplete;
 * when a subsection is not reliably recognised it remains blank for human review. */
import { extractSdsLayout } from './sds-layout';
import { alignSections } from './sds-headings';
import { isGeneratedReferenceText } from './sds-reference';

function cleaned(body: string, name: string) {
  const lines = body.split('\n').map(x => x.trim()).filter(x => {
    if (!x || /^\d+\s*\/\s*\d+$/.test(x) || /^(?:LEONI|Page|HSEE Department\s*[—-])/i.test(x)) return false;
    if (/^fiche de donn[ée]es de s[ée]curit[ée]|^safety data sheet|^conform[ée]ment au r[èe]glement/i.test(x)) return false;
    if (/^version\s+date de r[ée]vision/i.test(x) || /^\d+(?:\.\d+)?\s+\d{2}\.\d{2}\.\d{4}\s+date/i.test(x) || /^\d{2}\.\d{2}\.\d{4}$/.test(x)) return false;
    if (name && x.toLowerCase() === name.toLowerCase()) return false;
    return true;
  });
  return lines.join(' ').replace(/\s+/g,' ').replace(/\b(8)\s+\.2\b/g,'$1.2').trim();
}
function between(text: string, start: RegExp, end: RegExp): string {
  const m = start.exec(text); if (!m) return '';
  const tail = text.slice(m.index + m[0].length); const e = end.exec(tail);
  return (e ? tail.slice(0,e.index) : tail).replace(/^\s*:\s*/, '').trim();
}
function sentences(raw: string, count = 2, max = 260): string {
  let t = raw.replace(/^\s*[:\-–]\s*/, '').replace(/\s+/g,' ').trim();
  // split only at sentence punctuation, never inside decimal values
  const parts = t.match(/[^.!?]+(?:[.!?](?=\s|$)|$)/g) || [t];
  t = parts.slice(0,count).join(' ').trim();
  if (t.length > max) { const cut=t.slice(0,max); t=cut.slice(0,cut.lastIndexOf(' ') || max)+'…'; }
  else if (parts.length>count) t += ' …';
  return t;
}
function subsections(text: string, marker: RegExp, next: RegExp, max=280): string { return sentences(between(text, marker, next),2,max); }
const nextPpe = /Protection (?:des yeux|des mains|de la peau|respiratoire)|Mesures de protection|8\.3|9\.1/i;
export interface SdsSourceExtract {
  language: string; name: string; state: string; colour: string; odor: string;
  handling: string; storage: string; eyes: string; hands: string; body: string; respiratory: string;
  fire: string; spill: string; firstAid: string[]; euh208: string; sourceNote: string;
  hazards?: string[]; pictograms?: string[]; ppe?: string[]; referenceOnly?: boolean;
}
export async function extractSupplierSummary(buf: Buffer, name=''): Promise<SdsSourceExtract> {
  const layout = await extractSdsLayout(buf); const a = alignSections(layout);
  const c = (n:number) => cleaned(a.bodies[n] || '', name);
  const b2=c(2), b4=c(4), b5=c(5), b6=c(6), b7=c(7), b8=c(8), b9=c(9);
  // Untranslated content is not presented as a French instruction.
  const fr = a.lang === 'fr';
  const en = a.lang === 'en';
  // Extract only clearly labelled English subsections, preserving the original
  // words and conditions. Untranslated English is marked in the printed sheet.
  const readEn=(body:string,start:RegExp,end:RegExp,max=240)=>sentences(between(body,start,end),3,max);
  const endPpeEn=/\b(?:respiratory(?: protection)?|hand protection|skin protection|eye(?: and face)? protection|face protection|body protection|body)\s*:/i;
  const eyeEn=readEn(b8,/\beye(?: and face)? protection\s*:/i,endPpeEn,190);
  const handEn=readEn(b8,/\bhand protection\s*:/i,endPpeEn,210);
  const bodyEn=readEn(b8,/\b(?:body|body protection|skin protection)\s*:/i,endPpeEn,190);
  const respEn=readEn(b8,/\brespiratory(?: protection)?\s*:/i,endPpeEn,210);
  const endFirst=/\b(?:inhalation|skin contact|eye contact|ingestion|most important symptoms|note to (?:physician|doctor))\s*:/i;
  const firstAidEn:string[]=[];
  for(const [label,re] of [['Inhalation',/\binhalation\s*:/i],['Peau',/\bskin contact\s*:/i],['Yeux',/\beye contact\s*:/i],['Ingestion',/\bingestion\s*:/i]] as const){
    const text=readEn(b4,re,endFirst,190);if(text)firstAidEn.push(`${label} [EN] : ${text}`);
  }
  const handlingEn=readEn(b7,/\b(?:safe handling|precautions for safe handling|handling advice)\s*:/i,/\b(?:storage conditions|conditions for safe storage|incompatible materials)\s*:/i,220);
  const storageEn=readEn(b7,/\b(?:storage conditions|conditions for safe storage)\s*:/i,/\b(?:incompatible materials|specific end use)\s*:/i,210);
  const fireEn=readEn(b5,/\b(?:extinguishing media|suitable extinguishing media)\s*:/i,/\b(?:unsuitable extinguishing media|hazards from|special protective|advice for firefighters)\s*:/i,210);
  const fireBad=readEn(b5,/\bunsuitable extinguishing media\s*:/i,/\b(?:hazards from|special protective|advice for firefighters)\s*:/i,150);
  const spillEn=readEn(b6,/\b(?:cleanup|clean-up|methods for containment and cleaning up)\s*:/i,/\b(?:reference to other sections|6\.4)\b/i,210);
  const envEn=readEn(b6,/\benvironmental precautions\s*:/i,/\b(?:cleanup|clean-up|methods for containment and cleaning up)\s*:/i,140);
  const sourceValue=(v:string)=>/^(?:see|refer|not (?:available|determined)|no data|n\/?a|unknown)/i.test(v)?'':v;

  const value = (txt:string, re:RegExp) => (txt.match(re)?.[1] ?? '').trim().replace(/\s+/g,' ').slice(0,70);
  const eye = between(b8,/Protection des yeux\s*:?/i,nextPpe);
  const hands=between(b8,/Protection des mains\s*:?/i,nextPpe);
  const body=between(b8,/Protection de la peau et du\s*:?/i,nextPpe).replace(/\bcorps\s+(?=concentration)/i,'').replace(/^corps\s*/i,'');
  const resp=between(b8,/Protection respiratoire\s*:?/i,nextPpe);
  const firstAid: string[]=[];
  const end4=/En cas (?:d['’]inhalation|de contact avec|d['’]ingestion)|4\.2/i;
  const add=(label:string, start:RegExp, extra?: (x:string)=>string)=>{
    const raw=between(b4,start,end4); const txt=extra?extra(raw):sentences(raw,2,190); if(txt) firstAid.push(`${label} : ${txt}`);
  };
  add('Inhalation',/En cas d['’]inhalation\s*:?/i);
  add('Peau',/En cas de contact avec la\s*:?/i,x=>sentences(x.replace(/\bpeau\s+(?=Faire)/i,''),2,190));
  add('Yeux',/En cas de contact avec les\s*:?/i,x=>sentences(x.replace(/^\s*yeux\s*/i,'').replace(/\byeux\s+(?=les paupières)/i,''),2,190));
  add('Ingestion',/En cas d['’]ingestion\s*:?/i,x=>{ const m=x.match(/Ne pas faire vomir[^.]*\.[\s\S]{0,100}?Appeler un m[ée]decin\./i); return m?m[0]:sentences(x,2,180); });
  let euh=''; const em=b2.match(/EUH208\s+([\s\S]*?Peut produire une r[ée]action allergique\.)/i); if(em) euh='EUH208 - '+em[1].trim();
  const rawFire=between(b5,/5\.1\s+Moyens d['’]extinction/i,/5\.2/i);
  const badAfter=rawFire.match(/Moyens d['’]extinction\s*:\s*([^:]{2,120}?)\s+inappropri[ée]s/i)?.[1];
  const badBefore=rawFire.match(/Moyens d['’]extinction\s+inappropri[ée]s\s*:\s*([^.;]{2,100})/i)?.[1];
  const inappropriate=(badAfter || badBefore || '').trim();
  const first=between(rawFire,/Moyens d['’]extinction\s*:?/i,/Moyens d['’]extinction/i).replace(/\bappropri[ée]s\b/gi,'').trim();
  const fire = first ? `${sentences(first,2,220)}${inappropriate ? ` Moyens inappropriés : ${inappropriate}.` : ''}` : sentences(rawFire,2,220);
  const spillClean=between(b6,/M[ée]thodes de nettoyage\s*:?/i,/6\.4|R[ée]f[ée]rence à d['’]autres/i);
  const storageRaw=between(b7,/7\.2\s+Conditions/i,/7\.3/i);
  const storage = storageRaw.slice(Math.max(0,storageRaw.search(/Conserver dans (?:le|un) conteneur/i))).replace(/\baires de stockage et les\s*/i,'');
  return {
    language:a.lang,name,
    state:sourceValue(value(b9,fr?/Etat physique\s*:\s*([^\n:]{1,30}?)(?=\s+Couleur\s*:)/i:/\b(?:physical state|physical form)\s*:\s*(.*?)(?=\s+(?:colou?r|odou?r)\s*:|$)/i)),
    colour:sourceValue(value(b9,fr?/Couleur\s*:\s*(.*?)(?=\s+Odeur\s*:)/i:/\bcolou?r\s*:\s*(.*?)(?=\s+(?:odou?r|physical state|flash point)\s*:|$)/i)),
    odor:sourceValue(value(b9,fr?/Odeur\s*:\s*(.*?)(?=\s+Seuil olfactif\s*:)/i:/\bodou?r\s*:\s*(.*?)(?=\s+(?:odou?r threshold|physical state|flash point)\s*:|$)/i)),
    handling:fr ? subsections(b7,/Conseils pour une\s*:?/i,/Mesures d['’]hygi[èe]ne|7\.2/i,220).replace(/\bmanipulation sans danger\s*/i,'') : en ? handlingEn : '',
    storage:fr ? sentences(storage,2,210) : en ? storageEn : '',
    eyes:fr ? sentences(eye,2,150) : en ? eyeEn : '', hands:fr ? sentences(hands,3,200) : en ? handEn : '',
    body:fr ? sentences(body,2,180) : en ? bodyEn : '', respiratory:fr ? sentences(resp,2,200) : en ? respEn : '',
    fire:fr ? fire.trim() : en ? [fireEn,fireBad && `Unsuitable: ${fireBad}`].filter(Boolean).join(' ') : '', spill:fr ? sentences(spillClean,2,210) : en ? [envEn,spillEn].filter(Boolean).join(' ') : '',
    firstAid:fr ? firstAid : en ? firstAidEn : [], euh208:fr ? euh : '',
    sourceNote: `Extraits de la FDS fournisseur, rubriques 2, 4 à 9 : vérifier le document complet.`,
    referenceOnly: isGeneratedReferenceText(layout.text),
  };
}
