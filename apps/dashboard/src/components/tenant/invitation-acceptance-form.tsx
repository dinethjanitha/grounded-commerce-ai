'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/auth/client';
import { acceptTenantInvitation } from '@/lib/tenant/client';
import { invitationAcceptanceSchema, type InvitationAcceptanceValues } from '@/lib/tenant/schemas';

export function InvitationAcceptanceForm({ token }: { token: string }) {
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<InvitationAcceptanceValues>({ resolver: zodResolver(invitationAcceptanceSchema), defaultValues: { full_name: '', password: '', confirm_password: '' } });
  const mutation = useMutation({ mutationFn: (values: InvitationAcceptanceValues) => acceptTenantInvitation(token, values), onSuccess() { setError(null); setAccepted(true); }, onError(value) { setError(getApiErrorMessage(value, 'This invitation is invalid, expired, or already used.')); } });

  if (accepted) return <div><span className="grid size-11 place-items-center rounded-lg bg-success-soft text-success"><CheckCircle2 className="size-6" aria-hidden="true" /></span><h1 className="mt-5 text-3xl font-bold">You are on the team</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Your workspace account is ready. Sign in to continue.</p><Button className="mt-7 w-full" asChild><Link href="/login">Continue to sign in <ArrowRight className="size-4" aria-hidden="true" /></Link></Button></div>;
  if (!token) return <ErrorState message="This invitation link is missing its secure token." />;

  return <div><Badge variant="default"><MailCheck className="size-3.5" aria-hidden="true" /> Workspace invitation</Badge><h1 className="mt-5 text-3xl font-bold">Join your company workspace</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Create your account to accept this invitation.</p><Card className="mt-7"><CardContent className="p-5"><form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => { setError(null); mutation.mutate(values); })}><Field label="Full name" htmlFor="invite_full_name" error={form.formState.errors.full_name?.message}><Input id="invite_full_name" autoComplete="name" {...form.register('full_name')} /></Field><Field label="Password" htmlFor="invite_password" error={form.formState.errors.password?.message}><Input id="invite_password" type="password" autoComplete="new-password" {...form.register('password')} /></Field><Field label="Confirm password" htmlFor="invite_confirm_password" error={form.formState.errors.confirm_password?.message}><Input id="invite_confirm_password" type="password" autoComplete="new-password" {...form.register('confirm_password')} /></Field>{error && <p role="alert" className="rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-xs leading-5 text-danger">{error}</p>}<Button className="w-full" type="submit" disabled={mutation.isPending}>{mutation.isPending && <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />}Accept invitation <ArrowRight className="size-4" aria-hidden="true" /></Button></form></CardContent></Card></div>;
}

function Field({ label, htmlFor, error, children }: { label: string; htmlFor: string; error?: string; children: React.ReactNode }) { return <div className="space-y-2"><Label htmlFor={htmlFor}>{label}</Label>{children}{error && <p className="text-xs text-danger">{error}</p>}</div>; }
function ErrorState({ message }: { message: string }) { return <div><span className="grid size-11 place-items-center rounded-lg bg-danger-soft text-danger">!</span><h1 className="mt-5 text-3xl font-bold">Invitation unavailable</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">{message}</p><Button className="mt-7 w-full" variant="outline" asChild><Link href="/login">Return to sign in</Link></Button></div>; }
