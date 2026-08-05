'use client'

import { useActionState } from 'react'
import { defaultValueOf } from '@/lib/form-values'
import { signUp } from '../actions'

export default function SignUpPage() {
  const [state, formAction, pending] = useActionState(signUp, null)
  // React resets the form on every submission; without these, a failed
  // sign-up clears the name, email, and invite code too. The password is
  // deliberately not echoed back — submittedValues drops it.
  const dv = (name: string) => defaultValueOf(state?.values, name)

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <h1 className="text-4xl font-semibold">Create your workspace</h1>
      <form action={formAction} className="flex flex-col gap-3">
        <input name="full_name" placeholder="Your name" defaultValue={dv('full_name')}
          className="rounded border border-[var(--border)] p-3" />
        <input name="email" type="email" required placeholder="Email" defaultValue={dv('email')}
          className="rounded border border-[var(--border)] p-3" />
        <input name="password" type="password" required minLength={8} placeholder="Password"
          className="rounded border border-[var(--border)] p-3" />
        <input name="company_name" placeholder="Company name (to start a new workspace)" defaultValue={dv('company_name')}
          className="rounded border border-[var(--border)] p-3" />
        <p className="text-center text-sm text-[var(--ink-muted)]">or</p>
        <input name="invite_code" placeholder="Invite code (to join your co-founder)" defaultValue={dv('invite_code')}
          className="rounded border border-[var(--border)] p-3 uppercase" />
        {state?.error && (
          <p role="alert" className="text-sm text-red-600">{state.error}</p>
        )}
        <button type="submit" disabled={pending}
          className="rounded bg-[var(--navy)] p-3 font-medium text-white disabled:opacity-50">
          {pending ? 'Working…' : 'Continue'}
        </button>
      </form>
      <a href="/sign-in" className="text-sm underline">I already have an account</a>
    </main>
  )
}
