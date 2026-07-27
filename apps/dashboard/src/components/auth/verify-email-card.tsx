'use client';

import type { Route } from 'next';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, LoaderCircle, MailCheck, MailWarning } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage, resendEmailVerification, verifyEmail } from '@/lib/auth/client';
import { emailRequestFormSchema, type EmailRequestFormValues } from '@/lib/auth/schemas';

export function VerifyEmailCard({ token }: { token?: string }) {
  const [verified, setVerified] = useState(false);
  const [localToken, setLocalToken] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const form = useForm<EmailRequestFormValues>({ resolver: zodResolver(emailRequestFormSchema), defaultValues: { email: '' } });
  const verifyMutation = useMutation({ mutationFn: verifyEmail, onSuccess() { setVerified(true); setMessage(null); }, onError(error) { setMessage(getApiErrorMessage(error, 'The verification link is invalid or expired.')); } });
  const resendMutation = useMutation({ mutationFn: resendEmailVerification, onSuccess(result) { setMessage('If this account needs verification, a new link has been issued.'); setLocalToken(result.verification_token ?? null); }, onError(error) { setMessage(getApiErrorMessage(error, 'A new verification link could not be requested.')); } });

  if (verified) return <div className="mx-auto max-w-sm"><span className="grid size-11 place-items-center rounded-lg bg-success-soft text-success"><CheckCircle2 className="size-6" aria-hidden="true" /></span><h1 className="mt-5 text-3xl font-bold">Email verified</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Your account can now access protected company features.</p><Button className="mt-7 w-full" asChild><Link href="/login">Continue to sign in</Link></Button></div>;

  const localRoute = localToken ? `/verify-email?token=${encodeURIComponent(localToken)}` as Route : null;
  return <div className="mx-auto max-w-sm"><span className="grid size-11 place-items-center rounded-lg bg-primary-soft text-primary">{token ? <MailCheck className="size-6" aria-hidden="true" /> : <MailWarning className="size-6" aria-hidden="true" />}</span><h1 className="mt-5 text-3xl font-bold">Verify your email</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Confirm email ownership to unlock protected company features.</p><Card className="mt-7"><CardContent className="p-5">{token ? <Button className="w-full" onClick={() => verifyMutation.mutate(token)} disabled={verifyMutation.isPending}>{verifyMutation.isPending && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />} Confirm email address</Button> : <form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => resendMutation.mutate(values))}><div className="space-y-2"><Label htmlFor="verification_email">Work email</Label><Input id="verification_email" type="email" autoComplete="email" {...form.register('email')} />{form.formState.errors.email && <p className="text-xs text-danger">{form.formState.errors.email.message}</p>}</div><Button className="w-full" type="submit" disabled={resendMutation.isPending}>{resendMutation.isPending && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />} Send a new link</Button></form>}{message && <p role="status" className="mt-4 rounded-md border bg-surface-subtle p-3 text-xs leading-5 text-muted-foreground">{message}</p>}{localRoute && <Button variant="outline" className="mt-3 w-full" asChild><Link href={localRoute}>Open local verification link</Link></Button>}</CardContent></Card><Button variant="link" className="mx-auto mt-5 flex" asChild><Link href="/login">Return to sign in</Link></Button></div>;
}
