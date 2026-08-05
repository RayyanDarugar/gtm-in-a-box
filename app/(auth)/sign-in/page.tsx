'use client'

import { useActionState } from 'react'
import { defaultValueOf } from '@/lib/form-values'
import { signIn } from '../actions'

export default function SignInPage() {
  const [state, formAction, pending] = useActionState(signIn, null)

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <h1 className="text-4xl font-semibold">GTM in a Box</h1>
      <form action={formAction} className="flex flex-col gap-3">
        <input name="email" type="email" required placeholder="Email"
          defaultValue={defaultValueOf(state?.values, 'email')}
          className="rounded border border-[var(--border)] p-3" />
        <input name="password" type="password" required placeholder="Password"
          className="rounded border border-[var(--border)] p-3" />
        {state?.error && (
          <p role="alert" className="text-sm text-red-600">{state.error}</p>
        )}
        <button type="submit" disabled={pending}
          className="rounded bg-[var(--navy)] p-3 font-medium text-white disabled:opacity-50">
          {pending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <a href="/sign-up" className="text-sm underline">Create an account</a>
    </main>
  )
}
