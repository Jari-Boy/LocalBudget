// @vitest-environment jsdom
/**
 * 下書きタブ(SplitDraftsTab、計画Issue #410)のコンポーネントテスト。
 * 下書きが保存日時の新しい順に、種類(一時保存・取り消し)・案件・摘要・選んだ行・分担・合計つきで出ること、
 * 「再開」で下書きを渡して呼ぶこと、「破棄」は2回押し(やめる・本当に破棄する)で下書きを削除して読み直すこと、
 * 下書きが無いときの文言、150件ずつのページ送りを、偽Repository(vi.fn)で検証する。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../../infrastructure/i18n/i18n'
import type { ExpenseSplitDraft } from '../../domain/expense-splitting/ExpenseSplitDraft'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { SplitDraftsTab } from './SplitDraftsTab'

afterEach(cleanup)

function draft(id: number, overrides: Partial<ExpenseSplitDraft> = {}, memo = `摘要${id}`): ExpenseSplitDraft {
  return {
    id,
    origin: 'manual',
    createdAt: '2026-12-16 00:00:00',
    updatedAt: '2026-12-16 00:12:00',
    snapshot: {
      version: 1,
      sourceLineIds: [1, 2],
      allocationMode: 'ratio',
      participants: [],
      caseGroupId: 3,
      batchPicks: {},
      memo,
      bookkeeperMemberId: null,
      summary: { caseName: '12月の外食', memo, partnerLabel: '夫 50% / 妻 50%', totalAmount: 4800 },
    },
    ...overrides,
  }
}

function setup(drafts: ExpenseSplitDraft[]) {
  const repositories = { expenseSplitDraftRepository: { delete: vi.fn(async () => {}) } }
  const onChanged = vi.fn(async () => {})
  const onResume = vi.fn()
  render(<SplitDraftsTab drafts={drafts} repositories={repositories as never} onChanged={onChanged} onResume={onResume} />)
  return { repositories, onChanged, onResume }
}

describe('SplitDraftsTab', () => {
  it('下書きを、種類・案件・摘要・選んだ行・分担・合計つきで出す', () => {
    setup([draft(1, { origin: 'cancelled' }, '焼肉')])

    const row = screen.getByRole('row', { name: /焼肉/ })
    expect(within(row).getByText('取り消し')).toBeInTheDocument()
    expect(within(row).getByText('12月の外食')).toBeInTheDocument()
    expect(within(row).getByText('2行')).toBeInTheDocument()
    expect(within(row).getByText('夫 50% / 妻 50%')).toBeInTheDocument()
    expect(within(row).getByText(formatCurrency(4800, 'JPY'))).toBeInTheDocument()
  })

  it('一覧の見出しは「保存した日時・種類・案件・摘要・選んだ行・分担・合計・操作」の順', () => {
    setup([draft(1)])

    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      '保存した日時', '種類', '案件', '摘要', '選んだ行', '分担', '合計', '操作',
    ])
  })

  it('再開した下書きは、記録すると消えることを説明文で示す', () => {
    setup([draft(1)])

    expect(screen.getByText(/再開した下書きは、割勘を記録すると消えます/)).toBeInTheDocument()
  })

  it('「再開」を押すと、その下書きを渡して呼ぶ', () => {
    const { onResume } = setup([draft(1), draft(2)])

    fireEvent.click(within(screen.getByRole('row', { name: /摘要2/ })).getByRole('button', { name: '再開' }))

    expect(onResume).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }))
  })

  it('「破棄」は2回押しで、1回目では削除せず、2回目で削除して読み直す', async () => {
    const { repositories, onChanged } = setup([draft(1)])

    fireEvent.click(screen.getByRole('button', { name: '破棄' }))
    expect(repositories.expenseSplitDraftRepository.delete).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '本当に破棄する' }))

    await waitFor(() => expect(repositories.expenseSplitDraftRepository.delete).toHaveBeenCalledWith(1))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })

  it('「やめる」で破棄の確認を取りやめる', () => {
    const { repositories } = setup([draft(1)])

    fireEvent.click(screen.getByRole('button', { name: '破棄' }))
    fireEvent.click(screen.getByRole('button', { name: 'やめる' }))

    expect(screen.getByRole('button', { name: '破棄' })).toBeInTheDocument()
    expect(repositories.expenseSplitDraftRepository.delete).not.toHaveBeenCalled()
  })

  it('下書きが無いときは、その旨を出す', () => {
    setup([])

    expect(screen.getByText('下書きはありません')).toBeInTheDocument()
  })

  it('150件を超えるときは、先頭の150件だけを出し、ページ送りで残りへ移れる', () => {
    setup(Array.from({ length: 160 }, (_, i) => draft(i + 1)))

    expect(screen.getAllByRole('button', { name: '再開' })).toHaveLength(150)
    fireEvent.click(within(screen.getByRole('navigation', { name: 'ページ送り(表の上)' })).getByRole('button', { name: '次のページ' }))
    expect(screen.getAllByRole('button', { name: '再開' })).toHaveLength(10)
  })
})
