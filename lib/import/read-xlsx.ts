import ExcelJS from 'exceljs'

export interface RawJtbd {
  title: string
  so_that: string
  sort_order: number
}

export interface RawCompany {
  company_id: string
  name: string
  stage: string | null
  type: string | null
  one_line_summary: string | null
  primary_motion: string | null
  notes: string | null
}

export interface RawPlaybook {
  name: string | null
  company_id: string | null
  jtbd: string | null
  motion: string | null
  one_sentence: string | null
  what_we_tried: string | null
  use_when: string | null
  do_not_use_when: string | null
  desired_outcome: string | null
  progress_signals: string | null
  inputs_required: string | null
  outputs_produced: string | null
  what_worked: string | null
  what_did_not_work: string | null
  evidence: string | null
  confidence: string | null
  assets: string | null
  customization: string | null
  owner_reviewed: string | null
  open_questions: string | null
}

export interface WorkbookData {
  jtbd: RawJtbd[]
  companies: RawCompany[]
  playbooks: RawPlaybook[]
}

/**
 * Flatten an ExcelJS cell value to plain text. Cell values may be strings,
 * numbers, booleans, rich-text objects, hyperlink objects ({text, hyperlink,
 * tooltip}), or formula objects ({formula, result, ...}) whose cached
 * `result` can itself be any of the above shapes. Recurse through the same
 * handling for formula results and hyperlink text so nested shapes get
 * identical treatment to a direct cell value. Any genuinely unrecognized
 * object shape returns null rather than a stringified `[object Object]`.
 */
function valueToText(v: unknown): string | null {
  if (v == null) return null
  if (typeof v === 'string') return v.trim() || null
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (typeof v === 'object') {
    if ('richText' in v) {
      return (v.richText as { text: string }[]).map((r) => r.text).join('').trim() || null
    }
    if ('formula' in v && 'result' in v) {
      // Formula cell (e.g. an array formula pulling from another sheet):
      // use the cached computed result rather than the formula definition.
      return valueToText((v as { result: unknown }).result)
    }
    if ('hyperlink' in v) {
      // Hyperlink cell: {text, hyperlink, tooltip}. Combine display text and
      // URL when they differ so neither is lost; collapse to one when equal.
      const hyperlink = String((v as { hyperlink: unknown }).hyperlink).trim() || null
      const text = 'text' in v ? valueToText((v as { text: unknown }).text) : null
      if (text && hyperlink && text !== hyperlink) return `${text} ${hyperlink}`
      return text ?? hyperlink
    }
    if ('text' in v) {
      return valueToText((v as { text: unknown }).text)
    }
    return null
  }
  return null
}

function cellText(cell: ExcelJS.Cell | undefined): string | null {
  if (!cell) return null
  return valueToText(cell.value)
}

export async function readWorkbook(filePath: string): Promise<WorkbookData> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(filePath)

  // ---- Category Config: row 1 is the "Jobs To Be Done" header ----
  const configSheet = wb.getWorksheet('Category Config')
  if (!configSheet) throw new Error('Missing worksheet: Category Config')
  const jtbd: RawJtbd[] = []
  configSheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return
    const title = cellText(row.getCell(1))
    const soThat = cellText(row.getCell(2))
    if (!title) return
    jtbd.push({ title, so_that: soThat ?? '', sort_order: jtbd.length + 1 })
  })

  // ---- Companies ----
  const companySheet = wb.getWorksheet('Companies')
  if (!companySheet) throw new Error('Missing worksheet: Companies')
  const companies: RawCompany[] = []
  companySheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return
    const id = cellText(row.getCell(1))
    const name = cellText(row.getCell(2))
    if (!id || !name) return
    companies.push({
      company_id: id,
      name,
      stage: cellText(row.getCell(3)),
      type: cellText(row.getCell(4)),
      one_line_summary: cellText(row.getCell(5)),
      primary_motion: cellText(row.getCell(6)),
      notes: cellText(row.getCell(7)),
    })
  })

  // ---- What I Tried ----
  // Row 1 is the header. Row 2 is a field-description row whose column A
  // (Name) is empty — it's excluded by the same non-empty-Name filter that
  // skips the ~967 trailing blank rows, not by a sentinel value. (The shared
  // string "50" that appears elsewhere in row 2 belongs to column D, the GTM
  // Motion field's description, not to column A.)
  // Real data starts at row 3, and a row only counts if Name is non-empty.
  const triedSheet = wb.getWorksheet('What I Tried')
  if (!triedSheet) throw new Error('Missing worksheet: What I Tried')
  const playbooks: RawPlaybook[] = []
  triedSheet.eachRow((row, rowNumber) => {
    if (rowNumber <= 2) return
    const name = cellText(row.getCell(1))
    if (!name) return
    playbooks.push({
      name,
      company_id: cellText(row.getCell(2)),
      jtbd: cellText(row.getCell(3)),
      motion: cellText(row.getCell(4)),
      one_sentence: cellText(row.getCell(5)),
      what_we_tried: cellText(row.getCell(6)),
      use_when: cellText(row.getCell(7)),
      do_not_use_when: cellText(row.getCell(8)),
      desired_outcome: cellText(row.getCell(9)),
      progress_signals: cellText(row.getCell(10)),
      inputs_required: cellText(row.getCell(11)),
      outputs_produced: cellText(row.getCell(12)),
      what_worked: cellText(row.getCell(13)),
      what_did_not_work: cellText(row.getCell(14)),
      evidence: cellText(row.getCell(15)),
      confidence: cellText(row.getCell(16)),
      assets: cellText(row.getCell(17)),
      customization: cellText(row.getCell(18)),
      owner_reviewed: cellText(row.getCell(19)),
      open_questions: cellText(row.getCell(20)),
    })
  })

  return { jtbd, companies, playbooks }
}
