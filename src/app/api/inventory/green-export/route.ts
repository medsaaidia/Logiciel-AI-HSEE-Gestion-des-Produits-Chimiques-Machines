import {NextRequest} from 'next/server';
import {bad,secured} from '@/lib/api';
import {assertSite,effSite} from '@/lib/scope';
import {isSite} from '@/lib/sites';
import {logAudit} from '@/lib/audit';
import {buildGreenChemicalWorkbook} from '@/lib/green-chemical-export';
export const GET=secured([],async(req:NextRequest,{user})=>{
 const asked=req.nextUrl.searchParams.get('site');if(asked&&!isSite(asked))return bad('Site inconnu.',400);
 assertSite(user,asked);const site=effSite(user,asked);if(!site)return bad('Sélectionnez un site pour cet export.',400);
 const result=await buildGreenChemicalWorkbook(site,user);const name=`${site}_green_chemical_inventory_${new Date().toISOString().slice(0,10)}.xlsx`;
 logAudit({userId:user.id,userName:user.name,action:'export',entityType:'inventory',entityLabel:name,details:{site,count:result.count,format:'luxshare'}});
 return new Response(new Uint8Array(result.buffer),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename="${name}"`,'Cache-Control':'no-store','X-HSEE-Rows':String(result.count)}});
});
