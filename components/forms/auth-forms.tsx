"use client";

import Link from "next/link";
import { Alert } from "@/components/ui/misc";
import { Field, Input } from "@/components/ui/form-controls";
import { SubmitButton } from "./submit-button";
import { useActionForm } from "./use-action-form";
import {
  requestPasswordResetAction, signInAction, signInWithLinkedInAction, signUpAction, updatePasswordAction,
} from "@/app/(auth)/actions";

/** Shown only when LINKEDIN_LOGIN_ENABLED=true (the provider must also be enabled in Supabase). */
export function LinkedInButton() {
  return (
    <form action={signInWithLinkedInAction} className="space-y-3">
      <button type="submit" className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-input bg-card text-sm font-medium hover:bg-muted">
        <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden fill="#0A66C2"><path d="M20.45 20.45h-3.56v-5.57c0-1.33-.03-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z" /></svg>
        Continue with LinkedIn
      </button>
      <p className="text-center text-xs text-muted-foreground">or use email</p>
    </form>
  );
}

export function SignInForm({ next, callbackError, linkedin = false, linkedinError = false }: { next?: string; callbackError?: boolean; linkedin?: boolean; linkedinError?: boolean }) {
  const { state, formAction, pending } = useActionForm(signInAction);
  return (
    <div className="space-y-4">
    {linkedin ? <LinkedInButton /> : null}
    {linkedinError ? <Alert tone="error">LinkedIn sign-in isn’t available right now. Use your email instead.</Alert> : null}
    <form action={formAction} className="space-y-4" noValidate>
      {callbackError ? <Alert tone="error">That confirmation link is invalid or has expired. Try signing in or request a new link.</Alert> : null}
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <input type="hidden" name="next" value={next ?? ""} />
      <Field id="email" label="Email" errors={state.fieldErrors?.email} required>
        <Input id="email" name="email" type="email" autoComplete="email" required aria-invalid={!!state.fieldErrors?.email} />
      </Field>
      <Field id="password" label="Password" errors={state.fieldErrors?.password} required>
        <Input id="password" name="password" type="password" autoComplete="current-password" required aria-invalid={!!state.fieldErrors?.password} />
      </Field>
      <SubmitButton pending={pending} pendingText="Signing in…" className="w-full">Sign in</SubmitButton>
      <p className="flex justify-between text-sm">
        <Link href="/forgot-password" className="text-primary hover:underline">Forgot password?</Link>
        <Link href="/signup" className="text-primary hover:underline">Create an account</Link>
      </p>
    </form>
    </div>
  );
}

export function SignUpForm({ linkedin = false }: { linkedin?: boolean }) {
  const { state, formAction, pending } = useActionForm(signUpAction);
  return (
    <div className="space-y-4">
    {linkedin ? <LinkedInButton /> : null}
    <form action={formAction} className="space-y-4" noValidate>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.ok ? <Alert tone="success">{state.message}</Alert> : null}
      <Field id="full_name" label="Full name" errors={state.fieldErrors?.full_name} required>
        <Input id="full_name" name="full_name" autoComplete="name" required aria-invalid={!!state.fieldErrors?.full_name} />
      </Field>
      <Field id="email" label="Email" errors={state.fieldErrors?.email} required>
        <Input id="email" name="email" type="email" autoComplete="email" required aria-invalid={!!state.fieldErrors?.email} />
      </Field>
      <Field id="password" label="Password" hint="At least 8 characters." errors={state.fieldErrors?.password} required>
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} aria-invalid={!!state.fieldErrors?.password} />
      </Field>
      <SubmitButton pending={pending} pendingText="Creating account…" className="w-full">Create account</SubmitButton>
      <p className="text-center text-sm text-muted-foreground">
        Already have an account? <Link href="/login" className="text-primary hover:underline">Sign in</Link>
      </p>
    </form>
    </div>
  );
}

export function ForgotPasswordForm() {
  const { state, formAction, pending } = useActionForm(requestPasswordResetAction);
  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.ok ? <Alert tone="success">{state.message}</Alert> : null}
      <Field id="email" label="Email" errors={state.fieldErrors?.email} required>
        <Input id="email" name="email" type="email" autoComplete="email" required aria-invalid={!!state.fieldErrors?.email} />
      </Field>
      <SubmitButton pending={pending} pendingText="Sending…" className="w-full">Send reset link</SubmitButton>
      <p className="text-center text-sm"><Link href="/login" className="text-primary hover:underline">Back to sign in</Link></p>
    </form>
  );
}

export function ResetPasswordForm() {
  const { state, formAction, pending } = useActionForm(updatePasswordAction);
  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <Field id="password" label="New password" hint="At least 8 characters." errors={state.fieldErrors?.password} required>
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} />
      </Field>
      <Field id="confirm" label="Confirm new password" errors={state.fieldErrors?.confirm} required>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
      </Field>
      <SubmitButton pending={pending} pendingText="Updating…" className="w-full">Update password</SubmitButton>
    </form>
  );
}
