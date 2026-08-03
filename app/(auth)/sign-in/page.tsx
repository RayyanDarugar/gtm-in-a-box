import { signIn } from '../actions'

export default function SignInPage() {
  async function handleSignIn(formData: FormData) {
    'use server'
    await signIn(formData)
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <h1 className="text-4xl font-semibold">GTM in a Box</h1>
      <form action={handleSignIn} className="flex flex-col gap-3">
        <input name="email" type="email" required placeholder="Email"
          className="rounded border border-[var(--border)] p-3" />
        <input name="password" type="password" required placeholder="Password"
          className="rounded border border-[var(--border)] p-3" />
        <button type="submit"
          className="rounded bg-[var(--navy)] p-3 font-medium text-white">
          Sign in
        </button>
      </form>
      <a href="/sign-up" className="text-sm underline">Create an account</a>
    </main>
  )
}
