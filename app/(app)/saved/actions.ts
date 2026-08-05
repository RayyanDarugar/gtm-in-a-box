'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import type { ActionState } from '@/app/(app)/contribute/actions'

const EXPIRED: ActionState = { error: 'Your session expired. Sign in and try again.' }

/**
 * Toggles a bookmark on or off. `formData.saved` carries the state the
 * button was rendered with, so the action knows whether to insert or
 * delete without a round trip to check first.
 */
export async function toggleSavedPlaybook(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const playbookId = String(formData.get('playbook_id') ?? '').trim()
  const wasSaved = formData.get('saved') === 'true'
  if (!playbookId) return { error: 'Missing playbook. Reload the page.' }

  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return EXPIRED

    if (wasSaved) {
      const { error } = await supabase
        .from('saved_playbooks')
        .delete()
        .eq('profile_id', user.id)
        .eq('playbook_id', playbookId)
      if (error) return { error: 'Could not remove that. Try again.' }
    } else {
      const { error } = await supabase
        .from('saved_playbooks')
        .insert({ profile_id: user.id, playbook_id: playbookId })
      if (error) return { error: 'Could not save that. Try again.' }
    }
  } catch {
    return { error: 'Something went wrong. Try again.' }
  }

  // 'layout' on '/saved' walks back up through app/(app)/layout.tsx, which is
  // where the sidebar's saved count is computed — the same trick
  // projects/actions.ts uses to keep its sidebar count fresh.
  revalidatePath('/saved', 'layout')
  revalidatePath('/library/[slug]', 'page')
  return {}
}
