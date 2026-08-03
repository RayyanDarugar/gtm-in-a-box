import { config } from 'dotenv'
config({ path: '.env.local' })

import path from 'node:path'
import { createServiceClient } from '@/lib/supabase/service'
import { readWorkbook } from '@/lib/import/read-xlsx'
import { seedTaxonomy } from '@/lib/import/seed'
import { importPlaybooks } from '@/lib/import/playbooks'
import { applyGuides, loadGuides } from '@/lib/import/guides'

async function main() {
  const file = process.argv[2]
  if (!file) {
    console.error('usage: npm run import -- <path-to-xlsx>')
    process.exit(1)
  }

  const db = createServiceClient()

  console.log(`Reading ${file}`)
  const wb = await readWorkbook(path.resolve(file))
  console.log(
    `  ${wb.jtbd.length} categories, ${wb.companies.length} companies, ${wb.playbooks.length} playbooks`,
  )

  if (wb.playbooks.length === 0) {
    console.error(
      'Error: The workbook contains no playbook rows. Nothing will be imported or deleted. Check that you are pointing at the correct file.',
    )
    process.exit(1)
  }

  console.log('Seeding taxonomy')
  await seedTaxonomy(db, wb)

  console.log('Importing playbooks')
  const result = await importPlaybooks(db, wb.playbooks)
  console.log(
    `  ${result.inserted} inserted, ${result.updated} updated, ${result.deleted} deleted, ${result.needsReview} quarantined for review`,
  )

  console.log('Applying guides')
  const guides = await loadGuides(path.resolve('content/guides'))
  const applied = await applyGuides(db, guides)
  console.log(`  ${applied} guides applied (${guides.size} files found)`)

  console.log('Done.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
