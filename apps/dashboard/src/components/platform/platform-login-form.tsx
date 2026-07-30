'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Eye, EyeOff, LoaderCircle, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/auth/client';
import { platformLogin } from '@/lib/platform/client';
import { platformLoginFormSchema, type PlatformLoginFormValues } from '@/lib/platform/schemas';

export function PlatformLoginForm() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<PlatformLoginFormValues>({ resolver: zodResolver(platformLoginFormSchema), defaultValues: { email: '', password: '' } });
  const mutation = useMutation({
    mutationFn: platformLogin,
    onSuccess() { setFormError(null); router.push('/platform/mfa'); },
    onError(error) { setFormError(getApiErrorMessage(error, 'Platform sign in failed.')); },
  });

  return (
    <div>
      <Badge variant="warning"><ShieldCheck className="size-3.5" aria-hidden="true" /> Superadmin access</Badge>
      <h1 className="mt-5 text-3xl font-bold">Sign in to the control plane</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Use your platform administrator credentials.</p>
      <Card className="mt-7">
        <CardContent className="p-5">
          <form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => { setFormError(null); mutation.mutate(values); })}>
            <div className="space-y-2">
              <Label htmlFor="platform_email">Administrator email</Label>
              <Input id="platform_email" type="email" autoComplete="username" placeholder="admin@example.com" aria-invalid={Boolean(form.formState.errors.email)} {...form.register('email')} />
              {form.formState.errors.email && <p className="text-xs text-danger">{form.formState.errors.email.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="platform_password">Password</Label>
              <div className="relative">
                <Input id="platform_password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" className="pr-10" aria-invalid={Boolean(form.formState.errors.password)} {...form.register('password')} />
                <button type="button" onClick={() => setShowPassword((visible) => !visible)} className="absolute right-1 top-1 grid size-8 place-items-center rounded text-muted-foreground hover:bg-surface-muted hover:text-foreground" aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}</button>
              </div>
              {form.formState.errors.password && <p className="text-xs text-danger">{form.formState.errors.password.message}</p>}
              <div className="text-right"><Link href="/platform/forgot-password" className="text-xs font-medium text-primary hover:text-primary-hover">Forgot password?</Link></div>
            </div>
            {formError && <div role="alert" className="rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-xs leading-5 text-danger">{formError}</div>}
            <Button className="w-full" type="submit" disabled={mutation.isPending}>{mutation.isPending ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="size-4" aria-hidden="true" />} Continue with MFA</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
