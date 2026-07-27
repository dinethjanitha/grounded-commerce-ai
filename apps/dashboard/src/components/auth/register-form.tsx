'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Building2, CheckCircle2, LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage, register } from '@/lib/auth/client';
import { registerFormSchema, type RegisterFormValues } from '@/lib/auth/schemas';

export function RegisterForm() {
  const [formError, setFormError] = useState<string | null>(null);
  const [registered, setRegistered] = useState<{ email: string; verificationToken?: string } | null>(null);
  const form = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: { company_name: '', domain: '', vertical: 'ecommerce', full_name: '', email: '', password: '', confirm_password: '' },
  });
  const mutation = useMutation({
    mutationFn: register,
    onSuccess(result, values) {
      setFormError(null);
      setRegistered({ email: values.email, verificationToken: result.email_verification.verification_token });
    },
    onError(error) { setFormError(getApiErrorMessage(error, 'Company registration failed. Please review your details.')); },
  });

  if (registered) {
    return (
      <div>
        <span className="grid size-11 place-items-center rounded-lg bg-success-soft text-success"><CheckCircle2 className="size-6" aria-hidden="true" /></span>
        <h1 className="mt-5 text-3xl font-bold">Check your email</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">We created your company workspace and sent a verification link to <strong className="text-foreground">{registered.email}</strong>.</p>
        <Card className="mt-7"><CardContent className="space-y-3 p-5"><p className="text-xs leading-5 text-muted-foreground">Verify your email before accessing protected company features.</p>{registered.verificationToken && <Button className="w-full" asChild><Link href={`/verify-email?token=${encodeURIComponent(registered.verificationToken)}`}>Verify local account <ArrowRight className="size-4" aria-hidden="true" /></Link></Button>}<Button className="w-full" variant="outline" asChild><Link href="/login">Return to sign in</Link></Button></CardContent></Card>
      </div>
    );
  }

  return (
    <div>
      <Badge variant="default"><Building2 className="size-3.5" aria-hidden="true" /> Create workspace</Badge>
      <h1 className="mt-5 text-3xl font-bold">Start your company account</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Set up the owner account and tenant identity.</p>

      <Card className="mt-7">
        <CardContent className="p-5">
          <form className="space-y-4" noValidate onSubmit={form.handleSubmit((values) => { setFormError(null); mutation.mutate(values); })}>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Company name" error={form.formState.errors.company_name?.message}><Input id="company_name" autoComplete="organization" placeholder="Acme Retail" aria-invalid={Boolean(form.formState.errors.company_name)} {...form.register('company_name')} /></FormField>
              <FormField label="Company domain" error={form.formState.errors.domain?.message}><Input id="domain" autoComplete="url" placeholder="acme.example" aria-invalid={Boolean(form.formState.errors.domain)} {...form.register('domain')} /></FormField>
            </div>
            <FormField label="Business type" error={form.formState.errors.vertical?.message}>
              <select id="vertical" className="h-10 w-full rounded-md border border-border-strong bg-surface px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-ring/25" {...form.register('vertical')}><option value="ecommerce">E-commerce</option><option value="hospitality">Hospitality</option><option value="services">Services</option></select>
            </FormField>
            <FormField label="Your full name" error={form.formState.errors.full_name?.message}><Input id="full_name" autoComplete="name" placeholder="Alex Morgan" aria-invalid={Boolean(form.formState.errors.full_name)} {...form.register('full_name')} /></FormField>
            <FormField label="Work email" error={form.formState.errors.email?.message}><Input id="register_email" type="email" autoComplete="email" placeholder="alex@acme.example" aria-invalid={Boolean(form.formState.errors.email)} {...form.register('email')} /></FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Password" error={form.formState.errors.password?.message}><Input id="register_password" type="password" autoComplete="new-password" placeholder="12+ characters" aria-invalid={Boolean(form.formState.errors.password)} {...form.register('password')} /></FormField>
              <FormField label="Confirm password" error={form.formState.errors.confirm_password?.message}><Input id="confirm_password" type="password" autoComplete="new-password" placeholder="Repeat password" aria-invalid={Boolean(form.formState.errors.confirm_password)} {...form.register('confirm_password')} /></FormField>
            </div>
            {formError && <div role="alert" className="rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-xs leading-5 text-danger">{formError}</div>}
            <Button className="w-full" type="submit" disabled={mutation.isPending}>{mutation.isPending ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="size-4" aria-hidden="true" />} Create company account</Button>
          </form>
        </CardContent>
      </Card>
      <p className="mt-5 text-center text-xs text-muted-foreground">Already have an account? <Link href="/login" className="font-semibold text-primary hover:text-primary-hover">Sign in</Link></p>
    </div>
  );
}

function FormField({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return <div className="space-y-2"><Label>{label}</Label>{children}{error && <p className="text-xs leading-5 text-danger">{error}</p>}</div>;
}
