import { useMemo } from 'react'
import { EntryEditHost, type EntryEditRepositories } from '../common/entry-edit/EntryEditHost'
import type { AnalysisData } from './analysisData'

export interface AnalysisEntryEditProps {
  /** 編集する仕訳のid。データに無ければ何も出さない */
  entryId: number
  data: AnalysisData
  repositories: EntryEditRepositories
  /** 保存・「+ 新規追加」のあとに、画面のデータを読み直す(期間・タブなどの作業状態は変えない) */
  onChanged: () => Promise<unknown>
  onClose: () => void
}

/**
 * 分析画面・予算画面の「この仕訳を編集」(計画Issue #382)。仕訳画面へ移らず、その場で編集ダイアログ(EntryEditHost)を開く。
 * 分析のデータ(AnalysisData)の精算バッチを、編集ダイアログのマスタの形(batches)に合わせて渡す。
 */
export function AnalysisEntryEdit({ entryId, data, repositories, onChanged, onClose }: AnalysisEntryEditProps) {
  const entry = data.entries.find((e) => e.id === entryId)
  const editData = useMemo(() => ({ ...data, batches: data.settlementBatches }), [data])
  if (entry === undefined) return null
  return <EntryEditHost entry={entry} data={editData} repositories={repositories} onChanged={onChanged} onClose={onClose} />
}
