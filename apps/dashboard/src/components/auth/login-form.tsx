'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Eye, EyeOff, LoaderCircle, LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { GoogleSignIn } from '@/components/auth/google-sign-in';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage, login, loginWithGoogle } from '@/lib/auth/client';
import { loginFormSchema, type LoginFormValues } from '@/lib/auth/schemas';

export function LoginForm() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<LoginFormValues>({ resolver: zodResolver(loginFormSchema), defaultValues: { email: '', password: '' } });

  const loginMutation = useMutation({
    mutationFn: login,
    onSuccess(result) {
      setFormError(null);
      if ('mfa_required' in result) {
        router.push('/mfa');
        return;
      }
      router.replace('/dashboard');
      router.refresh();
    },
    onError(error) { setFormError(getApiErrorMessage(error, 'Sign in failed. Check your details and try again.')); },
  });

  const googleMutation = useMutation({
    mutationFn: loginWithGoogle,
    onSuccess() { setFormError(null); router.replace('/dashboard'); router.refresh(); },
    onError(error) { setFormError(getApiErrorMessage(error, 'Google sign-in failed. Please try again.')); },
  });

  const pending = loginMutation.isPending || googleMutation.isPending;

  return (
    <div className="mx-auto max-w-sm">
      <Badge variant="success"><LockKeyhole className="size-3.5" aria-hidden="true" /> Secure sign in</Badge>
      <h1 className="mt-5 text-3xl font-bold">Welcome back</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Enter your company account details to continue.</p>

      <Card className="mt-7">
        <CardContent className="p-5">
          <form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => { setFormError(null); loginMutation.mutate(values); })}>
            <div className="space-y-2">
              <Label htmlFor="email">Work email</Label>
              <Input id="email" type="email" placeholder="name@company.com" autoComplete="email" aria-invalid={Boolean(form.formState.errors.email)} {...form.register('email')} />
              {form.formState.errors.email && <p className="text-xs text-danger">{form.formState.errors.email.message}</p>}
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-4"><Label htmlFor="password">Password</Label><Link href="/forgot-password" className="text-xs font-medium text-primary hover:text-primary-hover">Forgot password?</Link></div>
              <div className="relative">
                <Input id="password" type={showPassword ? 'text' : 'password'} placeholder="Enter your password" autoComplete="current-password" className="pr-10" aria-invalid={Boolean(form.formState.errors.password)} {...form.register('password')} />
                <button type="button" onClick={() => setShowPassword((visible) => !visible)} className="absolute right-1 top-1 grid size-8 place-items-center rounded text-muted-foreground hover:bg-surface-muted hover:text-foreground" aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}</button>
              </div>
              {form.formState.errors.password && <p className="text-xs text-danger">{form.formState.errors.password.message}</p>}
            </div>

            {formError && <div role="alert" className="rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-xs leading-5 text-danger">{formError}</div>}

            <Button className="w-full" type="submit" disabled={pending}>{loginMutation.isPending ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="size-4" aria-hidden="true" />} Sign in</Button>
          </form>

          <div className="my-4 flex items-center gap-3"><span className="h-px flex-1 bg-border" /><span className="text-[0.625rem] font-semibold uppercase text-muted-foreground">or</span><span className="h-px flex-1 bg-border" /></div>
          <GoogleSignIn disabled={pending} onCredential={(credential) => { setFormError(null); googleMutation.mutate(credential); }} onError={() => setFormError('Google sign-in could not be started. Please try again.')} />
        </CardContent>
      </Card>

      <p className="mt-5 text-center text-xs text-muted-foreground">New to the platform? <Link href="/register" className="font-semibold text-primary hover:text-primary-hover">Create a company account</Link></p>
      <p className="mt-7 text-center text-[0.625rem] leading-5 text-muted-foreground">By continuing, you agree to the Terms of Service and Privacy Policy.</p>
    </div>
  );
}
