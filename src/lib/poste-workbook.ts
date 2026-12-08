/* Printable, selective workstation summary. The companion audit sheet is authoritative:
 * this presentation does not mutate the saved safety assessment or validate its content. */
import ExcelJS from 'exceljs';
import sharp from 'sharp';
import { GHS_ART } from './ghs-pictograms';
import { PPE_SIGNS } from './iso-7010';
import { WARN_SIGNS } from './iso-7010-warn';
import { RISK_FAMILIES } from './machines';
import { posteEmplacement } from './machine-gen';
import type { PosteExportInput } from './machine-export';

type Group = { sign: string; labels: string[] };
const norm = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const DIRECT: Record<string, {label: string; en: string; sign: string; cues: RegExp}> = {
  mechanical: {label:'Pièces mobiles / mécanique',en:'Moving parts / machinery',sign:'generic',cues:/parties mobiles|pieces en mouvement|pincement|ecrasement|moving parts|crush|pinch/},
  electrical: {label:'Électricité',en:'Electricity',sign:'voltage',cues:/electri|tension|voltage|electric/},
  stored_energy: {label:'Pression / énergie résiduelle',en:'Pressure / stored energy',sign:'generic',cues:/pression|pneumati|hydrauli|air comprime|pressure|pneumatic|hydraulic/},
  thermal: {label:'Surface chaude',en:'Hot surface',sign:'hotsurface',cues:/surface chaude|brulure|hot surface|burn/},
  noise_vibration: {label:'Bruit et vibrations',en:'Noise and vibration',sign:'generic',cues:/bruit|sonore|auditiv|vibrat|noise|hearing|\bdb\b/},
  substance: {label:'Substances / projections',en:'Substances / splashes',sign:'generic',cues:/lubrifiant|huile|solvant|produit chimique|lubricant|solvent|chemical/},
  control_system: {label:'Commande / redémarrage',en:'Controls / restart',sign:'generic',cues:/redemarr|restart|unexpected start|demarrage intempestif/},
  radiation: {label:'Rayonnement laser',en:'Laser radiation',sign:'laser',cues:/laser/},
};
/** Known catalogue labels are represented by machine-related categories only when a
 * relevant source cue exists; user-added labels are kept. Ambiguities remain for review. */
export function workstationHazardGroups(fiche: any, en = false, machine: any = fiche?.machine ?? {}): {groups: Group[]; deferred: string[]} {
  const poste = fiche?.poste ?? {};
  const hazards: {text:string; sign:string}[] = (poste.hazards ?? []).map((v: unknown,i:number)=>({text:String(v ?? '').trim(),sign:String(poste.hazard_signs?.[i] ?? '')})).filter((v: {text:string})=>v.text && v.text !== 'RAS');
  const catalogue = new Map<string,string>();
  for (const r of RISK_FAMILIES) for (const h of r.hazards ?? []) catalogue.set(norm(h),r.key);
  const selected = new Map<string,Group>();
  const deferred: string[] = [];
  const families = new Set<string>();
  for (const entry of hazards) {
    const h=entry.text;
    const key = catalogue.get(norm(h));
    if (!key) { const sign=(WARN_SIGNS as any)[entry.sign] ? entry.sign : 'generic'; const g = selected.get(sign) ?? { sign, labels:[] }; if (!g.labels.includes(h)) g.labels.push(h); selected.set(sign,g); continue; }
    const def = DIRECT[key];
    if (!def) { deferred.push(h); continue; }
    if (families.has(key)) continue;
    const risk = (fiche.risks ?? []).find((r:any) => r.key === key);
    // Older/manual fiches may have no risk metadata: keep the category rather than guessing it away.
    const evidence = (risk?.evidences ?? []).map((e:any)=>e.line).join(' ');
    const pressHandCandidate = key==='mechanical' && norm(machine.family)==='presses' && hazards.some(e=>/^(pincement|ecrasement)$/.test(norm(e.text)));
    const qualifies = !risk || def.cues.test(norm(evidence)) || pressHandCandidate;
    if (!qualifies) { deferred.push(h); continue; }
    // Radiation may be several different hazards: only the laser gets the laser icon.
    if (key === 'radiation' && norm(h) !== 'laser') { deferred.push(h); continue; }
    families.add(key);
    // A press with recorded pinch/crush hazards and evidence of moving parts warrants an
    // explicit hand-injury sign. This remains a proposal to be validated on the machine.
    const pinchStored=hazards.some(e=>norm(e.text)==='pincement');
    const crushStored=hazards.some(e=>norm(e.text)==='ecrasement');
    const isPress=norm(machine.family)==='presses';
    const handRisk=key==='mechanical' && (pinchStored || crushStored) && (isPress || /pincement|ecrasement|pinch|crush/.test(norm(evidence)));
    const sign=handRisk ? 'hand' : def.sign;
    const group = selected.get(sign) ?? {sign,labels:[]};
    const hasVibration = /vibrat/.test(norm(evidence));
    const hasNoise = /bruit|sonore|auditiv|noise|hearing|\bdb\b/.test(norm(evidence));
    const label = handRisk ? (pinchStored && crushStored ? (en ? 'Pinching / crushing of hands' : 'Pincement / écrasement des mains') : pinchStored ? (en ? 'Hand pinching' : 'Pincement des mains') : (en ? 'Hand crushing' : 'Écrasement des mains'))
      : key === 'noise_vibration' && risk && !hasVibration ? (en ? 'Noise' : 'Bruit')
      : key === 'noise_vibration' && risk && !hasNoise ? (en ? 'Vibration' : 'Vibrations') : (en ? def.en : def.label);
    group.labels.push(label);
    selected.set(sign, group);
  }
  return {groups:[...selected.values()], deferred};
}

async function signPng(kind: 'warn'|'ppe', key: string): Promise<Buffer | null> {
  const artwork: any = kind === 'warn' ? (WARN_SIGNS as any)[key] : (PPE_SIGNS as any)[key];
  if (!artwork) return null;
  const color:Record<string,string> = {frame:'#F9A800',black:'#000000',white:'#FFFFFF',blue:'#005387'};
  const paths = artwork.pieces.map((p:any)=>`<path d="${p.d}" fill="${color[p.fill] ?? '#000000'}"${p.rule ? ` fill-rule="${p.rule}"` : ''}${kind === 'warn' && p.fill === 'frame' ? ' stroke="#000000" stroke-width="10" stroke-linejoin="round"' : ''}/>`).join('');
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="265" height="265" viewBox="0 0 ${artwork.vb} ${artwork.vb}">${paths}</svg>`)).resize(160,160).png().toBuffer();
}

export async function addPosteSummary(wb: ExcelJS.Workbook, input: PosteExportInput) {
  const {fiche,meta}=input, p=fiche.poste ?? {}, m=meta.machine ?? {}, en=input.lang==='en';
  const tx=(fr:string,eng:string)=>en?eng:fr;
  const ws=wb.addWorksheet(en?'1. Station sheet':'1. Fiche au poste', {views:[{showGridLines:false}]});
  for(let i=1;i<=12;i++) ws.getColumn(i).width=8.3;
  ws.pageSetup={paperSize:9,orientation:'portrait',fitToPage:true,fitToWidth:1,fitToHeight:1,printArea:'A1:L39',margins:{left:0.22,right:0.22,top:0.25,bottom:0.25,header:0,footer:0},horizontalCentered:true};
  ws.properties.defaultRowHeight=17;
  const fill=(c:ExcelJS.Cell, color:string)=>{c.fill={type:'pattern',pattern:'solid',fgColor:{argb:color}}};
  const rect=(r1:number,c1:number,r2:number,c2:number,text:string,opt:{bg?:string;color?:string;size?:number;bold?:boolean;align?:'left'|'center';border?:boolean}={})=>{
    if(r1!==r2||c1!==c2) ws.mergeCells(r1,c1,r2,c2);
    const c=ws.getCell(r1,c1); c.value=text;
    c.font={name:'Calibri',size:opt.size ?? 9,bold:opt.bold ?? false,color:{argb:opt.color ?? 'FF1E293B'}};
    c.alignment={vertical:'middle',horizontal:opt.align ?? 'left',wrapText:true,indent:opt.align==='center'?0:1};
    if(opt.bg) fill(c,opt.bg);
    if(opt.border) c.border={top:{style:'thin',color:{argb:'FFE1E8EF'}},left:{style:'thin',color:{argb:'FFE1E8EF'}},bottom:{style:'thin',color:{argb:'FFE1E8EF'}},right:{style:'thin',color:{argb:'FFE1E8EF'}}};
    return c;
  };
  const row=(n:number,h:number)=>{ws.getRow(n).height=h};
  const section=(r:number,text:string,color:string)=>{row(r,17);rect(r,1,r,12,text,{bg:color,color:color==='FFFFCC00'?'FF111827':'FFFFFFFF',bold:true,size:9,align:'center'})};
  const putImage=(buffer:Buffer,col:number,rowIndex:number,width:number,height:number,dx=4,dy=3)=>{
    // ExcelJS fractional anchors use columnWidth*10000, not actual EMU; on Excel that
    // compresses icons to thin slivers. Use physical offsets in EMUs in two-cell anchors.
    const colPx=(i:number)=>(Number(ws.getColumn(i+1).width ?? 8.3)*7+5);
    const rowPx=(i:number)=>(Number(ws.getRow(i+1).height ?? 17)*4/3);
    const axis=(start:number, offset:number, length:number, dimension:(i:number)=>number)=>{
      let i=start, remaining=offset+length;
      while(remaining>=dimension(i)) { remaining-=dimension(i); i++; }
      return {index:i,off:Math.round(remaining*9525)};
    };
    const fromCol=axis(col,0,dx,colPx), fromRow=axis(rowIndex,0,dy,rowPx);
    const toCol=axis(col,dx,width,colPx), toRow=axis(rowIndex,dy,height,rowPx);
    const id=wb.addImage({buffer:buffer as any,extension:'png'});
    ws.addImage(id,{tl:{nativeCol:fromCol.index,nativeColOff:fromCol.off,nativeRow:fromRow.index,nativeRowOff:fromRow.off},
      br:{nativeCol:toCol.index,nativeColOff:toCol.off,nativeRow:toRow.index,nativeRowOff:toRow.off},editAs:'oneCell'} as any);
  };
  row(1,26); rect(1,1,1,9,tx('FICHE SÉCURITÉ AU POSTE','WORKSTATION SAFETY SHEET'),{bg:'FF173A52',color:'FFFFFFFF',size:15,bold:true});
  const status=String(fiche.status??'draft');
  rect(1,10,1,12,fiche.chemical_stale?tx('PÉRIMÉE · À REFAIRE','OUTDATED · REGENERATE'):status==='validated'?tx('VALIDÉE · À REVOIR','VALIDATED · REVIEW'):tx('BROUILLON · À VALIDER','DRAFT · REVIEW'),{bg:'FFB85B2B',color:'FFFFFFFF',size:9,bold:true,align:'center'});
  row(2,19);rect(2,1,2,12,`${m.ref ?? '—'}  |  ${m.name ?? '—'}  |  ${meta.site ?? m.site_code ?? '—'}  |  v${fiche.version ?? '—'}`,{bg:'FFEAF1F5',color:'FF29495D',size:10,bold:true});
  row(3,6);
  for(let r=4;r<=9;r++)row(r,15);
  rect(4,1,9,4,input.photo ? '' : (input.photoNote || tx('Photo à joindre au dossier','Attach a photo to the record')),{bg:'FFF1F5F9',color:'FF64748B',align:'center',border:true});
  if(input.photo) {
    try { const image=await sharp(Buffer.from(input.photo.bytes)).rotate().resize({width:236,height:110,fit:'contain',background:'#f1f5f9'}).png().toBuffer();putImage(image,0,3,236,110); }
    catch {ws.getCell(4,1).value=tx('Photo illisible : à joindre de nouveau','Unreadable photo: attach again');}
  }
  rect(4,5,5,12,`${tx('Machine','Machine')} : ${m.name ?? '—'}`,{size:11,bold:true,bg:'FFF8FAFC'});
  rect(6,5,6,12,`${tx('Marque / modèle','Make / model')} : ${p.marque || [m.manufacturer,m.model].filter(Boolean).join(' · ') || tx('à renseigner','to complete')}`,{size:9});
  rect(7,5,7,12,`${tx('Emplacement','Location')} : ${posteEmplacement(m) || p.emplacement || tx('à préciser','to specify')}`,{size:9});
  rect(8,5,8,12,`${tx('Arrêt d’urgence','Emergency stop')} : ${p.stop_button_at || tx('à relever','to locate')}`,{size:9,bold:true,color:'FF9A3412'});
  rect(9,5,9,12,`${tx('Mise en marche','Start')} : ${p.start_button_at || tx('à relever','to locate')}`,{size:9});
  row(10,5);
  // Same visual sequence as the reference: instructions, hazards, chemical risk, PPE, emergency.
  section(11,tx('CONSIGNES GÉNÉRALES / PARTICULIÈRES · extrait à vérifier','GENERAL / SPECIFIC INSTRUCTIONS · review excerpts'),'FFDC2626');
  const instructions=[...(p.particulieres ?? []),...(p.generales ?? [])].map((x:any)=>String(x?.text ?? x ?? '').trim()).filter(Boolean);
  const printable=instructions.filter((s:string)=>s.length<=190).slice(0,8);
  for(let r=12;r<=15;r++)row(r,40);
  for(let i=0;i<8;i++){
    const r=12+(i%4), col=i<4?1:7;
    rect(r,col,r,col+5,printable[i] ? `• ${printable[i].replace(/^[•♦●]\s*/, '')}` : '',{bg:i%2?'FFF8FAFC':'FFFFFFFF',size:8.1,border:true});
  }
  section(16,tx('RISQUES / DANGERS LIÉS À LA MACHINE · à confirmer','MACHINE HAZARDS · confirm on site'),'FFFFCC00');
  const {groups,deferred}=workstationHazardGroups(fiche,en,m);
  for(let r=17;r<=20;r++) row(r,33);
  const shown=groups.slice(0,6);
  let omittedLabels=0;
  if(!shown.length)rect(17,1,20,12,tx('Aucun danger directement repéré : évaluer la machine avant affichage.','No direct hazard identified: assess the machine before display.'),{color:'FF9A3412',bg:'FFFFF7ED',size:10,bold:true});
  for(let i=0;i<shown.length;i++) {
    const g=shown[i], col=(i%3)*4+1, r=i<3?17:19;
    rect(r,col,r+1,col+1,'',{bg:'FFFFFBEB',border:true});
    const png=await signPng('warn',g.sign); if(png) putImage(png,col-1,r-1,80,80,16,3);
    const visible:string[]=[];
    for(const label of g.labels) { if([...visible,label].join(' · ').length <= 65) visible.push(label); else omittedLabels++; }
    rect(r,col+2,r+1,col+3,visible.join(' · ') || tx('Voir détail','See details'),{bg:'FFFFFBEB',size:8.3,bold:true});
  }
  section(21,tx('RISQUE CHIMIQUE · produits utilisés et FDS à vérifier','CHEMICAL RISK · products used and SDS to verify'),'FFFFCC00');
  const products:any[]=(p.produits ?? []).filter((x:any)=>x && (x.name || x.ref));
  const declared=String(p.products_handled ?? '').trim();
  for(let i=0;i<6;i++) {
    const r=22+i, product=products[i]; row(r, product ? 24 : (i===0 ? 33 : 2));
    if(!product) {
      if(i===0)rect(r,1,r,12,declared ? `${tx('Dossier machine','Machine record')} : ${declared.slice(0,100)}. ${tx('Associer les produits et vérifier les FDS.','Link products and check SDS.')}` : tx('Aucun produit associé à cette machine — vérifier au poste ; ne signifie pas absence de risque.','No product linked to this machine — check on site; this does not mean no risk.'),{bg:'FFFFFBEB',color:'FF78350F',size:8.5,bold:true,border:true});
      continue;
    }
    const label=`${product.ref || '—'} · ${product.name || ''}`;
    rect(r,1,r,7,`${label.length>70?label.slice(0,67)+'…':label}${!product.source_verified?tx(' — FDS à vérifier',' — SDS to verify'):''}`,{bg:'FFFFFBEB',color:'FF78350F',size:8,bold:true,border:true});
    const keys=Array.isArray(product.pictograms)?product.pictograms.filter((k:string)=>(GHS_ART as any)[k]).slice(0,9):[];
    if(!keys.length)rect(r,8,r,12,tx('Pictogrammes à vérifier','Pictograms to verify'),{bg:'FFFFFBEB',color:'FF9A3412',size:7,border:true});
    if(keys.length)rect(r,8,r,12,'',{bg:'FFFFFBEB',border:true});
    for(let k=0;k<keys.length;k++){
      const art:any=(GHS_ART as any)[keys[k]],pal:any={white:'#fff',red:'#e31a1c',black:'#000'};
      const paths=art.pieces.map((x:any)=>`<path d="${x.d}" ${x.k?`transform="scale(${x.k})"`:''} fill="${pal[x.fill]||'none'}" ${x.stroke?`stroke="${pal[x.stroke]}" stroke-width="${x.sw||1}"`:''}/>`).join('');
      const png=await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${art.vb} ${art.vb}" width="100" height="100">${paths}</svg>`)).png().toBuffer();
      putImage(png,7,r-1,26,26,3+k*26,3);
    }
  }
  section(28,tx('ÉQUIPEMENTS DE PROTECTION INDIVIDUELLE PROPOSÉS · à confirmer','SUGGESTED PERSONAL PROTECTIVE EQUIPMENT · confirm on site'),'FF0076B7');
  const ppe = new Map<string,{label:string;sign:string}>();
  for(const item of p.ppeCells ?? []) if(item?.sign && item.label && item.label!=='RAS' && !ppe.has(item.sign)) ppe.set(item.sign,{label:String(item.label),sign:String(item.sign)});
  const epAll=[...ppe.values()];
  const ep=epAll.filter(x=>x.label.length<=48 && (PPE_SIGNS as any)[x.sign]);
  for(let r=29;r<=32;r++)row(r,r>=31 && ep.length<=2 ? 4 : 33);
  if(!ep.length)rect(29,1,32,12,tx('EPI non déterminés — vérifier avant utilisation','PPE not determined — verify before use'),{bg:'FFEFF6FF',color:'FF9A3412',size:9,bold:true});
  for(let i=0;i<Math.min(ep.length,4);i++){
    const col=(i%2)*6+1, r=i<2?29:31;rect(r,col,r+1,col+1,'',{bg:'FFEFF6FF',border:true});
    const png=await signPng('ppe',ep[i].sign);if(png)putImage(png,col-1,r-1,80,80,16,3);
    rect(r,col+2,r+1,col+5,ep[i].label,{bg:'FFEFF6FF',size:9,bold:true});
  }
  section(33,tx('SECOURS / INCENDIE · NUMÉROS DU SITE','EMERGENCY / FIRE · SITE CONTACTS'),'FF00A650');
  row(34,22);row(35,22);
  const contacts=(p.secours?.contacts ?? []).filter((c:any)=>String(c?.value ?? '').trim());
  if(!contacts.length)rect(34,1,35,12,tx('Numéros non renseignés — compléter avant affichage','Emergency numbers missing — complete before display'),{bg:'FFFFF1F2',color:'FF991B1B',bold:true,size:10});
  else for(let i=0;i<Math.min(contacts.length,4);i++){
    const r=34+Math.floor(i/2), col=(i%2)*6+1,c=contacts[i];
    rect(r,col,r,col+5,`${c.label} : ${c.value}`,{bg:'FFF0FDF4',color:'FF166534',size:9.5,bold:true,border:true});
  }
  row(36,18);rect(36,1,36,12,tx('En cas d’urgence : appliquer les consignes du site et alerter les secours.','In an emergency: follow site procedures and alert emergency services.'),{bg:'FFF8FAFC',size:8.5});
  row(37,22);rect(37,1,37,12,fiche.chemical_stale ? tx('FICHE PÉRIMÉE : produits ou FDS modifiés — régénérer et valider avant affichage.','OUTDATED: products or SDS changed — regenerate and review before posting.') : tx('SYNTHÈSE NON EXHAUSTIVE : vérifier tous les dangers, produits, EPI et consignes dans « Détail et sources » avant affichage.','NON-EXHAUSTIVE SUMMARY: review all hazards, products, PPE and instructions in “Details and sources” before display.'),{bg:'FFFFEDD5',color:'FF9A3412',size:8.5,bold:true});
  row(38,16);rect(38,1,38,12,`${tx('Manuel / source','Manual / source')} : ${meta.source || '—'}  |  ${tx('Version','Version')} ${fiche.version ?? '—'}  |  ${tx('Générée','Generated')} ${meta.generatedAt || '—'}`,{color:'FF64748B',size:8});
  row(39,18);rect(39,1,39,12,tx(`À revoir : ${deferred.length + omittedLabels} danger(s) ; hors synthèse : ${Math.max(0,groups.length-6)} groupe(s), ${Math.max(0,epAll.length-Math.min(ep.length,4))} EPI, ${Math.max(0,instructions.length-printable.length)} consigne(s).`,`Review: ${deferred.length + omittedLabels} hazard(s); outside summary: ${Math.max(0,groups.length-6)} group(s), ${Math.max(0,epAll.length-Math.min(ep.length,4))} PPE, ${Math.max(0,instructions.length-printable.length)} instruction(s).`),{color:'FF9A3412',size:8});
  return ws;
}
