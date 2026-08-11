'use client';
import { useState } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { Check,Clipboard,Code2,LoaderCircle,Plus,RefreshCw,Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card,CardContent,CardDescription,CardHeader,CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { getApiErrorMessage } from '@/lib/auth/client';
import { createWidgetInstallation,getWidgetInstallations,revokeWidgetInstallation,rotateWidgetInstallation,updateWidgetInstallation } from '@/lib/tenant/client';

const widgetSrc=process.env.NEXT_PUBLIC_WIDGET_SCRIPT_URL||'https://widget.example.com/widget.js';
export function WidgetInstallationWorkspace({canManage}:{canManage:boolean}){
 const qc=useQueryClient(),query=useQuery({queryKey:['widget-installations'],queryFn:getWidgetInstallations});
 const[label,setLabel]=useState('Website'),[origin,setOrigin]=useState(''),[revealed,setRevealed]=useState<Record<string,string>>({});
 const refresh=()=>qc.invalidateQueries({queryKey:['widget-installations']});
 const create=useMutation({mutationFn:()=>createWidgetInstallation({label,allowed_origins:[origin]}),onSuccess:r=>{setRevealed(v=>({...v,[r.installation.id]:r.publishable_key}));setOrigin('');refresh();toast.success('Widget installation created.');},onError:e=>toast.error(getApiErrorMessage(e,'Installation could not be created.'))});
 const action=useMutation({mutationFn:async(v:{kind:'toggle'|'rotate'|'revoke';id:string;enabled?:boolean})=>v.kind==='toggle'?updateWidgetInstallation(v.id,{enabled:v.enabled}):v.kind==='rotate'?rotateWidgetInstallation(v.id):revokeWidgetInstallation(v.id),onSuccess:(r,v)=>{if(v.kind==='rotate'&&'publishable_key'in r)setRevealed(keys=>({...keys,[v.id]:r.publishable_key}));refresh();toast.success(v.kind==='rotate'?'Publishable key rotated.':v.kind==='revoke'?'Installation revoked.':'Installation updated.');},onError:e=>toast.error(getApiErrorMessage(e,'Installation could not be updated.'))});
 const copy=async(text:string)=>{await navigator.clipboard.writeText(text);toast.success('Copied to clipboard.');};
 return <Card><CardHeader className="border-b"><div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-md bg-primary-soft text-primary"><Code2 className="size-4" aria-hidden="true"/></span><div><CardTitle>Website widget installations</CardTitle><CardDescription>Publishable keys are restricted to exact website origins.</CardDescription></div></div></CardHeader><CardContent className="space-y-4 pt-5">
  {canManage&&<div className="grid gap-2 sm:grid-cols-[minmax(8rem,.5fr)_minmax(14rem,1fr)_auto]"><Input aria-label="Installation label" value={label} maxLength={120} onChange={e=>setLabel(e.target.value)}/><Input aria-label="Allowed website origin" placeholder="https://shop.example.com" value={origin} onChange={e=>setOrigin(e.target.value)}/><Button onClick={()=>create.mutate()} disabled={create.isPending||!label.trim()||!origin.trim()}>{create.isPending?<LoaderCircle className="size-4 animate-spin"/>:<Plus className="size-4"/>}Add</Button></div>}
  {query.isLoading&&<p className="text-sm text-muted-foreground">Loading installations...</p>}{query.isError&&<p className="text-sm text-danger">Installations could not be loaded.</p>}
  {query.data?.map(item=>{const key=revealed[item.id],snippet=key?`<script async src="${widgetSrc}" data-widget-key="${key}"></script>`:'';return <div key={item.id} className="space-y-3 rounded-md border p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><div className="flex items-center gap-2"><p className="text-sm font-semibold">{item.label}</p><Badge variant={item.revoked_at?'danger':item.enabled?'success':'neutral'}>{item.revoked_at?'Revoked':item.enabled?'Enabled':'Disabled'}</Badge></div><p className="mt-1 font-mono text-xs text-muted-foreground">{item.public_key_prefix}...</p></div>{canManage&&!item.revoked_at&&<div className="flex gap-2"><Button size="sm" variant="outline" onClick={()=>action.mutate({kind:'toggle',id:item.id,enabled:!item.enabled})}>{item.enabled?'Disable':'Enable'}</Button><Button size="icon" variant="outline" title="Rotate key" aria-label="Rotate publishable key" onClick={()=>action.mutate({kind:'rotate',id:item.id})}><RefreshCw className="size-4"/></Button><Button size="icon" variant="destructive" title="Revoke installation" aria-label="Revoke installation" onClick={()=>action.mutate({kind:'revoke',id:item.id})}><Trash2 className="size-4"/></Button></div>}</div><div className="flex flex-wrap gap-1">{item.allowed_origins.map(value=><Badge key={value} variant="outline">{value}</Badge>)}</div>{key&&<div className="flex items-start gap-2 rounded-md bg-surface-muted p-3"><code className="min-w-0 flex-1 overflow-wrap-anywhere text-xs">{snippet}</code><Button size="icon" variant="ghost" aria-label="Copy embed snippet" onClick={()=>copy(snippet)}><Clipboard className="size-4"/></Button></div>}{key&&<p className="flex items-center gap-1 text-xs text-success"><Check className="size-3"/>This full key is shown only now.</p>}</div>})}
  {query.data?.length===0&&<p className="text-sm text-muted-foreground">No widget installations.</p>}
 </CardContent></Card>;
}
