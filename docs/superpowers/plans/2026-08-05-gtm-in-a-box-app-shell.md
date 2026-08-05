# GTM-in-a-Box App Shell Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace per-page headers with one persistent left sidebar, a bottom account menu, and a chat drawer available on every screen — and fix the bug where every page load silently starts a new conversation.

**Architecture:** A Next.js route group `app/(app)/` holds every signed-in screen under one layout. The layout resolves session and profile once, fetches sidebar data in one batch, and renders `Sidebar` + `ChatDrawer` around the page. `ChatPane` becomes a controlled component: the chat id lives in the parent, so the drawer and the `/chats/[id]` page can share one conversation.

**Tech Stack:** Next.js 16 (App Router, Turbopack), React 19, Tailwind 4, Supabase (Postgres + RLS), Vitest.

This is Phase 3a of `docs/superpowers/specs/2026-08-05-gtm-in-a-box-shell-and-projects-design.md`. Phase 3b (projects) gets its own plan after this lands. **There is no `projects` table yet**, so the sidebar's Work group contains Chats only; Projects is added in 3b.

## Global Constraints

- **No new dependencies.** Everything here uses what is already installed.
- **Brand CSS variables only, no hardcoded hex.** Available: `--navy`, `--surface`, `--surface-subtle`, `--surface-muted`, `--border`, `--ink`, `--ink-muted`, `--persimmon`, `--golden`, `--biloba`, `--mint`, `--salmon`, `--gap`, `--font-space-mono`.
- **Every throwing helper is called inside try/catch.** Seven unhandled 500s have been traced to this in this codebase. `getJtbdList`, `getShellNav`, and `createServiceClient` all throw.
- **`redirect()` must never be inside a try/catch** — it works by throwing `NEXT_REDIRECT`, and catching it swallows the redirect.
- **Vitest is `environment: 'node'` and only collects `**/__tests__/**/*.test.ts`.** There is no jsdom and no component-testing library. Test pure logic in `lib/`; verify components with `npm run build` and owner review. Do not add a component test framework.
- **This is not the visual redesign.** Match the existing look. A separate design pass is planned.
- Verification for every task: `npm test`, `npx tsc --noEmit 2>&1 | grep -v '^\.next/'` (must be empty), `npm run build`.
- **Do not kill a dev server on :3000** — the owner uses it.

---

### Task 1: Shell navigation data

**Files:**
- Create: `lib/retrieval/shell.ts`
- Test: `lib/retrieval/__tests__/shell.test.ts`

**Interfaces:**
- Consumes: `STAGE_GROUP_OPTIONS` from `lib/contribute/category-form.ts`; `getJtbdList` and `JtbdSummary` from `lib/retrieval/jtbd.ts`
- Produces: `type BandCount = { band: string; count: number }`; `type ChatSummary = { id: string; title: string | null }`; `type ShellNav = { bands: BandCount[]; chats: ChatSummary[]; pendingProposals: number }`; `groupBandCounts(jtbds: { stage_group: string }[]): BandCount[]`; `getShellNav(db: SupabaseClient, opts: { admin: boolean }): Promise<ShellNav>`

- [ ] **Step 1: Write the failing test**

Create `lib/retrieval/__tests__/shell.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { groupBandCounts } from '@/lib/retrieval/shell'

describe('groupBandCounts', () => {
  it('counts jobs per band', () => {
    const out = groupBandCounts([
      { stage_group: 'Foundation' },
      { stage_group: 'Foundation' },
      { stage_group: 'Demand' },
    ])
    expect(out).toEqual([
      { band: 'Foundation', count: 2 },
      { band: 'Demand', count: 1 },
    ])
  })

  // Canonical order, not insertion order and not alphabetical: the sidebar must
  // read in the same sequence as the library grid.
  it('orders bands canonically regardless of input order', () => {
    const out = groupBandCounts([
      { stage_group: 'Measurement' },
      { stage_group: 'Foundation' },
      { stage_group: 'Pipeline' },
    ])
    expect(out.map((b) => b.band)).toEqual(['Foundation', 'Pipeline', 'Measurement'])
  })

  it('omits bands with no jobs rather than showing a zero', () => {
    const out = groupBandCounts([{ stage_group: 'Foundation' }])
    expect(out).toEqual([{ band: 'Foundation', count: 1 }])
  })

  // A contributed category could carry a band outside the canonical eight.
  // Dropping it silently would hide real jobs, so it sorts to the end instead.
  it('keeps an unrecognised band, after the canonical ones', () => {
    const out = groupBandCounts([
      { stage_group: 'Something New' },
      { stage_group: 'Foundation' },
    ])
    expect(out.map((b) => b.band)).toEqual(['Foundation', 'Something New'])
  })

  it('returns an empty array for no jobs', () => {
    expect(groupBandCounts([])).toEqual([])
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/retrieval/__tests__/shell.test.ts`
Expected: FAIL — cannot resolve `@/lib/retrieval/shell`.

- [ ] **Step 3: Write the implementation**

Create `lib/retrieval/shell.ts`:

```ts
import type { SupabaseClient } from '@supabase/supabase-js'
import { STAGE_GROUP_OPTIONS } from '@/lib/contribute/category-form'
import { getJtbdList } from '@/lib/retrieval/jtbd'

export type BandCount = { band: string; count: number }
export type ChatSummary = { id: string; title: string | null }

export type ShellNav = {
  bands: BandCount[]
  chats: ChatSummary[]
  /** Always 0 for non-admins — the count is never fetched for them. */
  pendingProposals: number
}

/** How many recent conversations the sidebar lists. */
const CHAT_LIMIT = 8

/**
 * Job counts per stage band, in the same order the library grid uses.
 *
 * Bands outside the canonical eight can exist — an approved category proposal
 * carries whatever band the owner picked — so they are kept and sorted last
 * rather than dropped, which would hide real jobs from the sidebar.
 */
export function groupBandCounts(jtbds: { stage_group: string }[]): BandCount[] {
  const counts = new Map<string, number>()
  for (const j of jtbds) {
    counts.set(j.stage_group, (counts.get(j.stage_group) ?? 0) + 1)
  }

  const canonical = STAGE_GROUP_OPTIONS as readonly string[]
  const rank = (band: string) => {
    const i = canonical.indexOf(band)
    return i === -1 ? canonical.length : i
  }

  return [...counts.entries()]
    .map(([band, count]) => ({ band, count }))
    .sort((a, b) => rank(a.band) - rank(b.band) || a.band.localeCompare(b.band))
}

/** Recent conversations for this org. RLS scopes them; no org filter needed. */
async function getRecentChats(db: SupabaseClient): Promise<ChatSummary[]> {
  const { data, error } = await db
    .from('chats')
    .select('id, title')
    .order('created_at', { ascending: false })
    .limit(CHAT_LIMIT)
  if (error) throw new Error(`getRecentChats: ${error.message}`)
  return (data ?? []).map((r) => ({ id: r.id as string, title: r.title as string | null }))
}

/**
 * Everything the sidebar renders, in one batch.
 *
 * Throws. The layout wraps this and degrades to a reduced sidebar rather than
 * taking down the page inside it.
 */
export async function getShellNav(
  db: SupabaseClient,
  opts: { admin: boolean },
): Promise<ShellNav> {
  const [jtbds, chats] = await Promise.all([getJtbdList(db), getRecentChats(db)])

  let pendingProposals = 0
  if (opts.admin) {
    // RLS on jtbd exposes a proposal only to whoever filed it, so an owner
    // counting through the request client would see only their own. The caller
    // has already passed isAdmin before setting this flag.
    const { createServiceClient } = await import('@/lib/supabase/service')
    const { count, error } = await createServiceClient()
      .from('jtbd')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'proposed')
    if (error) throw new Error(`getPendingProposalCount: ${error.message}`)
    pendingProposals = count ?? 0
  }

  return { bands: groupBandCounts(jtbds), chats, pendingProposals }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/retrieval/__tests__/shell.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Full verification**

Run: `npm test` (all pass), `npx tsc --noEmit 2>&1 | grep -v '^\.next/'` (empty).

- [ ] **Step 6: Commit**

```bash
git add lib/retrieval/shell.ts lib/retrieval/__tests__/shell.test.ts
git commit -m "feat: add shell navigation data layer"
```

---

### Task 2: Sidebar and account menu

**Files:**
- Create: `components/Sidebar.tsx`, `components/AccountMenu.tsx`

**Interfaces:**
- Consumes: `ShellNav`, `BandCount`, `ChatSummary` from `lib/retrieval/shell.ts`; `signOut` from `app/(auth)/actions.ts`
- Produces: `<Sidebar nav={ShellNav} account={{ name: string; workspace: string }} isAdmin={boolean} />`; `<AccountMenu name={string} workspace={string} />`

Both are presentational. They take data as props and run no queries, so the layout owns all fetching and these stay trivially reusable.

- [ ] **Step 1: Write the account menu**

Create `components/AccountMenu.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { signOut } from '@/app/(auth)/actions'

export function AccountMenu({ name, workspace }: { name: string; workspace: string }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="relative border-t border-[var(--border)] p-3">
      {open && (
        <form
          action={signOut}
          className="absolute bottom-full left-3 right-3 mb-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 shadow-lg"
        >
          <button
            type="submit"
            className="w-full rounded px-3 py-2 text-left text-sm hover:bg-[var(--surface-muted)]"
          >
            Sign out
          </button>
        </form>
      )}

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded p-2 text-left hover:bg-[var(--surface-muted)]"
      >
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-xs font-semibold text-white"
          style={{ background: 'var(--navy)' }}
        >
          {name.slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{name}</span>
          <span className="block truncate text-xs text-[var(--ink-muted)]">{workspace}</span>
        </span>
        <span className="text-xs text-[var(--ink-muted)]">▾</span>
      </button>
    </div>
  )
}
```

- [ ] **Step 2: Write the sidebar**

Create `components/Sidebar.tsx`:

```tsx
'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AccountMenu } from './AccountMenu'
import type { ShellNav } from '@/lib/retrieval/shell'

function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-3 pb-1 pt-4 font-[family-name:var(--font-space-mono)] text-xs uppercase tracking-wide text-[var(--ink-muted)]">
      {children}
    </div>
  )
}

function NavLink({
  href, label, count, active, indent,
}: {
  href: string
  label: string
  count?: number
  active: boolean
  indent?: boolean
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-2 rounded px-3 py-1.5 text-sm hover:bg-[var(--surface-muted)] ${
        indent ? 'pl-8' : ''
      }`}
      style={active ? { background: 'var(--surface-muted)', fontWeight: 500 } : undefined}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && count > 0 && (
        <span className="shrink-0 font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
          {count}
        </span>
      )}
    </Link>
  )
}

export function Sidebar({
  nav,
  account,
  isAdmin,
}: {
  nav: ShellNav
  account: { name: string; workspace: string }
  isAdmin: boolean
}) {
  const pathname = usePathname()
  const on = (href: string) => pathname === href || pathname.startsWith(`${href}/`)

  return (
    <nav className="flex h-full w-64 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface-subtle)]">
      <div className="p-3">
        <Link href="/dashboard" className="block px-3 py-2 text-lg font-semibold">
          GTM in a Box
        </Link>
      </div>

      <div className="flex-1 overflow-y-auto pb-4">
        <GroupLabel>Work</GroupLabel>
        <NavLink href="/chats" label="Chats" active={on('/chats')} />
        {nav.chats.map((c) => (
          <NavLink
            key={c.id}
            href={`/chats/${c.id}`}
            label={c.title ?? 'Untitled chat'}
            active={pathname === `/chats/${c.id}`}
            indent
          />
        ))}

        <GroupLabel>GTM Library</GroupLabel>
        {nav.bands.map((b) => (
          <NavLink
            key={b.band}
            href={`/dashboard#${encodeURIComponent(b.band)}`}
            label={b.band}
            count={b.count}
            active={false}
          />
        ))}

        <div className="pt-4">
          <NavLink href="/contribute" label="Contribute" active={on('/contribute')} />
          <NavLink href="/hive" label="Who to talk to" active={on('/hive')} />
          {isAdmin && (
            <NavLink
              href="/admin/proposals"
              label="Review proposals"
              count={nav.pendingProposals}
              active={on('/admin/proposals')}
            />
          )}
        </div>
      </div>

      <AccountMenu name={account.name} workspace={account.workspace} />
    </nav>
  )
}
```

- [ ] **Step 3: Verify it compiles**

Run: `npx tsc --noEmit 2>&1 | grep -v '^\.next/'`
Expected: empty. Nothing renders these yet — Task 3 mounts them.

- [ ] **Step 4: Commit**

```bash
git add components/Sidebar.tsx components/AccountMenu.tsx
git commit -m "feat: add sidebar and account menu components"
```

---

### Task 3: Route group and shared layout

**Files:**
- Create: `app/(app)/layout.tsx`
- Move: `app/dashboard/` → `app/(app)/dashboard/`, `app/library/` → `app/(app)/library/`, `app/hive/` → `app/(app)/hive/`, `app/contribute/` → `app/(app)/contribute/`, `app/admin/` → `app/(app)/admin/`
- Modify: the moved pages, to drop their now-duplicated session preamble and per-page nav links

**Interfaces:**
- Consumes: `getShellNav` from `lib/retrieval/shell.ts`; `Sidebar` from `components/Sidebar.tsx`; `isAdmin` from `lib/contribute/admin.ts`
- Produces: every signed-in route rendered inside the sidebar shell. URLs are unchanged — a route group in parentheses does not appear in the path.

- [ ] **Step 1: Move the directories**

```bash
mkdir -p "app/(app)"
git mv app/dashboard "app/(app)/dashboard"
git mv app/library "app/(app)/library"
git mv app/hive "app/(app)/hive"
git mv app/contribute "app/(app)/contribute"
git mv app/admin "app/(app)/admin"
```

Quote the parentheses — an unquoted `(app)` is a subshell in zsh.

- [ ] **Step 2: Write the layout**

Create `app/(app)/layout.tsx`:

```tsx
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { getShellNav, type ShellNav } from '@/lib/retrieval/shell'
import { isAdmin } from '@/lib/contribute/admin'
import { Sidebar } from '@/components/Sidebar'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createServerClient()

  // Outside any try/catch: redirect() throws NEXT_REDIRECT to do its work, and
  // catching that would swallow the redirect and render a signed-out shell.
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/sign-in')

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, email, org_id')
    .eq('id', user.id)
    .maybeSingle()
  if (!profile) redirect('/sign-in')

  const admin = isAdmin(profile.email as string)

  const { data: org } = await supabase
    .from('orgs').select('name').eq('id', profile.org_id).maybeSingle()

  // A failing sidebar query must not take down the page inside it.
  let nav: ShellNav = { bands: [], chats: [], pendingProposals: 0 }
  try {
    nav = await getShellNav(supabase, { admin })
  } catch {
    // Reduced sidebar: links still work, counts and recent chats are absent.
  }

  const name = ((profile.full_name as string | null)?.trim() || (profile.email as string))
  const workspace = (org?.name as string | undefined) ?? 'Your workspace'

  return (
    <div className="flex h-screen">
      <Sidebar nav={nav} account={{ name, workspace }} isAdmin={admin} />
      <div className="flex-1 overflow-y-auto">{children}</div>
    </div>
  )
}
```

- [ ] **Step 3: Strip the duplicated preamble from each moved page**

The layout now guarantees a signed-in user with a profile. In each of `app/(app)/dashboard/page.tsx`, `app/(app)/hive/page.tsx`, `app/(app)/contribute/page.tsx`, and `app/(app)/admin/proposals/page.tsx`:

- Remove the `auth.getUser()` + `redirect('/sign-in')` block and the `profiles` lookup where it exists only to gate access.
- **Keep** any profile field a page genuinely uses. `app/(app)/dashboard/page.tsx` still needs `org_id` for suggestions and no longer needs `email` (the sidebar owns the admin link now — delete `showsAdminLink` and its `isAdmin` import). `app/(app)/contribute/page.tsx` still needs its own profile lookup for `org_id`.
- Remove the per-page header nav links to `/contribute`, `/hive`, and `/admin/proposals` from `app/(app)/dashboard/page.tsx` — the sidebar carries them now. Keep each page's `<h1>` and description.
- Remove "← Library" / "← Back to the library" links from `app/(app)/hive/page.tsx` and `app/(app)/admin/proposals/page.tsx`.

`app/(app)/library/[slug]/page.tsx` keeps its own data fetching untouched.

- [ ] **Step 4: Anchor the library bands**

In `app/(app)/dashboard/page.tsx`, the band `<section>` rendered by `LibrarySearch` needs an id for the sidebar's `#band` links to land on. In `components/LibrarySearch.tsx`, add `id={group}` to the `<section>`:

```tsx
<section key={group} id={group} className="mb-10 scroll-mt-6">
```

- [ ] **Step 5: Verify**

Run: `npm test`, `npx tsc --noEmit 2>&1 | grep -v '^\.next/'`, `npm run build`.
Expected: tests pass, tsc empty, build clean, and the route list still shows `/dashboard`, `/library/[slug]`, `/hive`, `/contribute`, `/admin/proposals` at their original paths.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: move signed-in screens into a shared sidebar layout"
```

---

### Task 4: Chat identity — make ChatPane controlled, add the Chats screens

**Files:**
- Modify: `components/ChatPane.tsx`
- Create: `app/(app)/chats/page.tsx`, `app/(app)/chats/[id]/page.tsx`
- Modify: `lib/retrieval/shell.ts` (add `getChatWithMessages`)
- Test: `lib/retrieval/__tests__/shell.test.ts` (extend)

**Interfaces:**
- Consumes: `ChatSummary` from `lib/retrieval/shell.ts`; `CitedText` from `components/CitedText.tsx`
- Produces: `<ChatPane chatId={string | null} onChatId={(id: string) => void} initialTurns={Turn[]} />`; `export type Turn`; `getChatWithMessages(db, chatId): Promise<{ title: string | null; turns: Turn[] } | null>`

**Why this task exists.** `ChatPane` holds the chat id in a `useRef`, so every mount starts a fresh conversation and the previous one becomes unreachable. Conversations are already persisted with titles — they have simply never had a route. Lifting the id out is what lets the drawer (Task 5) and `/chats/[id]` address the same conversation.

- [ ] **Step 1: Make ChatPane controlled**

Do Step 2 first if you prefer — the turn type it creates is imported here.

In `components/ChatPane.tsx`:

- Delete the local `type Turn` declaration and replace it with `import type { Turn } from '@/lib/chat-turn'`, then `export type { Turn }` so existing importers keep working.
- Change the signature to:

```tsx
export function ChatPane({
  chatId,
  onChatId,
  initialTurns = [],
}: {
  chatId: string | null
  onChatId: (id: string) => void
  initialTurns?: Turn[]
}) {
  const [turns, setTurns] = useState<Turn[]>(initialTurns)
```

- Delete the `const chatId = useRef<string | null>(null)` line.
- In `send`, post `JSON.stringify({ chatId, question })`.
- Replace the `chatId.current = ...` assignment with:

```tsx
const returned = res.headers.get('X-Chat-Id')
if (returned && returned !== chatId) onChatId(returned)
```

Everything else — streaming, citation parsing, error handling — is unchanged.

- [ ] **Step 2: Give the turn type a neutral home**

`lib/` must not import from `components/` — retrieval code depending on a client component is backwards, and it would make `lib/retrieval/shell.ts` reach into a `'use client'` module. Create `lib/chat-turn.ts`:

```ts
/** One rendered turn. Shared by the live chat pane and by replayed history,
 *  so it lives here rather than in either consumer. */
export type Turn = {
  role: 'user' | 'assistant'
  content: string
  /** Playbook ids that were actually injected for this answer. Anything cited
   *  outside this list is dropped rather than linked. */
  validIds: string[]
  /** playbook id → its category's slug, for building citation links. */
  slugById: Record<string, string>
}
```

- [ ] **Step 3: Add chat loading to the shell data layer**

Append to `lib/retrieval/shell.ts`:

```ts
import type { Turn } from '@/lib/chat-turn'

/**
 * One conversation and its turns, oldest first. Returns null when the id does
 * not resolve under RLS — a chat belonging to another org is indistinguishable
 * from one that does not exist, which is the correct thing to leak.
 *
 * Citations survive a reload. `messages.citations` already stores the playbook
 * ids that were injected for each answer, so the ids are re-validated here and
 * their category slugs looked up to rebuild the links. Restricting that lookup
 * to published playbooks means a citation to something since unpublished or
 * quarantined quietly stops being a link, which is the same rule the live path
 * follows.
 */
export async function getChatWithMessages(
  db: SupabaseClient,
  chatId: string,
): Promise<{ title: string | null; turns: Turn[] } | null> {
  const { data: chat, error: chatErr } = await db
    .from('chats').select('id, title').eq('id', chatId).maybeSingle()
  if (chatErr) throw new Error(`getChatWithMessages: ${chatErr.message}`)
  if (!chat) return null

  const { data: rows, error } = await db
    .from('messages')
    .select('role, content, citations')
    .eq('chat_id', chatId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`getChatWithMessages: ${error.message}`)
  const messages = rows ?? []

  const citedIds = [
    ...new Set(
      messages.flatMap((m) =>
        Array.isArray(m.citations) ? (m.citations as unknown[]).filter((v): v is string => typeof v === 'string') : [],
      ),
    ),
  ]

  const slugById: Record<string, string> = {}
  if (citedIds.length) {
    const { data: pbs, error: pbErr } = await db
      .from('playbooks')
      .select('id, jtbd ( slug )')
      .in('id', citedIds)
      .eq('status', 'published')
    if (pbErr) throw new Error(`getChatWithMessages: ${pbErr.message}`)
    for (const row of pbs ?? []) {
      const slug = (row as { jtbd: { slug: string } | null }).jtbd?.slug
      if (slug) slugById[row.id as string] = slug
    }
  }

  const turns: Turn[] = messages.map((m) => {
    const ids = Array.isArray(m.citations)
      ? (m.citations as unknown[]).filter((v): v is string => typeof v === 'string')
      : []
    // Only ids that still resolve to a published playbook stay valid.
    const validIds = ids.filter((id) => slugById[id])
    return {
      role: m.role as 'user' | 'assistant',
      content: m.content as string,
      validIds,
      slugById,
    }
  })

  return { title: chat.title as string | null, turns }
}
```

- [ ] **Step 4: Write the chats list page**

Create `app/(app)/chats/page.tsx`:

```tsx
import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'

export default async function ChatsPage() {
  const supabase = await createServerClient()

  const { data: chats, error } = await supabase
    .from('chats')
    .select('id, title, created_at')
    .order('created_at', { ascending: false })

  return (
    <main className="mx-auto max-w-3xl p-8">
      <header className="mb-8 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-5xl font-semibold">Chats</h1>
          <p className="mt-3 text-[var(--ink-muted)]">
            Every question you have asked the hive, and what it answered.
          </p>
        </div>
        <Link href="/chats/new" className="text-sm underline">New chat →</Link>
      </header>

      {error && (
        <p className="text-[var(--ink-muted)]">Could not load your chats right now.</p>
      )}

      {!error && (chats ?? []).length === 0 && (
        <p className="text-[var(--ink-muted)]">
          No chats yet. Ask something from any screen using the chat button.
        </p>
      )}

      <ul className="flex flex-col gap-2">
        {(chats ?? []).map((c) => (
          <li key={c.id}>
            <Link
              href={`/chats/${c.id}`}
              className="block rounded-lg border border-[var(--border)] p-4 hover:bg-[var(--surface-muted)]"
              style={{ background: 'var(--surface)' }}
            >
              <span className="block font-medium">{(c.title as string | null) ?? 'Untitled chat'}</span>
              <span className="mt-1 block font-[family-name:var(--font-space-mono)] text-xs text-[var(--ink-muted)]">
                {new Date(c.created_at as string).toLocaleDateString()}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  )
}
```

- [ ] **Step 5: Write the single-chat page and its client wrapper**

Create `components/ChatScreen.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChatPane, type Turn } from './ChatPane'

/** Wraps ChatPane with the chat id as state. On a brand-new chat the server
 *  assigns an id mid-stream; swapping the URL to it makes the conversation
 *  addressable and survives a reload. */
export function ChatScreen({
  initialChatId,
  initialTurns,
}: {
  initialChatId: string | null
  initialTurns: Turn[]
}) {
  const [chatId, setChatId] = useState<string | null>(initialChatId)
  const router = useRouter()

  return (
    <div className="h-[calc(100vh-8rem)]">
      <ChatPane
        chatId={chatId}
        onChatId={(id) => {
          setChatId(id)
          if (!initialChatId) router.replace(`/chats/${id}`)
        }}
        initialTurns={initialTurns}
      />
    </div>
  )
}
```

Create `app/(app)/chats/[id]/page.tsx`:

```tsx
import { notFound } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { getChatWithMessages } from '@/lib/retrieval/shell'
import { ChatScreen } from '@/components/ChatScreen'
import type { Turn } from '@/lib/chat-turn'

export default async function ChatDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createServerClient()

  // "new" is a reserved slug for an unsaved conversation: the row is created by
  // the first message, so there is nothing to load.
  if (id === 'new') {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <h1 className="mb-6 text-3xl font-semibold">New chat</h1>
        <ChatScreen initialChatId={null} initialTurns={[]} />
      </main>
    )
  }

  let chat: { title: string | null; turns: Turn[] } | null
  try {
    chat = await getChatWithMessages(supabase, id)
  } catch {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <p className="text-[var(--ink-muted)]">Could not load this chat right now.</p>
      </main>
    )
  }
  if (!chat) notFound()

  return (
    <main className="mx-auto max-w-3xl p-8">
      <h1 className="mb-6 text-3xl font-semibold">{chat.title ?? 'Untitled chat'}</h1>
      <ChatScreen initialChatId={id} initialTurns={chat.turns} />
    </main>
  )
}
```

A malformed uuid makes Postgres error, which `getChatWithMessages` turns into a throw, which the catch renders as the failure state — so a junk id never produces an unhandled 500.

- [ ] **Step 6: Verify**

Run: `npm test`, `npx tsc --noEmit 2>&1 | grep -v '^\.next/'`, `npm run build`.
Expected: tests pass, tsc empty, build shows `/chats` and `/chats/[id]`.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: make chats addressable and add the chats screens"
```

---

### Task 5: Chat drawer, and the dashboard reclaims its width

**Files:**
- Create: `components/ChatDrawer.tsx`
- Modify: `app/(app)/layout.tsx`, `app/(app)/dashboard/page.tsx`

**Interfaces:**
- Consumes: `ChatPane`, `Turn` from `components/ChatPane.tsx`
- Produces: `<ChatDrawer />`, mounted once by the layout so it is present on every signed-in screen

- [ ] **Step 1: Write the drawer**

Create `components/ChatDrawer.tsx`:

```tsx
'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ChatPane } from './ChatPane'

export function ChatDrawer() {
  const [open, setOpen] = useState(false)
  const [chatId, setChatId] = useState<string | null>(null)

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-6 right-6 z-40 rounded-full px-5 py-3 text-sm font-medium text-white shadow-lg"
        style={{ background: 'var(--navy)' }}
      >
        Ask the hive
      </button>
    )
  }

  return (
    <aside className="fixed bottom-0 right-0 top-0 z-50 flex w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--surface)] shadow-2xl">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2">
        {/* The drawer and the full screen address the same conversation, so
            opening it full-screen continues rather than restarts. */}
        <Link
          href={chatId ? `/chats/${chatId}` : '/chats'}
          className="text-sm underline"
          onClick={() => setOpen(false)}
        >
          Open full screen ↗
        </Link>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close chat"
          className="rounded px-2 py-1 text-sm text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]"
        >
          ✕
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <ChatPane chatId={chatId} onChatId={setChatId} />
      </div>
    </aside>
  )
}
```

- [ ] **Step 2: Mount it in the layout**

In `app/(app)/layout.tsx`, import `ChatDrawer` and render it after the content div:

```tsx
      <div className="flex-1 overflow-y-auto">{children}</div>
      <ChatDrawer />
    </div>
```

- [ ] **Step 3: Give the dashboard its width back**

In `app/(app)/dashboard/page.tsx`:

- Remove the `import { ChatPane } from '@/components/ChatPane'` line.
- Replace the two-column wrapper — the `<div className="grid gap-6 lg:grid-cols-3">`, the `<div className="lg:col-span-2">`, and the sticky chat column containing `<ChatPane />` — with the suggestions and library rendered directly:

```tsx
      <SuggestionCards titleBySlug={titleBySlug} />

      <LibrarySearch jtbds={jtbds} playbooks={playbookIndex} />
```

- Change the page container from `max-w-[1600px]` to `max-w-6xl`, since the sidebar now supplies the outer frame.

- [ ] **Step 4: Verify**

Run: `npm test`, `npx tsc --noEmit 2>&1 | grep -v '^\.next/'`, `npm run build`.
Expected: all clean. Confirm `ChatPane` has no remaining callers passing no props — `npx tsc` catches this, since `chatId` and `onChatId` are required.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: put chat in a global drawer and widen the dashboard"
```

---

## Owner verification

Not unit-testable; needs a person and a browser. After Task 5:

1. Sign in. The sidebar shows Chats, the stage bands with counts matching the library grid, Contribute, and Who to talk to.
2. "Review proposals" appears only when your email is in `ADMIN_EMAILS`, and its count matches pending proposals.
3. The account menu shows your name and workspace, and signs you out.
4. Ask something in the drawer, click "Open full screen" — **the same conversation continues**, it does not restart. This is the bug being fixed.
5. Reload `/chats/[id]`; the conversation is still there.
6. A band link in the sidebar scrolls the dashboard to that band.
7. `/dashboard`, `/library/<slug>`, `/hive`, `/contribute`, `/admin/proposals` all still resolve at their original URLs.
8. Signed out, `/dashboard` still redirects to `/sign-in`.

## Deferred to Phase 3b

The sidebar's Work group gets a **Projects** section listing active projects with a count, and `getShellNav` gains a projects query. There is no `projects` table until 3b, so it is absent here rather than stubbed.
