import { IngestPanel } from '@/components/IngestPanel'

export default function ContributeContextPage() {
  return (
    <section>
      <p className="mb-5 text-[var(--ink-muted)]">
        Company context is read on every brief, chat reply and suggestion — a positioning doc,
        pricing page, or strategy note, kept accurate, makes all three sharper.
      </p>
      <div
        className="rounded-lg border p-6"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
      >
        <IngestPanel destination="context" />
      </div>
    </section>
  )
}
