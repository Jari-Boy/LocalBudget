/**
 * splitDraftModel(割勘の下書きの一覧に出す値の組み立て、計画Issue #410)のユニットテスト。
 * 保存日時(SQLiteのUTCの文字列)を、利用者の現地時間の「MM/DD HH:mm」にすること、
 * 種類の表示(一時保存・取り消し)、案件・摘要が空のときの表示を検証する。DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { ExpenseSplitDraft } from '../../domain/expense-splitting/ExpenseSplitDraft'
import { draftOriginLabel, draftRowOf, formatDraftSavedAt } from './splitDraftModel'

const pad = (n: number) => String(n).padStart(2, '0')

function draft(overrides: Partial<ExpenseSplitDraft['snapshot']> = {}, origin: ExpenseSplitDraft['origin'] = 'manual'): ExpenseSplitDraft {
  return {
    id: 4,
    origin,
    createdAt: '2026-12-16 00:00:00',
    updatedAt: '2026-12-16 00:12:00',
    snapshot: {
      version: 1,
      sourceLineIds: [1, 2],
      allocationMode: 'ratio',
      participants: [],
      caseGroupId: 3,
      batchPicks: {},
      memo: '焼肉',
      bookkeeperMemberId: null,
      summary: { caseName: '12月の外食', memo: '焼肉', partnerLabel: '夫 50% / 妻 50%', totalAmount: 4800 },
      ...overrides,
    },
  }
}

describe('formatDraftSavedAt', () => {
  it('SQLiteのUTCの日時を、現地時間の「MM/DD HH:mm」にする', () => {
    const local = new Date(Date.UTC(2026, 11, 16, 0, 12, 0))

    expect(formatDraftSavedAt('2026-12-16 00:12:00')).toBe(
      `${pad(local.getMonth() + 1)}/${pad(local.getDate())} ${pad(local.getHours())}:${pad(local.getMinutes())}`,
    )
  })
})

describe('draftOriginLabel', () => {
  it('手動の保存は「一時保存」、取り消しからは「取り消し」', () => {
    expect(draftOriginLabel('manual')).toBe('一時保存')
    expect(draftOriginLabel('cancelled')).toBe('取り消し')
  })
})

describe('draftRowOf', () => {
  it('一覧の1行分(案件・摘要・選んだ行数・分担・合計)を、保存時の要約から作る', () => {
    expect(draftRowOf(draft())).toMatchObject({
      id: 4,
      caseName: '12月の外食',
      memo: '焼肉',
      lineCount: 2,
      partnerLabel: '夫 50% / 妻 50%',
      totalAmount: 4800,
      origin: 'manual',
    })
  })

  it('案件も摘要も空なら、案件は「-」、摘要は「(摘要なし)」と表示する', () => {
    const row = draftRowOf(draft({ summary: { caseName: '', memo: '', partnerLabel: '', totalAmount: 0 } }))

    expect(row.caseName).toBe('-')
    expect(row.memo).toBe('(摘要なし)')
  })
})
