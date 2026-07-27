'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, KeyRound, LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm, type UseFormRegisterReturn } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage, resetPassword } from '@/lib/auth/client';
import { resetPasswordFormSchema, type ResetPasswordFormValues } from '@/lib/auth/schemas';

export function ResetPasswordForm({ token }: { token?: string }) {
  const [complete, setComplete] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ResetPasswordFormValues>({ resolver: zodResolver(resetPasswordFormSchema), defaultValues: { password: '', confirm_password: '' } });
  const mutation = useMutation({
    mutationFn: (values: ResetPasswordFormValues) => {
      if (!token) throw new Error('Missing reset token.');
      return resetPassword(token, values);
    },
    onSuccess() { setComplete(true); setFormError(null); },
    onError(error) { setFormError(token ? getApiErrorMessage(error, 'The reset link is invalid or expired.') : 'The reset link is missing or invalid.'); },
  });

  if (complete) return <div className="mx-auto max-w-sm"><span className="grid size-11 place-items-center rounded-lg bg-success-soft text-success"><CheckCircle2 className="size-6" aria-hidden="true" /></span><h1 className="mt-5 text-3xl font-bold">Password updated</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">All previous sessions were revoked. Sign in again with your new password.</p><Button className="mt-7 w-full" asChild><Link href="/login">Continue to sign in</Link></Button></div>;

  return <div className="mx-auto max-w-sm"><span className="grid size-11 place-items-center rounded-lg bg-primary-soft text-primary"><KeyRound className="size-6" aria-hidden="true" /></span><h1 className="mt-5 text-3xl font-bold">Set a new password</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Use at least 12 characters with a letter and a number.</p><Card className="mt-7"><CardContent className="p-5"><form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => { setFormError(null); mutation.mutate(values); })}><PasswordField id="new_password" label="New password" error={form.formState.errors.password?.message} registration={form.register('password')} /><PasswordField id="confirm_new_password" label="Confirm password" error={form.formState.errors.confirm_password?.message} registration={form.register('confirm_password')} />{formError && <div role="alert" className="rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-xs text-danger">{formError}</div>}<Button className="w-full" type="submit" disabled={mutation.isPending || !token}>{mutation.isPending && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />} Update password</Button></form></CardContent></Card></div>;
}

function PasswordField({ id, label, error, registration }: { id: string; label: string; error?: string; registration: UseFormRegisterReturn }) {
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label><Input id={id} type="password" autoComplete="new-password" aria-invalid={Boolean(error)} {...registration} />{error && <p className="text-xs text-danger">{error}</p>}</div>;
}
