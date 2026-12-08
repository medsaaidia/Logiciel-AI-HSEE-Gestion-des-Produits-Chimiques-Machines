/* Offline A4 renderer for the first worksheet. It uses the same cells, merges,
 * dimensions, colours and images as the Excel output: no LibreOffice, shell or
 * separate content source. Text metrics differ slightly between PDF and Excel. */
import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';

const COLS=(s:string)=>[...s.toUpperCase()].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
const addr=(s:string)=>{const m=s.replace(/\$/g,'').match(/^([A-Z]+)(\d+)$/i);if(!m)throw new Error('Zone d’impression Excel invalide');return {col:COLS(m[1]),row:Number(m[2])};};
const colour=(c:any, def=rgb(0,0,0))=>{const v=String(c?.argb || c?.rgb || '').replace(/^FF/i,'');return /^[0-9a-f]{6}$/i.test(v)?rgb(parseInt(v.slice(0,2),16)/255,parseInt(v.slice(2,4),16)/255,parseInt(v.slice(4,6),16)/255):def;};
const clean=(value:any,font:PDFFont)=>{
 const input=String(value ?? '').replace(/\r/g,'').replace(/\t/g,' ');let s='';
 for(const ch of input){if(ch==='\n'){s+=ch;continue;}try{font.encodeText(ch);s+=ch;}catch{s+='?';}}return s;
};
function wrap(text:string,font:PDFFont,size:number,width:number):string[]{
 const out:string[]=[];for(const para of text.split('\n')){let line='';
  for(const word0 of para.split(/\s+/).filter(Boolean)){let word=word0;
   if(font.widthOfTextAtSize(word,size)>width){if(line){out.push(line);line='';}while(word && font.widthOfTextAtSize(word,size)>width){let i=1;while(i<word.length && font.widthOfTextAtSize(word.slice(0,i+1),size)<=width)i++;out.push(word.slice(0,i));word=word.slice(i);}line=word;continue;}
   const test=line?line+' '+word:word;if(line && font.widthOfTextAtSize(test,size)>width){out.push(line);line=word;}else line=test;
  } out.push(line);
 } return out;
}
export async function printWorkbookPdf(bytes:Buffer):Promise<Uint8Array>{
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(bytes as any);const ws=wb.worksheets[0];if(!ws)throw new Error('Classeur sans feuille imprimable.');
 const a=(ws.pageSetup.printArea || `A1:${ws.getCell(ws.rowCount,ws.columnCount).address}`).split(':');const start=addr(a[0]),end=addr(a[1]||a[0]);
 if(start.row!==1||start.col!==1||end.row>250||end.col>40)throw new Error('Zone d’impression non prise en charge.');
 const widths=Array.from({length:end.col},(_,i)=>(Number(ws.getColumn(i+1).width || 8.43)*(ws.name==='FDS simplifiée'?9:7)+5)*.75);
 const heights=Array.from({length:end.row},(_,i)=>Number(ws.getRow(i+1).height ?? ws.properties.defaultRowHeight ?? 15));
 const xp=[0],yp=[0];for(const n of widths)xp.push(xp[xp.length-1]+n);for(const n of heights)yp.push(yp[yp.length-1]+n);
 const W=595.28,H=841.89,m:any=ws.pageSetup.margins || {};const ml=(m.left ?? .22)*72,mr=(m.right ?? .22)*72,mt=(m.top ?? .22)*72,mb=(m.bottom ?? .22)*72;
 const scale=Math.min(1,(W-ml-mr)/xp[end.col],(H-mt-mb)/yp[end.row]);const x0=ml+(W-ml-mr-xp[end.col]*scale)/2,top=H-mt;
 const doc=await PDFDocument.create();doc.setTitle(wb.title || 'Fiche HSEE');const page=doc.addPage([W,H]);const reg=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),times=await doc.embedFont(StandardFonts.TimesRoman),timesBold=await doc.embedFont(StandardFonts.TimesRomanBold);
 const fontFor=(style:any,fallback:any)=>{const ser=/times/i.test(style?.name || fallback?.name || '');const strong=style?.bold ?? fallback?.bold ?? false;return ser?(strong?timesBold:times):(strong?bold:reg);};
 const merges=new Map<string,{endR:number;endC:number}>(),covered=new Set<string>();
 for(const ref of ws.model.merges || []){const [a,b]=ref.split(':').map(addr);if(!b)continue;merges.set(`${a.row},${a.col}`,{endR:b.row,endC:b.col});for(let r=a.row;r<=b.row;r++)for(let c=a.col;c<=b.col;c++)if(r!==a.row||c!==a.col)covered.add(`${r},${c}`);}
 let alteredText=false;
 const blocks:{cell:ExcelJS.Cell;x:number;y:number;w:number;h:number}[]=[];
 for(let r=1;r<=end.row;r++)for(let c=1;c<=end.col;c++){
  if(covered.has(`${r},${c}`))continue;const cell=ws.getCell(r,c),merge=merges.get(`${r},${c}`),rr=Math.min(merge?.endR || r,end.row),cc=Math.min(merge?.endC || c,end.col);
  const x=x0+xp[c-1]*scale,w=(xp[cc]-xp[c-1])*scale,h=(yp[rr]-yp[r-1])*scale,y=top-yp[rr]*scale;
  const fill:any=cell.fill;if(fill?.type==='pattern' && fill.pattern==='solid' && fill.fgColor)page.drawRectangle({x,y,width:w,height:h,color:colour(fill.fgColor,rgb(1,1,1))});
  const borders=cell.border;
  const line=(side:any, ax:number,ay:number,bx:number,by:number)=>{
   if(!side || !side.style)return;
   const thickness=side.style==='thick'?1.5:side.style==='medium'?1:side.style==='hair'?.3:.55;
   page.drawLine({start:{x:ax,y:ay},end:{x:bx,y:by},thickness,color:colour(side.color,rgb(.65,.71,.77))});
  };
  line(borders?.bottom,x,y,x+w,y);line(borders?.top,x,y+h,x+w,y+h);
  line(borders?.left,x,y,x,y+h);line(borders?.right,x+w,y,x+w,y+h);
  if(cell.value!==null && cell.value!==undefined && cell.type!==ExcelJS.ValueType.Merge) blocks.push({cell,x,y,w,h});
 }
 for(const image of ws.getImages()){
  const range:any=image.range, media:any=(wb.model.media || [])[Number(image.imageId)];if(!media?.buffer||!range?.tl)continue;
  const from=range.tl, col=Math.min(end.col,Number(from.nativeCol || 0)),row=Math.min(end.row,Number(from.nativeRow || 0));
  const ix=x0+(xp[col]+Number(from.nativeColOff || 0)/12700)*scale, itop=top-(yp[row]+Number(from.nativeRowOff || 0)/12700)*scale;
  let iw=0,ih=0;if(range.ext){iw=Number(range.ext.width)*.75*scale;ih=Number(range.ext.height)*.75*scale;}
  else if(range.br){const br=range.br;const bc=Math.min(end.col,Number(br.nativeCol||0)),brw=Math.min(end.row,Number(br.nativeRow||0));iw=(xp[bc]+Number(br.nativeColOff||0)/12700-xp[col]-Number(from.nativeColOff||0)/12700)*scale;ih=(yp[brw]+Number(br.nativeRowOff||0)/12700-yp[row]-Number(from.nativeRowOff||0)/12700)*scale;}
  if(iw<=0||ih<=0)continue;
  try{const im=/jpe?g/i.test(media.extension)?await doc.embedJpg(media.buffer):await doc.embedPng(media.buffer);page.drawImage(im,{x:ix,y:itop-ih,width:iw,height:ih});}catch{throw new Error('Une image de la fiche est illisible : remplacer le fichier avant impression.');}
 }
 for(const b of blocks){const {cell,x,y,w,h}=b;const val:any=cell.value, base=cell.font || {}, runs:any[]=val && typeof val==='object' && 'richText' in val?val.richText:[];
  if(runs.length){
   type Span={text:string;font:PDFFont;color:any};
   const prepared:Span[]=runs.map(r=>{const font=fontFor(r.font,base),original=String(r.text || ''),text=clean(original,font);if(text!==original.replace(/\r/g,'').replace(/\t/g,' '))alteredText=true;return {text,font,color:colour(r.font?.color || base.color,rgb(.1,.14,.2))};});
   const pad=(cell.alignment?.indent?5:3)*scale,width=Math.max(4,w-2*pad);
   const doWrap=(size:number)=>{
    let lines:Span[][]=[[]], widths=[0];
    const newLine=()=>{lines.push([]);widths.push(0);};
    const push=(text:string,part:Span)=>{if(!text)return;let i=lines.length-1;lines[i].push({...part,text});widths[i]+=part.font.widthOfTextAtSize(text,size);};
    for(const part of prepared){for(let token of part.text.match(/\n|[^\S\n]+|[^\s]+/g)||[]){
      if(token==='\n'){newLine();continue;}
      let i=lines.length-1;if(/^\s+$/.test(token)){if(lines[i].length && widths[i]+part.font.widthOfTextAtSize(' ',size)<=width)push(' ',part);continue;}
      let tw=part.font.widthOfTextAtSize(token,size);
      if(lines[i].length && widths[i]+tw>width){while(lines[i].length && /^\s+$/.test(lines[i][lines[i].length-1].text)){const tail=lines[i].pop()!;widths[i]-=tail.font.widthOfTextAtSize(tail.text,size);}newLine();}
      while(token && part.font.widthOfTextAtSize(token,size)>width){let n=1;while(n<token.length && part.font.widthOfTextAtSize(token.slice(0,n+1),size)<=width)n++;push(token.slice(0,n),part);token=token.slice(n);if(token)newLine();}
      push(token,part);
    }}return {lines,widths};
   };
   let size=(Number(base.size)||9)*scale,lh=size*1.16,wrapped=doWrap(size);
   while(wrapped.lines.length*lh>h-3*scale&&size>5*scale){size-=.2*scale;lh=size*1.16;wrapped=doWrap(size);}
   const max=Math.max(1,Math.floor((h-2*scale)/lh));if(wrapped.lines.length>max){alteredText=true;wrapped.lines=wrapped.lines.slice(0,max);wrapped.widths=wrapped.widths.slice(0,max);}
   const block=wrapped.lines.length*lh;let cursor=cell.alignment?.vertical==='top'?y+h-pad-size:cell.alignment?.vertical==='bottom'?y+block-size+pad:y+(h+block)/2-size;
   for(let i=0;i<wrapped.lines.length;i++){const alignment=cell.alignment?.horizontal;let tx=alignment==='center'?x+(w-wrapped.widths[i])/2:alignment==='right'?x+w-pad-wrapped.widths[i]:x+pad;
    for(const part of wrapped.lines[i]){if(part.text.trim())page.drawText(part.text,{x:tx,y:cursor,size,font:part.font,color:part.color});tx+=part.font.widthOfTextAtSize(part.text,size);}cursor-=lh;
   }continue;
  }
  const f=fontFor(base,{});let value=typeof val==='object'&&val!==null?('text'in val?val.text:'result'in val?val.result:''):val;
  const original=String(value ?? ''); if(clean(original,f)!==original.replace(/\r/g,'').replace(/\t/g,' '))alteredText=true;
  let size=(Number(base.size)||9)*scale;const pad=(cell.alignment?.indent?5:3)*scale;const width=Math.max(4,w-2*pad);let lines=wrap(clean(value,f),f,size,width),lh=size*1.16;
  while(lines.length*lh>h-3*scale&&size>5*scale){size-=.2*scale;lh=size*1.16;lines=wrap(clean(value,f),f,size,width);}
  const max=Math.max(1,Math.floor((h-2*scale)/lh));if(lines.length>max){alteredText=true;lines=lines.slice(0,max);lines[max-1]=lines[max-1].replace(/\s*\S*$/,'')+' …';}
  const block=lines.length*lh;let cursor=cell.alignment?.vertical==='top'?y+h-pad-size:cell.alignment?.vertical==='bottom'?y+block-size+pad:y+(h+block)/2-size;
  for(const line of lines){if(line){const tw=f.widthOfTextAtSize(line,size);const alignment=cell.alignment?.horizontal;const tx=alignment==='center'?x+(w-tw)/2:alignment==='right'?x+w-pad-tw:x+pad;page.drawText(line,{x:tx,y:cursor,size,font:f,color:colour(base.color,rgb(.1,.14,.2))});}cursor-=lh;}
 }
 if(alteredText)page.drawText('Texte raccourci ou caractères non pris en charge : consulter le classeur et la source.',{x:ml,y:Math.max(4,mb/3),size:7,font:bold,color:rgb(.65,.15,.1)});
 return await doc.save();
}
