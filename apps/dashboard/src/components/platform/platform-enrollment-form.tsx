'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Copy, KeyRound, LoaderCircle, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/auth/client';
import {
  acceptPlatformInvitation, completePlatformMfaRecovery, getPlatformInvitation,
  getPlatformMfaRecovery,
} from '@/lib/platform/client';
import {
  platformActivationSchema, platformMfaRecoverySchema,
  type PlatformActivationValues, type PlatformMfaRecoveryValues,
} from '@/lib/platform/schemas';

export function PlatformEnrollmentForm({ token, mode }: { token: string; mode: 'activation' | 'mfa-recovery' }) {
  const [complete, setComplete] = useState(false);
  const contextQuery = useQuery({
    queryKey: ['platform-enrollment', mode, token],
    queryFn: () => mode === 'activation' ? getPlatformInvitation(token) : getPlatformMfaRecovery(token),
    enabled: Boolean(token), retry: false,
  });
  const activationForm = useForm<PlatformActivationValues>({ resolver: zodResolver(platformActivationSchema), defaultValues: { password: '', confirm_password: '', code: '' } });
  const recoveryForm = useForm<PlatformMfaRecoveryValues>({ resolver: zodResolver(platformMfaRecoverySchema), defaultValues: { code: '' } });
  const mutation = useMutation({
    mutationFn: (values: PlatformActivationValues | PlatformMfaRecoveryValues) => mode === 'activation'
      ? acceptPlatformInvitation(token, values as PlatformActivationValues)
      : completePlatformMfaRecovery(token, values as PlatformMfaRecoveryValues),
    onSuccess() { setComplete(true); },
    onError(error) { toast.error(getApiErrorMessage(error, mode === 'activation' ? 'Account activation failed.' : 'MFA recovery failed.')); },
  });

  if (!token) return <Unavailable message="This secure enrollment link is missing its token." />;
  if (contextQuery.isLoading) return <div className="h-96 animate-pulse rounded-lg bg-surface-muted" />;
  if (contextQuery.isError || !contextQuery.data) return <Unavailable message={getApiErrorMessage(contextQuery.error, 'This link is invalid, expired, or already used.')} />;
  if (complete) return <div><span className="grid size-11 place-items-center rounded-lg bg-success-soft text-success"><CheckCircle2 className="size-6" /></span><h1 className="mt-5 text-3xl font-bold">{mode === 'activation' ? 'Account activated' : 'Authenticator updated'}</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Your platform identity is ready. Sign in with your password and current authenticator code.</p><Button className="mt-7 w-full" asChild><Link href="/platform/login">Continue to platform sign in <ArrowRight className="size-4" /></Link></Button></div>;

  const context = contextQuery.data;
  return <div><Badge variant="default"><ShieldCheck className="size-3.5" /> {mode === 'activation' ? 'Platform enrollment' : 'MFA recovery'}</Badge><h1 className="mt-5 text-3xl font-bold">{mode === 'activation' ? 'Secure your platform account' : 'Enroll a new authenticator'}</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">{context.full_name} · {context.email}</p>
    <Card className="mt-7"><CardContent className="space-y-5 p-5">
      <div className="flex flex-col items-center gap-4 border-b pb-5 sm:flex-row sm:items-start"><div className="grid size-44 shrink-0 place-items-center rounded-md bg-white p-3"><QRCodeSVG value={context.otpauth_url} size={152} level="M" /></div><div className="min-w-0"><p className="text-xs font-semibold">Authenticator setup</p><p className="mt-1 text-xs leading-5 text-muted-foreground">Scan this code in your authenticator, then enter the generated 6-digit code.</p><div className="mt-3 flex items-center gap-1"><code className="min-w-0 flex-1 break-all rounded-md bg-surface-muted px-2 py-2 text-[0.6875rem]">{context.mfa_secret}</code><Button size="icon-sm" variant="ghost" title="Copy MFA secret" aria-label="Copy MFA secret" onClick={async () => { await navigator.clipboard.writeText(context.mfa_secret); toast.success('MFA secret copied.'); }}><Copy className="size-4" /></Button></div></div></div>
      {mode === 'activation' ? <form className="space-y-4" noValidate onSubmit={activationForm.handleSubmit((values) => mutation.mutate(values))}><Field label="Password" htmlFor="platform_activation_password" error={activationForm.formState.errors.password?.message}><Input id="platform_activation_password" type="password" autoComplete="new-password" {...activationForm.register('password')} /></Field><Field label="Confirm password" htmlFor="platform_activation_confirm" error={activationForm.formState.errors.confirm_password?.message}><Input id="platform_activation_confirm" type="password" autoComplete="new-password" {...activationForm.register('confirm_password')} /></Field><Field label="Authenticator code" htmlFor="platform_activation_code" error={activationForm.formState.errors.code?.message}><Input id="platform_activation_code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} {...activationForm.register('code')} /></Field><Submit pending={mutation.isPending} label="Activate platform account" /></form> : <form className="space-y-4" noValidate onSubmit={recoveryForm.handleSubmit((values) => mutation.mutate(values))}><Field label="Authenticator code" htmlFor="platform_recovery_code" error={recoveryForm.formState.errors.code?.message}><Input id="platform_recovery_code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} {...recoveryForm.register('code')} /></Field><Submit pending={mutation.isPending} label="Complete MFA recovery" /></form>}
    </CardContent></Card>
  </div>;
}

function Submit({ pending, label }: { pending: boolean; label: string }) { return <Button className="w-full" type="submit" disabled={pending}>{pending ? <LoaderCircle className="size-4 animate-spin" /> : <KeyRound className="size-4" />}{label}</Button>; }
function Field({ label, htmlFor, error, children }: { label: string; htmlFor: string; error?: string; children: React.ReactNode }) { return <div className="space-y-2"><Label htmlFor={htmlFor}>{label}</Label>{children}{error && <p className="text-xs text-danger">{error}</p>}</div>; }
function Unavailable({ message }: { message: string }) { return <div><span className="grid size-11 place-items-center rounded-lg bg-danger-soft text-danger"><KeyRound className="size-6" /></span><h1 className="mt-5 text-3xl font-bold">Enrollment unavailable</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">{message}</p><Button className="mt-7 w-full" variant="outline" asChild><Link href="/platform/login">Return to platform sign in</Link></Button></div>; }
