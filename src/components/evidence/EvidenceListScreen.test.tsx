// @vitest-environment jsdom
/**
 * 証憑の一覧画面(EvidenceListScreen、計画Issue #417)のテスト。
 * 取込バッチが新しい順に並ぶこと、0件の案内、取込先・ファイル名での絞り込み、
 * 開く操作、選択した分/絞り込み全件の原本CSVをZIPでまとめて落とせること(ファイル名の重複を避ける)を検証する。
 * 外部依存: なし。取込バッチのリポジトリとダウンロード関数は偽物(スタブ)を渡す。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StatementImportBatch } from '../../domain/statement-import/StatementImportBatch'
import i18n from '../../infrastructure/i18n/i18n'
import { EvidenceListScreen } from './EvidenceListScreen'

afterEach(cleanup)

function batch(over: Partial<StatementImportBatch> & { id: number }): StatementImportBatch {
  return {
    targetAccountId: 1,
    targetAccountName: 'Visaカード',
    mappingLabel: '三井住友カード',
    ownerMemberName: null,
    fileName: `meisai-${over.id}.csv`,
    fileSize: 1000,
    encoding: 'Shift_JIS',
    fileSha256: 'a'.repeat(64),
    csvRowCount: 10,
    lineCount: 8,
    importedAt: '2026-12-10 03:00:00',
    ...over,
  }
}

const BATCHES = [
  batch({ id: 1, importedAt: '2026-11-01 01:00:00', fileName: 'old.csv' }),
  batch({ id: 2, importedAt: '2026-12-10 03:00:00', fileName: 'new.csv', targetAccountId: 2, targetAccountName: '銀行普通' }),
]

function setup(batches: StatementImportBatch[] = BATCHES) {
  const repository = {
    findAll: vi.fn(() => batches),
    findContent: vi.fn((id: number) => new TextEncoder().encode(`content-${id}`)),
  }
  const onOpen = vi.fn()
  const download = vi.fn()
  render(
    <I18nextProvider i18n={i18n}>
      <EvidenceListScreen statementImportBatchRepository={repository} onOpenBatch={onOpen} downloadFile={download} />
    </I18nextProvider>,
  )
  return { repository, onOpen, download }
}

describe('EvidenceListScreen', () => {
  it('取込バッチを新しい順に並べ、ファイル名・取込先・行数を出す', async () => {
    setup()
    await screen.findByText('new.csv')
    const rows = screen.getAllByRole('row')
    expect(within(rows[1]).getByText('new.csv')).toBeInTheDocument()
    expect(within(rows[1]).getByText('銀行普通')).toBeInTheDocument()
    expect(within(rows[2]).getByText('old.csv')).toBeInTheDocument()
    expect(within(rows[2]).getByText(/8.*10/)).toBeInTheDocument()
  })

  it('取込が1件もないときは、案内を出す', async () => {
    setup([])
    expect(await screen.findByText(/取り込んだCSVはまだありません/)).toBeInTheDocument()
  })

  it('ファイル名で絞り込める', async () => {
    setup()
    await screen.findByText('new.csv')
    fireEvent.change(screen.getByRole('textbox', { name: 'ファイル名' }), { target: { value: 'old' } })
    expect(screen.queryByText('new.csv')).not.toBeInTheDocument()
    expect(screen.getByText('old.csv')).toBeInTheDocument()
  })

  it('取込先で絞り込める', async () => {
    setup()
    await screen.findByText('new.csv')
    fireEvent.change(screen.getByRole('combobox', { name: '取込先' }), { target: { value: '2' } })
    expect(screen.queryByText('old.csv')).not.toBeInTheDocument()
    expect(screen.getByText('new.csv')).toBeInTheDocument()
  })

  it('「開く」でそのバッチの詳細に移る', async () => {
    const { onOpen } = setup()
    const row = (await screen.findByText('old.csv')).closest('tr') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: '開く' }))
    expect(onOpen).toHaveBeenCalledWith(1)
  })

  it('選択したバッチの原本CSVを、ZIPにまとめてダウンロードする', async () => {
    const { download } = setup()
    const row = (await screen.findByText('old.csv')).closest('tr') as HTMLElement
    fireEvent.click(within(row).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /選択した1件をZIPでダウンロード/ }))
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1))
    const [name, bytes, mime] = download.mock.calls[0]
    expect(name).toMatch(/^証憑_\d{8}\.zip$/)
    expect(mime).toBe('application/zip')
    expect(new TextDecoder().decode(bytes as Uint8Array)).toContain('content-1')
    expect(new TextDecoder().decode(bytes as Uint8Array)).not.toContain('content-2')
  })

  it('何も選ばずに押すと、絞り込み中の全件がZIPに入る', async () => {
    const { download } = setup()
    await screen.findByText('new.csv')
    fireEvent.click(screen.getByRole('button', { name: /絞り込み中の2件をZIPでダウンロード/ }))
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1))
    const text = new TextDecoder().decode(download.mock.calls[0][1] as Uint8Array)
    expect(text).toContain('content-1')
    expect(text).toContain('content-2')
  })

  it('同じファイル名のCSVが複数あっても、ZIP内で名前が重ならない', async () => {
    const { download } = setup([batch({ id: 1, fileName: 'same.csv' }), batch({ id: 2, fileName: 'same.csv' })])
    await screen.findAllByText('same.csv')
    fireEvent.click(screen.getByRole('button', { name: /ZIPでダウンロード/ }))
    await waitFor(() => expect(download).toHaveBeenCalled())
    const text = new TextDecoder().decode(download.mock.calls[0][1] as Uint8Array)
    expect(text).toContain('same.csv')
    expect(text).toContain('same (2).csv')
  })
})
