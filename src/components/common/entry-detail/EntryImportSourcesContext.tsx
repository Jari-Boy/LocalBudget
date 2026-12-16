import { createContext, useContext } from 'react'

/** 仕訳の取込元(その仕訳を取り込んだCSV)。計画Issue #417 */
export interface EntryImportSource {
  batchId: number
  fileName: string
  /** 取込日時 'YYYY-MM-DD HH:MM:SS'(UTC) */
  importedAt: string
}

export interface EntryImportSourcesValue {
  /** 仕訳を取り込んだCSV(新しい取込から順)。取込でない仕訳は空 */
  findSources(entryId: number): EntryImportSource[] | Promise<EntryImportSource[]>
  /** 取込元の証憑を開く。明細取込の作業中は、呼び出し側が確認を挟むものに差し替える */
  openSource(batchId: number): void
}

/**
 * 仕訳の詳細ダイアログの「取込元」を出すための文脈(計画Issue #417)。ダイアログの呼び出し元は多いため、
 * 引数で配らず文脈で渡す。提供されていなければ「取込元」は出さない。
 */
export const EntryImportSourcesContext = createContext<EntryImportSourcesValue | null>(null)

export function useEntryImportSources(): EntryImportSourcesValue | null {
  return useContext(EntryImportSourcesContext)
}
