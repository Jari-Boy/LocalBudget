import { MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH } from '../journal-entry/journalLineTableColumns'

/** 明細取込の一覧の列幅(列のキー → px)。保存先はlocalStorage。決まっていない列は内容に合わせて自動 */
export type ImportColumnWidths = Record<string, number>

export const IMPORT_COLUMN_WIDTHS_STORAGE_KEY = 'localbudget:import-column-widths'

/** 最初から幅を決めておく列(摘要は広がりすぎやすいので、あらかじめ絞る) */
export const DEFAULT_IMPORT_COLUMN_WIDTHS: ImportColumnWidths = { description: 240 }

/** 重複タブの摘要の初期の幅。入力欄が無く横に余裕があるので、他のタブより広げる */
export const DUPLICATE_TAB_DESCRIPTION_WIDTH = 420

/** つまみの操作の起点にする、幅が決まっていない列の仮の幅 */
export const FALLBACK_IMPORT_COLUMN_WIDTH = 120

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

export function clampImportColumnWidth(width: number): number {
  return Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width)))
}

export function loadImportColumnWidths(storage: Storage, key: string = IMPORT_COLUMN_WIDTHS_STORAGE_KEY): ImportColumnWidths {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(key) ?? '{}')
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const result: ImportColumnWidths = {}
    for (const [name, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isFinite(value)) result[name] = clampImportColumnWidth(value)
    }
    return result
  } catch {
    return {}
  }
}

export function saveImportColumnWidths(storage: Storage, key: string, widths: ImportColumnWidths): void {
  try {
    storage.setItem(key, JSON.stringify(widths))
  } catch {
    // 保存できなくても、この画面の間は調整した幅を使える
  }
}
