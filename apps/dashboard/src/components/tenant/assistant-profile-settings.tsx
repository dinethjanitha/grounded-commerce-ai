'use client';
import { useState } from 'react';
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query';
import { Bot,LoaderCircle,Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/auth/client';
import { getAssistantProfile,updateAssistantProfile,type AssistantProfile } from '@/lib/tenant/client';

export function AssistantProfileSettings({canManage}:{canManage:boolean}){
  const query=useQuery({queryKey:['assistant-profile'],queryFn:getAssistantProfile});
  if(query.isLoading)return <div className="flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle className="size-4 animate-spin"/>Loading assistant profile...</div>;
  if(query.isError||!query.data)return <p role="alert" className="text-xs text-danger">{getApiErrorMessage(query.error,'Assistant profile is unavailable.')}</p>;
  return <ProfileForm key={`${query.data.assistant_name}:${query.data.tone}:${query.data.response_length}`} initial={query.data} canManage={canManage}/>;
}
function ProfileForm({initial,canManage}:{initial:AssistantProfile;canManage:boolean}){
  const client=useQueryClient();const [value,setValue]=useState(initial);const mutation=useMutation({mutationFn:updateAssistantProfile,onSuccess:async()=>client.invalidateQueries({queryKey:['assistant-profile']})});
  const set=<K extends keyof AssistantProfile>(key:K,next:AssistantProfile[K])=>setValue({...value,[key]:next});
  return <details className="rounded-lg border bg-surface" open={false}><summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold"><Bot className="size-4"/>Assistant profile</summary><div className="grid gap-4 border-t p-4 md:grid-cols-2">
    <Field label="Assistant name"><input value={value.assistant_name} disabled={!canManage} maxLength={80} onChange={e=>set('assistant_name',e.target.value)} className="h-9 w-full rounded-md border bg-surface px-3 text-sm"/></Field>
    <Field label="Company identity"><input value={value.company_identity} disabled={!canManage} maxLength={300} onChange={e=>set('company_identity',e.target.value)} className="h-9 w-full rounded-md border bg-surface px-3 text-sm"/></Field>
    <Field label="Tone"><select value={value.tone} disabled={!canManage} onChange={e=>set('tone',e.target.value as AssistantProfile['tone'])} className="h-9 w-full rounded-md border bg-surface px-2 text-sm">{['professional','friendly','warm','concise'].map(x=><option key={x}>{x}</option>)}</select></Field>
    <Field label="Response length"><select value={value.response_length} disabled={!canManage} onChange={e=>set('response_length',e.target.value as AssistantProfile['response_length'])} className="h-9 w-full rounded-md border bg-surface px-2 text-sm">{['short','balanced','detailed'].map(x=><option key={x}>{x}</option>)}</select></Field>
    <Field label="Welcome message"><input value={value.welcome_message} disabled={!canManage||!value.welcome_enabled} maxLength={500} onChange={e=>set('welcome_message',e.target.value)} className="h-9 w-full rounded-md border bg-surface px-3 text-sm"/></Field>
    <Field label="Goodbye message"><input value={value.goodbye_message} disabled={!canManage||!value.goodbye_enabled} maxLength={500} onChange={e=>set('goodbye_message',e.target.value)} className="h-9 w-full rounded-md border bg-surface px-3 text-sm"/></Field>
    <Field label="Sales objective"><select value={value.sales_objective} disabled={!canManage} onChange={e=>set('sales_objective',e.target.value as AssistantProfile['sales_objective'])} className="h-9 w-full rounded-md border bg-surface px-2 text-sm">{['assist','recommend','convert'].map(x=><option key={x}>{x}</option>)}</select></Field>
    <Field label="CTA wording"><input value={value.cta_wording} disabled={!canManage} maxLength={200} onChange={e=>set('cta_wording',e.target.value)} className="h-9 w-full rounded-md border bg-surface px-3 text-sm"/></Field>
    <Field label="Handoff wording"><input value={value.handoff_wording} disabled={!canManage} maxLength={300} onChange={e=>set('handoff_wording',e.target.value)} className="h-9 w-full rounded-md border bg-surface px-3 text-sm"/></Field>
    <Field label="Default conversation language"><select value={value.default_locale} disabled={!canManage} onChange={e=>set('default_locale',e.target.value)} className="h-9 w-full rounded-md border bg-surface px-2 text-sm"><option value="en">English</option><option value="si">Sinhala</option><option value="si-Latn">Sinhala (English letters)</option><option value="ta">Tamil</option><option value="ta-Latn">Tamil (English letters)</option></select></Field>
    <fieldset className="space-y-2"><legend className="text-xs font-medium">Supported customer languages</legend><div className="grid gap-2 sm:grid-cols-2">{([['en','English'],['si','Sinhala'],['si-Latn','Sinhala (English letters)'],['ta','Tamil'],['ta-Latn','Tamil (English letters)']] as const).map(([locale,label])=><label key={locale} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={value.supported_locales.includes(locale)} disabled={!canManage||locale===value.default_locale} onChange={e=>set('supported_locales',e.target.checked?[...new Set([...value.supported_locales,locale])]:value.supported_locales.filter(item=>item!==locale))}/>{label}</label>)}</div></fieldset>
    <div className="flex flex-wrap items-center gap-4 text-xs">{(['welcome_enabled','goodbye_enabled'] as const).map(key=><label key={key} className="flex items-center gap-2"><input type="checkbox" checked={value[key]} disabled={!canManage} onChange={e=>set(key,e.target.checked)}/>{key==='welcome_enabled'?'Welcome reply':'Goodbye reply'}</label>)}</div>
    {canManage&&<div className="flex items-center justify-end md:col-span-2"><Button size="sm" disabled={mutation.isPending} onClick={()=>mutation.mutate(value)}>{mutation.isPending?<LoaderCircle className="size-4 animate-spin"/>:<Save className="size-4"/>}Save profile</Button></div>}
    {mutation.isError&&<p role="alert" className="text-xs text-danger md:col-span-2">{getApiErrorMessage(mutation.error,'Assistant profile could not be saved.')}</p>}
  </div></details>;
}
function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="grid gap-1.5 text-xs font-medium">{label}{children}</label>}
