'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, LoaderCircle, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/auth/client';
import { verifyPlatformMfa } from '@/lib/platform/client';
import { platformMfaFormSchema, type PlatformMfaFormValues } from '@/lib/platform/schemas';

export function PlatformMfaForm() {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<PlatformMfaFormValues>({ resolver: zodResolver(platformMfaFormSchema), defaultValues: { code: '' } });
  const mutation = useMutation({
    mutationFn: verifyPlatformMfa,
    onSuccess() { router.replace('/platform'); router.refresh(); },
    onError(error) { setFormError(getApiErrorMessage(error, 'The verification code was rejected.')); },
  });

  return (
    <div>
      <span className="grid size-11 place-items-center rounded-md bg-warning-soft text-warning"><ShieldCheck className="size-6" aria-hidden="true" /></span>
      <h1 className="mt-5 text-3xl font-bold">Verify administrator access</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Enter the current 6-digit code from your authenticator app.</p>
      <Card className="mt-7">
        <CardContent className="p-5">
          <form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => { setFormError(null); mutation.mutate(values); })}>
            <div className="space-y-2">
              <Label htmlFor="platform_mfa_code">Authentication code</Label>
              <Input id="platform_mfa_code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" className="h-12 text-center font-mono text-xl" aria-invalid={Boolean(form.formState.errors.code)} {...form.register('code')} />
              {form.formState.errors.code && <p className="text-xs text-danger">{form.formState.errors.code.message}</p>}
            </div>
            {formError && <div role="alert" className="rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-xs leading-5 text-danger">{formError}</div>}
            <Button className="w-full" type="submit" disabled={mutation.isPending}>{mutation.isPending && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />} Verify and open control plane</Button>
          </form>
        </CardContent>
      </Card>
      <Button variant="link" className="mx-auto mt-5 flex" asChild><Link href="/platform/login"><ArrowLeft className="size-4" aria-hidden="true" /> Back to platform sign in</Link></Button>
    </div>
  );
}
