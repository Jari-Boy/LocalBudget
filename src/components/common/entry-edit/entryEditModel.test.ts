/**
 * 「仕訳を編集」ダイアログの、画面に依存しない部分(entryEditModel、計画Issue #378・#382)のテスト。
 * 外部依存はなし(DB・DOMを使わない純粋関数だけを検証する)。
 * 仕訳を入力欄の値へ変換すること、入力欄の値から保存用の入力を組み立てて検証すること、編集の有無の判定を検証する。
 */
import { describe, expect, it } from 'vitest'
import type { JournalEntry, JournalLine } from '../../../domain/journal/JournalEntry'
import {
  buildEditorValueFromEntry,
  buildEntryUpdateInput,
  isEditorValueDirty,
} from './entryEditModel'

function line(id: number, entryId: number, side: 'debit' | 'credit', accountId: number, amount: number): JournalLine {
  return {
    id,
    journalEntryId: entryId,
    accountId,
    projectId: null,
    householdMemberId: 1,
    counterpartyId: null,
    settlementBatchId: null,
    side,
    amount,
    createdAt: '',
  }
}

function entry(id: number, memo: string | null, lines: JournalLine[]): JournalEntry {
  return {
    id,
    entryDate: '2026-10-05',
    memo,
    comment: 'コメント',
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: 1,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '',
    updatedAt: '',
    lines,
  }
}

const original = entry(1, 'ランチ', [line(11, 1, 'debit', 1, 1200), line(12, 1, 'credit', 2, 1200)])

describe('buildEditorValueFromEntry', () => {
  it('仕訳の取引日・摘要・コメント・起票者・明細を、入力欄の値に変換する', () => {
    const value = buildEditorValueFromEntry(original)
    expect(value.entryDate).toBe('2026-10-05')
    expect(value.memo).toBe('ランチ')
    expect(value.comment).toBe('コメント')
    expect(value.householdMemberId).toBe(1)
    expect(value.lines).toHaveLength(2)
    expect(value.lines[0].line).toMatchObject({ lineId: 11, accountId: 1, side: 'debit', amountInput: '1200' })
  })

  it('摘要・コメントがnullなら空文字にする', () => {
    const value = buildEditorValueFromEntry({ ...entry(2, null, original.lines), comment: null })
    expect(value.memo).toBe('')
    expect(value.comment).toBe('')
  })

  it('明細ごとに重複しない行のkeyを振る', () => {
    const keys = buildEditorValueFromEntry(original).lines.map((l) => l.key)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('buildEntryUpdateInput', () => {
  it('変更なしの入力欄の値から、行のid・精算バッチのタグを保った保存用の入力を組み立てる', () => {
    const result = buildEntryUpdateInput(buildEditorValueFromEntry(original))
    expect(result).toEqual({
      ok: true,
      input: {
        entryDate: '2026-10-05',
        memo: 'ランチ',
        comment: 'コメント',
        householdMemberId: 1,
        lines: [
          expect.objectContaining({ id: 11, accountId: 1, side: 'debit', amount: 1200 }),
          expect.objectContaining({ id: 12, accountId: 2, side: 'credit', amount: 1200 }),
        ],
      },
    })
  })

  it('摘要・コメントが空ならnullにして保存する(コメントを消せる)', () => {
    const value = { ...buildEditorValueFromEntry(original), memo: '', comment: '' }
    const result = buildEntryUpdateInput(value)
    expect(result.ok && result.input.memo).toBeNull()
    expect(result.ok && result.input.comment).toBeNull()
  })

  it('金額が1以上の整数でないとエラーにする', () => {
    const value = buildEditorValueFromEntry(original)
    value.lines[0].line.amountInput = '0'
    expect(buildEntryUpdateInput(value)).toEqual({ ok: false, error: '金額には1以上の整数を入力してください。' })
  })

  it('科目が未選択の行があるとエラーにする', () => {
    const value = buildEditorValueFromEntry(original)
    value.lines[0].line.accountId = null
    const result = buildEntryUpdateInput(value)
    expect(result.ok).toBe(false)
  })

  it('貸借が合わないと差額つきのエラーにする', () => {
    const value = buildEditorValueFromEntry(original)
    value.lines[0].line.amountInput = '1000'
    const result = buildEntryUpdateInput(value)
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain('差額')
  })

  it('起票者が未選択だとエラーにする', () => {
    const value = { ...buildEditorValueFromEntry(original), householdMemberId: null }
    expect(buildEntryUpdateInput(value)).toEqual({ ok: false, error: '起票者を選んでください' })
  })
})

describe('isEditorValueDirty', () => {
  it('同じ内容なら、行のkeyが違っても未編集とみなす', () => {
    expect(isEditorValueDirty(buildEditorValueFromEntry(original), buildEditorValueFromEntry(original))).toBe(false)
  })

  it('摘要を変えたら編集済みとみなす', () => {
    const edited = { ...buildEditorValueFromEntry(original), memo: '夕食' }
    expect(isEditorValueDirty(edited, buildEditorValueFromEntry(original))).toBe(true)
  })

  it('明細の金額を変えたら編集済みとみなす', () => {
    const edited = buildEditorValueFromEntry(original)
    edited.lines[0].line.amountInput = '1300'
    expect(isEditorValueDirty(edited, buildEditorValueFromEntry(original))).toBe(true)
  })
})

