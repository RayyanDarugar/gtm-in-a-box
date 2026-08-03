import { signUp } from '../actions'

export default function SignUpPage() {
  async function handleSignUp(formData: FormData) {
    'use server'
    await signUp(formData)
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <h1 className="text-4xl font-semibold">Create your workspace</h1>
      <form action={handleSignUp} className="flex flex-col gap-3">
        <input name="full_name" placeholder="Your name"
          className="rounded border border-[var(--border)] p-3" />
        <input name="email" type="email" required placeholder="Email"
          className="rounded border border-[var(--border)] p-3" />
        <input name="password" type="password" required minLength={8} placeholder="Password"
          className="rounded border border-[var(--border)] p-3" />
        <input name="company_name" placeholder="Company name (to start a new workspace)"
          className="rounded border border-[var(--border)] p-3" />
        <p className="text-center text-sm text-[var(--ink-muted)]">or</p>
        <input name="invite_code" placeholder="Invite code (to join your co-founder)"
          className="rounded border border-[var(--border)] p-3 uppercase" />
        <button type="submit"
          className="rounded bg-[var(--navy)] p-3 font-medium text-white">
          Continue
        </button>
      </form>
      <a href="/sign-in" className="text-sm underline">I already have an account</a>
    </main>
  )
}
