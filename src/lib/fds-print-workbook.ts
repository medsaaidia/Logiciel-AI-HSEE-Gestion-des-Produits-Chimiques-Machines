import ExcelJS from 'exceljs';
import sharp from 'sharp';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { H_STATEMENTS } from './i18n';
import { GHS_ART } from './ghs-pictograms';
import { PPE_SIGNS } from './iso-7010';
import { signsForPpe, ppeSignForItem } from './ppe-signs';
import { emergencyFor } from './site-settings';
import { emergencyBySite } from './emergency';
import { fdsOverrideText, fdsOverrideTouched, type FdsOverride } from './fds-override';
import type { SdsSourceExtract } from './sds-source';

const safeJson=(v:any, fallback:any)=>{ try{return typeof v==='string'?JSON.parse(v):v ?? fallback;}catch{return fallback;} };
const limit=(s:string,n:number)=>{const lines=s.replace(/\r/g,'').split('\n').filter(x=>x.trim());const truncated=lines.length>12||s.length>n;let out=lines.slice(0,12).join('\n');if(out.length>n)out=out.slice(0,n).replace(/\s+\S*$/,'');return truncated?out+' … [suite : FDS complète]':out;};
const list=(v:any):string[]=>{const a=safeJson(v,[]);return Array.isArray(a)?a.map(String):[];};
const PPE:Record<string,string>={goggles:'Lunettes',face_shield:'Écran facial',nitrile_gloves:'Gants nitrile',neoprene_gloves:'Gants néoprène',butyl_gloves:'Gants butyle',viton_gloves:'Gants Viton',pvc_gloves:'Gants PVC',latex_gloves:'Gants latex',gloves_general:'Gants de protection',respiratory_general:'Protection respiratoire',half_mask:'Demi-masque',full_mask:'Masque complet',dust_mask:'Masque anti-poussières',chemical_apron:'Tablier',lab_coat:'Blouse',coverall:'Combinaison',safety_shoes:'Chaussures de sécurité'};
const miss='Information non identifiée : consulter la rubrique correspondante de la FDS fournisseur.';
const escape=(v:string)=>v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

export async function buildFdsPrintWorkbook(chem:any, override?:FdsOverride|null, lang:'fr'|'en'='fr') {
 const source:SdsSourceExtract|null=chem.sds_source || null;
 const wb=new ExcelJS.Workbook();wb.creator='LEONI HSEE Platform';wb.title=`FDS simplifiée — ${chem.ref || ''}`;
 const ws=wb.addWorksheet('FDS simplifiée',{views:[{showGridLines:false,zoomScale:100}]});
 for(let c=1;c<=12;c++)ws.getColumn(c).width=6.3;
 ws.pageSetup={paperSize:9,orientation:'portrait',fitToPage:true,fitToWidth:1,fitToHeight:1,printArea:'A1:L22',horizontalCentered:true,margins:{left:.14,right:.14,top:.14,bottom:.14,header:0,footer:0}};
 const row=(r:number,h:number)=>{ws.getRow(r).height=h;};
 const textHeight=(text:string,chars=72)=>Math.max(1,text.split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil(line.length/chars)),0))*11+8;
 type Opt={bg?:string;color?:string;bold?:boolean;size?:number;align?:'left'|'center'|'right';top?:boolean;box?:boolean;sans?:boolean};
 const cell=(r:number,c:number,c2:number,text:string,opt:Opt={})=>{
  if(c!==c2)ws.mergeCells(r,c,r,c2);const v=ws.getCell(r,c);v.value=text;
  v.font={name:opt.sans?'Arial':'Times New Roman',size:opt.size||9,bold:!!opt.bold,color:{argb:opt.color||'FF000000'}};
  v.alignment={vertical:opt.top?'top':'middle',horizontal:opt.align||'left',wrapText:true,indent:opt.align==='center'?0:1};
  if(opt.bg)v.fill={type:'pattern',pattern:'solid',fgColor:{argb:opt.bg}};
  const frame={style:'medium' as const,color:{argb:'FF3276B7'}},edge={style:'thin' as const,color:{argb:'FF8AAAC5'}};
  v.border={...(c===1?{left:frame}:{}),...(c2===12?{right:frame}:{}),...(opt.box?{top:edge,bottom:edge}:{}),...(r===1?{top:frame}:{}),...(r===22?{bottom:frame}:{})};return v;
 };
 const band=(r:number,t:string)=>{row(r,14);cell(r,1,12,t,{bg:'FF3276B7',color:'FFFFFFFF',bold:true,size:9,align:'center',sans:true});};
 // Excel rich text allows the same green bold labels in Excel and in the PDF.
 const makeRich=(v:ExcelJS.Cell,parts:{text:string;green?:boolean;bold?:boolean}[])=>{
  const base=v.font || {};v.value={richText:parts.map(p=>({text:p.text,font:{name:'Times New Roman',size:base.size||9,bold:!!p.bold,color:{argb:p.green?'FF159957':'FF000000'}}}))};
 };
 const styledLabels=(v:ExcelJS.Cell,input:string,green=true)=>{
  const parts:{text:string;green?:boolean;bold?:boolean}[]=[];
  for(const [i,line] of input.split('\n').entries()){
   if(i)parts.push({text:'\n'});const m=line.match(/^([^:]{1,55}:)([\s\S]*)$/);
   if(m){parts.push({text:m[1],green,bold:true});parts.push({text:m[2]});}else parts.push({text:line});
  }makeRich(v,parts);
 };
 const addArtwork=async(key:string,kind:'ghs'|'ppe',row:number,col:number,size:number,top=3)=>{
  const art:any=kind==='ghs'?(GHS_ART as any)[key]:(PPE_SIGNS as any)[key];if(!art)return;
  const pal:any=kind==='ghs'?{white:'#fff',red:'#e31a1c',black:'#000'}:{blue:'#005388',white:'#fff'};
  const paths=art.pieces.map((p:any)=>`<path d="${p.d}" ${p.k?`transform="scale(${p.k})"`:''} fill="${pal[p.fill]||'none'}" ${p.stroke?`stroke="${pal[p.stroke]}" stroke-width="${p.sw||1}"`:''}/>`).join('');
  const png=await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${art.vb} ${art.vb}" width="180" height="180">${paths}</svg>`)).png().toBuffer();
  const id=wb.addImage({buffer:png as any,extension:'png'});ws.addImage(id,{tl:{col,row:row-1+top/(ws.getRow(row).height!*4/3)},ext:{width:size,height:size},editAs:'oneCell'} as any);
 };
 const addPpeBadge=async(key:string,labels:string[],rowNo:number,col:number,top:number)=>{
  const art:any=(PPE_SIGNS as any)[key];if(!art)return;
  const paths=art.pieces.map((p:any)=>`<path d="${p.d}" fill="${p.fill==='blue'?'#005388':'#fff'}"/>`).join('');
  const caption=labels.join(' / ');let words=caption.split(/\s+/),lines:string[]=[''];
  for(const word of words){let n=lines.length-1;if((lines[n]+' '+word).trim().length>12 && lines[n])lines.push(word);else lines[n]=(lines[n]+' '+word).trim();}
  // Caption is supplementary: the full selected PPE and its conditions are in the text.
  const text=lines.slice(0,3).map((l,i)=>`<text x="90" y="${184+i*23}" text-anchor="middle" font-family="Arial, sans-serif" font-size="21" font-weight="bold" fill="#111">${escape(l)}</text>`).join('');
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="180" height="240" viewBox="0 0 180 240"><svg x="10" y="0" width="160" height="160" viewBox="0 0 ${art.vb} ${art.vb}">${paths}</svg>${text}</svg>`;
  const png=await sharp(Buffer.from(svg)).png().toBuffer(),id=wb.addImage({buffer:png as any,extension:'png'});
  ws.addImage(id,{tl:{col,row:rowNo-1+top/(ws.getRow(rowNo).height!*4/3)},ext:{width:46,height:62},editAs:'oneCell'} as any);
 };
 const staticIcon=async(file:string,r:number,col:number,size:number,top=3)=>{
  const bytes=await readFile(path.join(process.cwd(),'data/fds-icons',file));
  const png=await sharp(bytes).resize(size,size,{fit:'contain',background:{r:255,g:255,b:255,alpha:0}}).png().toBuffer();
  const id=wb.addImage({buffer:png as any,extension:'png'});ws.addImage(id,{tl:{col,row:r-1+top/(ws.getRow(r).height!*4/3)},ext:{width:size,height:size},editAs:'oneCell'} as any);
 };
 const date=new Intl.DateTimeFormat('fr-FR').format(new Date()).replace(/\//g,'.');
 row(1,23);cell(1,1,8,'FDS SIMPLIFIÉE',{bg:'FF3276B7',color:'FFFFFFFF',bold:true,size:10,align:'center',sans:true});cell(1,9,12,`Date: ${date} / ${lang==='en'?'HSEE Dept':'Service HSEE'}`,{bg:'FF3276B7',color:'FFFFFFFF',bold:true,size:7,align:'right',sans:true});
 row(2,24);cell(2,1,12,'');
 row(3,28);cell(3,1,12,chem.name_fr||chem.name_en||chem.ref||'Produit',{bold:true,size:16,align:'center',box:true});
 const referenceWarning=chem.sds_reference_only?'DOCUMENT DE DÉMONSTRATION — FDS FOURNISSEUR OFFICIELLE REQUISE. NE PAS AFFICHER AU POSTE.':'FDS fournisseur non exploitable ou absente — ne pas afficher au poste avant validation.';
 const langNotice=source?.language==='en'?' Extraits en anglais non traduits : traduction et validation HSEE nécessaires.':source?.language&&!['fr','en'].includes(source.language)?' Langue source non prise en charge : consulter la FDS et faire valider.':'';
 const notice=source?`Données à vérifier : source ${chem.sds_source_name||'FDS fournisseur'} · réf. ${chem.ref||'—'}. Consulter la FDS complète.${langNotice}${chem.stale_override?' Corrections anciennes à revalider.':''}`:referenceWarning;
 row(4,source?20:27);cell(4,1,12,notice,{color:'FFBF1632',bold:true,size:7.5,sans:true});
 const stateBy:Record<string,string>={liquid:'liquide',solid:'solide',paste:'pâte',gas:'gaz',aerosol:'aérosol'};
 const state=source?.state||(!source&&stateBy[chem.physical_state]?`${stateBy[chem.physical_state]} (registre, à vérifier)`:'à vérifier');
 row(5,17);cell(5,1,4,`État physique : ${state}`,{size:8.5,align:'center',box:true});cell(5,5,8,`Couleur : ${source?.colour||'à vérifier'}`,{size:8.5,align:'center',box:true});cell(5,9,12,`Odeur : ${source?.odor||'à vérifier'}`,{size:8.5,align:'center',box:true});
 const pictos=source?(source.pictograms||[]):[];
 const hazards=source?(source.hazards||[]):list(chem.h_statements);const hc=hazards.map(code=>code==='EUH208'&&source?.euh208?source.euh208:`${code} — ${H_STATEMENTS[code]?.fr||'mention à vérifier dans la FDS'}`);
 const hazardText=fdsOverrideText(override,'identification')||(source?hc.join('\n'):[hc.length?'Données du registre non confirmées par la FDS fournisseur :':'',...hc].filter(Boolean).join('\n'))||miss;
 band(6,'Identification des dangers');row(7,Math.max(58,Math.ceil(pictos.length/2)*31,textHeight(limit(hazardText,450))));cell(7,1,2,'');const hv=cell(7,3,12,limit(hazardText,450),{size:9,top:true});
 const hazardParts:{text:string;bold?:boolean}[]=[];for(const [i,line] of limit(hazardText,450).split('\n').entries()){if(i)hazardParts.push({text:'\n'});const m=line.match(/^((?:EU)?H\d{3}[A-Z]?\s*[—-]\s*)(.*)$/);if(m){hazardParts.push({text:m[1],bold:true},{text:m[2]});}else hazardParts.push({text:line});}makeRich(hv,hazardParts);
 for(let i=0;i<pictos.length;i++)await addArtwork(pictos[i],'ghs',7,pictos.length===1?.55:.12+(i%2)*.92,40,3+Math.floor(i/2)*41);
 const handling=fdsOverrideText(override,'manipulation')||(source?[source.handling&&`Manipulation : ${source.handling}`,source.storage&&`Stockage : ${source.storage}`].filter(Boolean).join('\n'):'Aucun extrait fiable disponible : consulter la rubrique 7 de la FDS.');
 const symbols:string[]=[];if(/ne pas fumer|interdiction de fumer/i.test(handling))symbols.push('sign_no_smoke.png');if(/ne pas manger|ne pas boire|interdiction de manger/i.test(handling))symbols.push('sign_no_food.png');if(/(?:se laver|laver) les mains/i.test(handling))symbols.push('sign_wash_hands.png');
 band(8,'Manipulation et stockage');row(9,Math.max(82,Math.ceil(symbols.length/2)*31,textHeight(limit(handling||miss,480))));cell(9,1,2,'');const handled=limit(handling||miss,480);cell(9,3,12,handled.split('\n').map(x=>x.trim()?`• ${x.trim()}`:'').join('\n'),{size:9,top:true});
 for(let i=0;i<symbols.length;i++)await staticIcon(symbols[i],9,.12+(i%2)*.92,38,3+Math.floor(i/2)*41);
 const epi=source?(source.ppe||[]):[];
 const epiText=source?([source.hands&&`PROTECTION DES MAINS : ${source.hands}`,source.body&&`PROTECTION DE LA PEAU : ${source.body}`,source.eyes&&`PROTECTION DES YEUX : ${source.eyes}`,source.respiratory&&`PROTECTION RESPIRATOIRE : ${source.respiratory}`].filter(Boolean).join('\n')||miss):miss;
 const extra=fdsOverrideText(override,'protection'),fullEpi=limit(epiText+(extra?'\nCORRECTION HSEE : '+extra:''),650);
 const section:Record<string,string>={eyes:source?.eyes||'',hands:source?.hands||'',face_shield:source?.eyes||'',respiratory:source?.respiratory||'',mask:source?.respiratory||'',clothing:source?.body||'',apron:source?.body||''};
 const signs=source?signsForPpe(epi).filter(x=>section[x]&&!/pas n[ée]cessaire|non n[ée]cessaire|non requis|not required|not necessary|\bsauf\b|\bsi\b|en cas de|selon (?:le|la|les|l['’])|\bif\b|\bunless\b|\bwhen\b|\bonly\b|\bdepending\b/i.test(section[x])):[];
 band(10,'Mesures de protection');row(11,Math.max(112,Math.ceil(signs.length/2)*51,textHeight(fullEpi))); cell(11,1,2,'');const ev=cell(11,3,12,fullEpi,{size:9,top:true});styledLabels(ev,fullEpi);
 for(let i=0;i<signs.length;i++)await addPpeBadge(signs[i],epi.filter(e=>ppeSignForItem(e)===signs[i]).map(e=>PPE[e]||e),11,.12+(i%2)*.92,3+Math.floor(i/2)*66);
 const fireText=limit(fdsOverrideText(override,'incendie')||source?.fire||miss,360);band(12,'Mesures de lutte contre incendie');row(13,Math.max(36,textHeight(fireText)));cell(13,1,2,'');cell(13,3,12,fireText,{size:9,top:true});
 const spillText=limit(fdsOverrideText(override,'dispersion')||source?.spill||miss,330);band(14,'Mesures à prendre en cas de dispersion accidentelle');row(15,Math.max(37,textHeight(spillText,88)));cell(15,1,12,spillText,{size:9,top:true});
 band(16,'Numéros importants');row(17,47);cell(17,1,2,'');const em:any=emergencyBySite(emergencyFor(chem.site_code),'fr');
 const contacts=cell(17,3,12,'',{size:9,top:true});makeRich(contacts,[
  {text:'En cas d’incendie : Incendie / SOS : '},{text:em.fire_number?.value||'à renseigner',green:true},{text:' / Protection civile : '},{text:em.civil_number?.value||'à renseigner',green:true},{text:'\nEn cas d’accident de travail : Infirmerie : '},{text:em.injury_number?.value||'à renseigner',green:true},{text:'\nPour toute information sur la manipulation : Astreinte HSEE : '},{text:em.hsee_number?.value||'à renseigner',green:true}
 ]);
 const fa=limit(fdsOverrideText(override,'secours')||(source?.firstAid?.length?source.firstAid.join('\n'):miss),680);band(18,'Premiers secours');row(19,Math.max(64,textHeight(fa)));cell(19,1,2,'');const fv=cell(19,3,12,fa,{size:9,top:true});styledLabels(fv,fa);
 await staticIcon('sign_extinguisher.png',13,.52,44,2);await staticIcon('sign_phone.png',17,.12,68,1);await staticIcon('sign_firstaid.png',19,.45,48,3);
 row(20,19);const touched=fdsOverrideTouched(override||{sections:{}});
 cell(20,1,12,`${source?'Synthèse partielle — comparer à la FDS complète et valider au poste.':'NON VALIDÉ — NE PAS AFFICHER AU POSTE SANS FDS FOURNISSEUR OFFICIELLE.'}${touched.length?` Corrections HSEE conservées (${touched.join(', ')}) : revalider.`:''}`,{color:'FFBF1632',bold:true,size:7,sans:true});
 let used=0;for(let r=1;r<=20;r++)used+=ws.getRow(r).height||0;row(21,Math.max(14,792-used-12));cell(21,1,12,'');
 row(22,12);cell(22,1,4,'[Confidential]',{color:'FFCE8155',size:7});cell(22,5,12,`LEONI HSEE Platform — générée le ${date}`,{color:'FF777777',size:7,align:'right',sans:true});
 return {buffer:Buffer.from(await wb.xlsx.writeBuffer()),sheets:[{name:ws.name,rows:22}]};
}
