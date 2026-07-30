'use client';

import type { Route } from 'next';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, CheckCircle2, KeyRound, LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/auth/client';
import { requestPlatformPasswordReset } from '@/lib/platform/client';
import { platformPasswordRecoveryRequestSchema, type PlatformPasswordRecoveryRequestValues } from '@/lib/platform/schemas';

export function PlatformPasswordRecoveryForm() {
  const [result, setResult] = useState<{ email: string; resetToken?: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<PlatformPasswordRecoveryRequestValues>({ resolver: zodResolver(platformPasswordRecoveryRequestSchema), defaultValues: { email: '' } });
  const mutation = useMutation({
    mutationFn: requestPlatformPasswordReset,
    onSuccess(response, values) { setFormError(null); setResult({ email: values.email, resetToken: response.reset_token }); },
    onError(error) { setFormError(getApiErrorMessage(error, 'The recovery request could not be completed.')); },
  });

  if (result) {
    const localResetRoute = result.resetToken ? `/platform/reset-password?token=${encodeURIComponent(result.resetToken)}` as Route : null;
    return <div><span className="grid size-11 place-items-center rounded-lg bg-success-soft text-success"><CheckCircle2 className="size-6" aria-hidden="true" /></span><h1 className="mt-5 text-3xl font-bold">Check your email</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">If an active platform account exists for <strong className="text-foreground">{result.email}</strong>, a one-hour reset link has been issued.</p><Card className="mt-7"><CardContent className="space-y-3 p-5">{localResetRoute && <Button className="w-full" asChild><Link href={localResetRoute}>Open local reset link <ArrowRight className="size-4" aria-hidden="true" /></Link></Button>}<Button variant="outline" className="w-full" asChild><Link href="/platform/login">Return to sign in</Link></Button></CardContent></Card></div>;
  }

  return <div><span className="grid size-11 place-items-center rounded-lg bg-primary-soft text-primary"><KeyRound className="size-6" aria-hidden="true" /></span><h1 className="mt-5 text-3xl font-bold">Recover platform access</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">A secure, time-limited reset link will be sent to your administrator email.</p><Card className="mt-7"><CardContent className="p-5"><form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => { setFormError(null); mutation.mutate(values); })}><div className="space-y-2"><Label htmlFor="platform_recovery_email">Administrator email</Label><Input id="platform_recovery_email" type="email" autoComplete="email" placeholder="admin@example.com" aria-invalid={Boolean(form.formState.errors.email)} {...form.register('email')} />{form.formState.errors.email && <p className="text-xs text-danger">{form.formState.errors.email.message}</p>}</div>{formError && <p role="alert" className="rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-xs text-danger">{formError}</p>}<Button className="w-full" type="submit" disabled={mutation.isPending}>{mutation.isPending && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />} Send reset link</Button></form></CardContent></Card><Button variant="link" className="mx-auto mt-5 flex" asChild><Link href="/platform/login"><ArrowLeft className="size-4" aria-hidden="true" /> Back to sign in</Link></Button></div>;
}
