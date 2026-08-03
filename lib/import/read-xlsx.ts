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

/** ExcelJS cells may be strings, numbers, or rich-text objects. Flatten to text. */
function cellText(cell: ExcelJS.Cell | undefined): string | null {
  if (!cell) return null
  const v = cell.value
  if (v == null) return null
  if (typeof v === 'string') return v.trim() || null
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (typeof v === 'object' && 'richText' in v) {
    return (v.richText as { text: string }[]).map((r) => r.text).join('').trim() || null
  }
  if (typeof v === 'object' && 'formula' in v && 'result' in v) {
    // Formula cell (e.g. an array formula pulling from another sheet):
    // use the cached computed result rather than stringifying the formula object.
    const result = (v as { result: unknown }).result
    if (result == null) return null
    if (typeof result === 'string') return result.trim() || null
    if (typeof result === 'number' || typeof result === 'boolean') return String(result)
    return String(result).trim() || null
  }
  if (typeof v === 'object' && 'text' in v) {
    return String((v as { text: unknown }).text).trim() || null
  }
  if (typeof v === 'object' && 'hyperlink' in v) {
    return String((v as { hyperlink: unknown }).hyperlink)
  }
  return String(v).trim() || null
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
  // Row 1 is the header. Row 2 is a field-description row (its Name cell is "50").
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
