import { NextRequest } from 'next/server';
import { secured, ok, readJson } from '@/lib/api';
import { EDIT_ROLES } from '@/lib/roles';
import { machineChemicalCandidates, machineChemicalSnapshot, setMachineChemicals } from '@/lib/machine-chemicals';
export const GET=secured([],async(req:NextRequest,{params,user})=>{const {id}=await params;const n=Number(id);const visible=new Set(machineChemicalCandidates(user,n,'').filter(p=>p.selected).map(p=>p.id));return ok({items:machineChemicalCandidates(user,n,req.nextUrl.searchParams.get('q')||''),selected:machineChemicalSnapshot(n).filter(p=>visible.has(p.id))});});
export const PUT=secured(EDIT_ROLES,async(req:NextRequest,{params,user})=>{const {id}=await params;const body=await readJson(req);return ok({selected:setMachineChemicals(user,Number(id),body.ids)});});
