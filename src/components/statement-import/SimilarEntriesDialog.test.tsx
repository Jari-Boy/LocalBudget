// @vitest-environment jsdom
/**
 * 似た取引の候補ダイアログ(SimilarEntriesDialog、計画Issue #417)のテスト。
 * 見るだけのモードでは、登録済みの候補を日付・でどころ・起票者・摘要・コメント・金額の表で出すこと、
 * 選ぶモードでは、1件選ぶまで「この仕訳を置き換える」を押せず、選んで押すとその仕訳のidを渡すこと、閉じる操作を検証する。
 * 外部依存: なし。固定データを渡す。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../../infrastructure/i18n/i18n'
import { SimilarEntriesDialog, type SimilarCandidateRow } from './SimilarEntriesDialog'

afterEach(cleanup)

const ROWS: SimilarCandidateRow[] = [
  { journalEntryId: 1, entryDate: '2026-10-05', source: '手入力', bookkeeper: '夫', memo: 'ランチ', comment: '同僚と', amount: -800 },
  { journalEntryId: 2, entryDate: '2026-10-07', source: '外部明細', bookkeeper: '妻', memo: 'ランチ代', comment: '', amount: -820 },
]

describe('SimilarEntriesDialog', () => {
  it('見るだけのモードでは、候補を表で出し、金額のマイナスは△で表す', () => {
    render(<SimilarEntriesDialog mode="view" candidates={ROWS} onClose={() => {}} />)
    const row = screen.getByText('ランチ').closest('tr') as HTMLElement
    expect(within(row).getByText('2026/10/05')).toBeInTheDocument()
    expect(within(row).getByText('手入力')).toBeInTheDocument()
    expect(within(row).getByText('夫')).toBeInTheDocument()
    expect(within(row).getByText('同僚と')).toBeInTheDocument()
    expect(within(row).getByText('△800')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it('選ぶモードでは、1件選ぶまで「この仕訳を置き換える」を押せない', () => {
    render(<SimilarEntriesDialog mode="pick" candidates={ROWS} chosenId={null} onChoose={() => {}} onClose={() => {}} />)
    expect(screen.getByRole('button', { name: 'この仕訳を置き換える' })).toBeDisabled()
  })

  it('選んで「この仕訳を置き換える」を押すと、その仕訳のidを渡す', () => {
    const onChoose = vi.fn()
    render(<SimilarEntriesDialog mode="pick" candidates={ROWS} chosenId={null} onChoose={onChoose} onClose={() => {}} />)
    fireEvent.click(screen.getAllByRole('radio')[1])
    fireEvent.click(screen.getByRole('button', { name: 'この仕訳を置き換える' }))
    expect(onChoose).toHaveBeenCalledWith(2)
  })

  it('すでに選んでいる仕訳は、選んだ状態で開く', () => {
    render(<SimilarEntriesDialog mode="pick" candidates={ROWS} chosenId={1} onChoose={() => {}} onClose={() => {}} />)
    expect(screen.getAllByRole('radio')[0]).toBeChecked()
    expect(screen.getByRole('button', { name: 'この仕訳を置き換える' })).toBeEnabled()
  })

  it('閉じるを押すと、選ばずに閉じる', () => {
    const onClose = vi.fn()
    render(<SimilarEntriesDialog mode="view" candidates={ROWS} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    expect(onClose).toHaveBeenCalled()
  })
})
