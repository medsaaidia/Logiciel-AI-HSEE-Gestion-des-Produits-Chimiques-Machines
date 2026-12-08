'use client';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/icons';
import { useLang } from '@/components/lang';
import { withSid } from '@/lib/sid';
import { Button, useToast } from '@/components/ui';
import { cn } from '@/lib/utils';

/** Authenticated same-origin images; withSid handles the preview's cookie-less session mode. */
export function PhotoFrame({src,alt,kind,className=''}:{src?:string|null;alt:string;kind:'chemical'|'machine';className?:string}) {
  const {t}=useLang(); const [mounted,setMounted]=useState(false); const [failed,setFailed]=useState(false);
  useEffect(()=>setMounted(true),[]); useEffect(()=>setFailed(false),[src]);
  return <div className={cn('relative overflow-hidden bg-gradient-to-br from-slate-100 via-slate-50 to-blue-50 flex items-center justify-center',className)}>
    {src && mounted && !failed ? <img src={withSid(src)} alt={alt} loading="lazy" onError={()=>setFailed(true)} className="h-full w-full object-contain p-3" />
      : <div className="text-center text-slate-400"><div className="mx-auto mb-2 flex w-14 h-14 items-center justify-center rounded-2xl bg-white/80 border border-slate-200 shadow-sm"><Icon name={kind==='chemical'?'flask':'settings'} className="w-7 h-7" /></div><span className="text-xs font-medium">{t('photos.none')}</span></div>}
  </div>;
}
export function ViewToggle({view,onChange}:{view:'list'|'gallery';onChange:(v:'list'|'gallery')=>void}) {
  const {t}=useLang();
  return <div role="group" aria-label={t('photos.view')} className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-1 gap-1">
    {(['list','gallery'] as const).map(v=><button type="button" key={v} onClick={()=>onChange(v)} aria-pressed={view===v}
      className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition',view===v?'bg-white text-brand-700 shadow-sm':'text-slate-500 hover:text-slate-800')}>
      <Icon name={v==='list'?'list':'grid'} className="w-4 h-4"/>{t(v==='list'?'photos.list':'photos.gallery')}</button>)}
  </div>;
}

export function PhotoManager({kind,id,version,editable,onChanged}:{kind:'chemical'|'machine';id:number;version:string|number|null|undefined;editable:boolean;onChanged:(version:string|number|null)=>void}) {
  const {t}=useLang(); const toast=useToast(); const input=useRef<HTMLInputElement>(null); const [busy,setBusy]=useState(false); const [confirm,setConfirm]=useState(false);
  const url=version?`/api/${kind==='chemical'?'chemicals':'machines'}/${id}/photo?v=${encodeURIComponent(String(version))}`:null;
  const choose=async(file?:File)=>{
    if(!file)return;
    if(file.size>10*1024*1024 || !/\.(jpe?g|png)$/i.test(file.name)) {toast.error(t('photos.failed'),t('photos.help'));if(input.current) input.current.value='';return;}
    setBusy(true); try {
      const form=new FormData();form.append('file',file);
      const res=await fetch(kind==='chemical'?`/api/chemicals/${id}/photo`:`/api/machines/${id}/photo/upload`,{method:'POST',body:form});
      const data=await res.json().catch(()=>({}));if(!res.ok)throw new Error(data.error || t('photos.failed'));
      onChanged(kind==='chemical'?data.photo_version:data.document_id);toast.success(t('photos.done'));
    } catch(e:any){toast.error(t('photos.failed'),String(e?.message??''));}
    finally{setBusy(false);if(input.current)input.current.value='';}
  };
  const remove=async()=>{setBusy(true);try{const res=await fetch(`/api/chemicals/${id}/photo`,{method:'DELETE'});const data=await res.json().catch(()=>({}));if(!res.ok)throw new Error(data.error||t('photos.failed'));onChanged(null);setConfirm(false);toast.success(t('photos.deleted'));}catch(e:any){toast.error(t('photos.failed'),String(e?.message??''));}finally{setBusy(false);}};
  return <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
    <div className="flex flex-col sm:flex-row">
      <PhotoFrame src={url} alt={t(kind==='chemical'?'photos.title_product':'photos.title_machine')} kind={kind} className="h-44 sm:h-40 sm:w-56 shrink-0" />
      <div className="p-4 flex-1 min-w-0 flex flex-col justify-center gap-2">
        <div><h3 className="text-sm font-extrabold text-slate-900">{t(kind==='chemical'?'photos.title_product':'photos.title_machine')}</h3><p className="text-xs text-slate-500 mt-1">{t('photos.help')}</p></div>
        <p className="text-xs text-slate-500 leading-relaxed">{t(kind==='machine'?'photos.machine_note':'photos.chemical_note')}</p>
        {editable && <div className="flex flex-wrap items-center gap-2 mt-1">
          <input ref={input} type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" className="hidden" onChange={e=>void choose(e.target.files?.[0])}/>
          <Button size="sm" variant="secondary" icon="camera" disabled={busy} onClick={()=>input.current?.click()}>{t(version?'photos.change':'photos.choose')}</Button>
          {kind==='chemical' && version && !confirm && <Button size="sm" variant="ghost" icon="trash" disabled={busy} onClick={()=>setConfirm(true)}>{t('photos.remove')}</Button>}
          {confirm && <><Button size="sm" variant="secondary" disabled={busy} onClick={()=>void remove()}>{t('photos.confirm')}</Button><Button size="sm" variant="ghost" disabled={busy} onClick={()=>setConfirm(false)}>{t('photos.cancel')}</Button></>}
        </div>}
      </div>
    </div>
  </div>;
}
