// @vitest-environment jsdom
/**
 * 仕訳の詳細ダイアログの「取込元」(計画Issue #417)のテスト。
 * 取込で作られた仕訳には、取り込んだCSVのファイル名(押すと証憑を開く)と取込日時を出し、
 * 3件を超える取込元は「ほかN件」にまとめ、取込でない仕訳・文脈が無い場合は項目自体を出さないことを検証する。
 * 外部依存: なし。取込元の取得は偽物(スタブ)の文脈で渡す。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../../../infrastructure/i18n/i18n'
import type { JournalEntry } from '../../../domain/journal/JournalEntry'
import { EntryDetailDialog } from './EntryDetailDialog'
import { EntryImportSourcesContext, type EntryImportSource } from './EntryImportSourcesContext'

afterEach(cleanup)

const entry = {
  id: 3,
  entryDate: '2026-10-30',
  memo: 'セブン',
  comment: null,
  currency: 'JPY',
  sourceType: 'statement_import',
  householdMemberId: 1,
  lines: [],
} as unknown as JournalEntry

function src(id: number): EntryImportSource {
  return { batchId: id, fileName: `file-${id}.csv`, importedAt: '2026-12-10 03:00:00' }
}

function renderWith(sources: EntryImportSource[] | null) {
  const openSource = vi.fn()
  const dialog = <EntryDetailDialog entry={entry} accounts={[]} members={[]} counterparties={[]} batches={[]} projects={[]} onClose={() => {}} />
  render(
    sources === null ? (
      dialog
    ) : (
      <EntryImportSourcesContext.Provider value={{ findSources: () => sources, openSource }}>{dialog}</EntryImportSourcesContext.Provider>
    ),
  )
  return { openSource }
}

describe('EntryDetailDialog の取込元', () => {
  it('取込元のファイル名をリンクとして出し、押すとその証憑を開く', async () => {
    const { openSource } = renderWith([src(5)])
    fireEvent.click(await screen.findByRole('button', { name: 'file-5.csv' }))
    expect(openSource).toHaveBeenCalledWith(5)
  })

  it('ファイル名の下に取込日時を出す', async () => {
    renderWith([src(5)])
    await screen.findByRole('button', { name: 'file-5.csv' })
    expect(screen.getByText(/に取込$/)).toBeInTheDocument()
  })

  it('4件以上あるときは3件までを出し、残りは「ほかN件」にまとめる', async () => {
    renderWith([src(1), src(2), src(3), src(4), src(5)])
    await screen.findByRole('button', { name: 'file-1.csv' })
    expect(screen.getByRole('button', { name: 'file-3.csv' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'file-4.csv' })).not.toBeInTheDocument()
    expect(screen.getByText('ほか2件')).toBeInTheDocument()
  })

  it('取込元が無い仕訳には「取込元」の項目を出さない', async () => {
    renderWith([])
    await Promise.resolve()
    expect(screen.queryByText('取込元')).not.toBeInTheDocument()
  })

  it('文脈が無ければ「取込元」を出さない', () => {
    renderWith(null)
    expect(screen.queryByText('取込元')).not.toBeInTheDocument()
  })
})
