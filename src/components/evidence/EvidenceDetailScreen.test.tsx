// @vitest-environment jsdom
/**
 * 証憑の詳細画面(EvidenceDetailScreen、計画Issue #417)のテスト。
 * 取込の記録(取込日時・取込先・ファイル)の表示、原本のハッシュ一致の表示、
 * 取り込んだ明細の表(取込時の値と、いまの仕訳の相手科目・状態[取込時のまま/編集/削除済み]・分割の表示)、
 * 仕訳を開く操作(削除済みは押せない)、原本CSVの表示(取込時の文字コードで)とダウンロードを検証する。
 * 外部依存: なし。リポジトリとダウンロード関数は偽物(スタブ)を渡す。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sha256Hex } from '../../domain/statement-import/sha256Hex'
import type { StatementImportBatch, StatementImportBatchLine } from '../../domain/statement-import/StatementImportBatch'
import i18n from '../../infrastructure/i18n/i18n'
import { EvidenceDetailScreen } from './EvidenceDetailScreen'

afterEach(cleanup)

const CONTENT = new TextEncoder().encode('利用日,利用店名,金額\n2026/11/28,セブン,500\n')

const BATCH: StatementImportBatch = {
  id: 7,
  targetAccountId: 10,
  targetAccountName: 'Visaカード',
  mappingLabel: '三井住友カード',
  ownerMemberName: '太郎',
  fileName: 'meisai.csv',
  fileSize: CONTENT.length,
  encoding: 'UTF-8',
  fileSha256: sha256Hex(CONTENT),
  csvRowCount: 3,
  lineCount: 3,
  importedAt: '2026-12-10 03:00:00',
}

const LINES: StatementImportBatchLine[] = [
  { id: 1, batchId: 7, rowOrder: 0, entryDate: '2026-11-28', description: 'セブン', amount: 500, journalEntryId: 101 },
  { id: 2, batchId: 7, rowOrder: 1, entryDate: '2026-11-29', description: 'ランチ', amount: 800, journalEntryId: 102 },
  { id: 3, batchId: 7, rowOrder: 2, entryDate: '2026-11-30', description: '消えた', amount: 300, journalEntryId: null },
]

const line = (accountId: number, side: 'debit' | 'credit', amount: number) => ({ accountId, side, amount })

// 101: 取込時のまま(負債カード: 貸方が増える。相手は食費100)
// 102: 相手科目が2行に分割され、金額は取込時のまま
const ENTRIES: Record<number, { entryDate: string; lines: ReturnType<typeof line>[] }> = {
  101: { entryDate: '2026-11-28', lines: [line(20, 'debit', 500), line(10, 'credit', 500)] },
  102: { entryDate: '2026-11-29', lines: [line(20, 'debit', 500), line(21, 'debit', 300), line(10, 'credit', 800)] },
}

function setup(over: { batch?: StatementImportBatch | null; content?: Uint8Array | null } = {}) {
  const batch = over.batch === undefined ? BATCH : over.batch
  const content = over.content === undefined ? CONTENT : over.content
  const repository = {
    findById: vi.fn(() => batch),
    findLines: vi.fn(() => LINES),
    findContent: vi.fn(() => content),
  }
  const journalEntryRepository = { findById: vi.fn((id: number) => ENTRIES[id] ?? null) }
  const accountRepository = {
    findById: vi.fn((id: number) => (id === 10 ? { id: 10, name: 'Visaカード', category: 'liability' as const } : null)),
    findAll: vi.fn(() => [
      { id: 10, name: 'Visaカード', category: 'liability' as const },
      { id: 20, name: '食費', category: 'expense' as const },
      { id: 21, name: '日用品', category: 'expense' as const },
    ]),
  }
  const onBack = vi.fn()
  const onOpenJournalEntry = vi.fn()
  const download = vi.fn()
  render(
    <I18nextProvider i18n={i18n}>
      <EvidenceDetailScreen
        batchId={7}
        statementImportBatchRepository={repository}
        journalEntryRepository={journalEntryRepository}
        accountRepository={accountRepository}
        onBack={onBack}
        onOpenJournalEntry={onOpenJournalEntry}
        downloadFile={download}
      />
    </I18nextProvider>,
  )
  return { onBack, onOpenJournalEntry, download }
}

describe('EvidenceDetailScreen', () => {
  it('取込の記録(ファイル名・取込先・マッピング・世帯メンバー)を出す', async () => {
    setup()
    expect(await screen.findByRole('heading', { name: 'meisai.csv' })).toBeInTheDocument()
    expect(screen.getByText('Visaカード')).toBeInTheDocument()
    expect(screen.getByText('三井住友カード')).toBeInTheDocument()
    expect(screen.getByText('太郎')).toBeInTheDocument()
  })

  it('原本のSHA-256が控えと一致すれば「ハッシュ一致」を出し、技術的な詳細にハッシュ値を畳んで置く', async () => {
    setup()
    expect(await screen.findByText('ハッシュ一致')).toBeInTheDocument()
    const details = screen.getByText('技術的な詳細').closest('details') as HTMLElement
    expect(details).not.toHaveAttribute('open')
    expect(within(details).getByText(BATCH.fileSha256)).toBeInTheDocument()
  })

  it('原本が控えと食い違えば「ハッシュ不一致」を出す', async () => {
    setup({ content: new TextEncoder().encode('改ざん') })
    expect(await screen.findByText('ハッシュ不一致')).toBeInTheDocument()
  })

  it('取り込んだ明細に、取込時の日付・摘要・金額と、いまの仕訳の相手科目を出す', async () => {
    setup()
    const row = (await screen.findByText('セブン')).closest('tr') as HTMLElement
    expect(within(row).getByText('2026-11-28')).toBeInTheDocument()
    expect(within(row).getByText('500')).toBeInTheDocument()
    expect(within(row).getByText('食費')).toBeInTheDocument()
    expect(within(row).getByText('取込時のまま')).toBeInTheDocument()
  })

  it('相手科目が複数に分かれた仕訳は「2行に分割」を付け、取込先の金額が同じなら取込時のままとする', async () => {
    setup()
    const row = (await screen.findByText('ランチ')).closest('tr') as HTMLElement
    expect(within(row).getByText('2行に分割')).toBeInTheDocument()
    expect(within(row).getByText('取込時のまま')).toBeInTheDocument()
  })

  it('仕訳が削除済みの行は、状態を出し、仕訳を見るを押せない', async () => {
    setup()
    const row = (await screen.findByText('消えた')).closest('tr') as HTMLElement
    expect(within(row).getByText('仕訳は削除済み')).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: '仕訳を見る' })).toBeDisabled()
  })

  it('「仕訳を見る」でその仕訳を開く', async () => {
    const { onOpenJournalEntry } = setup()
    const row = (await screen.findByText('セブン')).closest('tr') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: '仕訳を見る' }))
    expect(onOpenJournalEntry).toHaveBeenCalledWith(101)
  })

  it('原本CSVのタブで、取込時の内容をそのまま表示し、ダウンロードできる', async () => {
    const { download } = setup()
    await screen.findByText('セブン')
    fireEvent.click(screen.getByRole('button', { name: '原本CSV' }))
    expect(screen.getByText(/利用日,利用店名,金額/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '原本CSVをダウンロード' }))
    expect(download).toHaveBeenCalledWith('meisai.csv', CONTENT, 'text/csv')
  })

  it('一覧へ戻れる', async () => {
    const { onBack } = setup()
    await screen.findByText('セブン')
    fireEvent.click(screen.getByRole('button', { name: '証憑の一覧へ戻る' }))
    expect(onBack).toHaveBeenCalled()
  })

  it('存在しない証憑には、見つからない旨を出す', async () => {
    setup({ batch: null })
    expect(await screen.findByText('この証憑は見つかりません。')).toBeInTheDocument()
  })
})
