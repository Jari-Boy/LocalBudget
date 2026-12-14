/**
 * 仕訳の行操作(journalRowOps、計画Issue #397)の単体テスト。仕訳の行エディタと一覧のインライン編集が共有する、
 * 行の選択・コピー・上書き貼り付け・挿入・削除の純粋関数を検証する:
 * (1)選択の切替(クリック・Ctrl+クリックの追加・Shift+クリックの範囲は同じ側の列の中だけ)、
 * (2)削除は固定行を消さず、借方・貸方の最低1行を割る削除は止める、
 * (3)上書き貼り付けは、貼り付け先の行の側(借方/貸方)になり、1行のコピーは選択した全行へ、複数行は順に上書きして余りを選択行の下へ足す。固定行は上書きしない、
 * (4)貼り付けた行は、貼り付け先の科目で持てない取引先・精算バッチを外し、科目に既定の世帯メンバーがあればそれにする、
 * (5)挿入は、最後の選択行の下に、その行と同じ側の新しい行として足す。
 * 外部依存なし(DB・DOM不使用)。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../../domain/account/Account'
import type { JournalEditorLine } from './JournalEntryEditor'
import type { JournalEntryFormLine } from './journalEntryFormLine'
import { copyRows, deleteRows, insertRows, overwriteRows, selectRow } from './journalRowOps'

function account(id: number, category: Account['category'], extra: Partial<Account> = {}): Account {
  return {
    id,
    category,
    name: `科目${id}`,
    isReconcilable: false,
    hasExternalStatement: false,
    isActive: true,
    isSystemManaged: false,
    autoBalanceAdjustment: true,
    householdMemberId: null,
    accountGroupId: null,
    sortOrder: 0,
    createdAt: '',
    updatedAt: '',
    ...extra,
  }
}

/** 1=費用, 2=負債, 3=費用(既定メンバー7), 4=立替金(システム管理の資産。精算バッチを持てる) */
const accountById = new Map<number, Account>([
  [1, account(1, 'expense')],
  [2, account(2, 'liability')],
  [3, account(3, 'expense', { householdMemberId: 7 })],
  [4, account(4, 'asset', { isSystemManaged: true })],
])

function row(key: number, side: 'debit' | 'credit', extra: Partial<JournalEntryFormLine> = {}): JournalEditorLine {
  return {
    key,
    line: { accountId: 1, side, amountInput: String(key * 100), projectId: null, householdMemberId: 1, counterpartyId: null, ...extra },
  }
}

const keys = (lines: readonly JournalEditorLine[]) => lines.map((l) => l.key)

describe('selectRow(行の選択)', () => {
  const lines = [row(1, 'debit'), row(2, 'debit'), row(3, 'debit'), row(4, 'credit'), row(5, 'credit')]

  it('ふつうのクリックは、その行だけを選び、選んでいる行をもう一度押すと解除する', () => {
    const first = selectRow({ selected: new Set(), anchor: null }, lines, 2, {})
    expect([...first.selected]).toEqual([2])
    expect(first.anchor).toBe(2)
    const again = selectRow(first, lines, 2, {})
    expect([...again.selected]).toEqual([])
  })

  it('別の行を押すと、選びなおす(前の選択は外れる)', () => {
    const state = selectRow({ selected: new Set([1]), anchor: 1 }, lines, 3, {})
    expect([...state.selected]).toEqual([3])
  })

  it('Ctrl(またはCmd)+クリックは、選択に足す・外す', () => {
    const added = selectRow({ selected: new Set([1]), anchor: 1 }, lines, 4, { additive: true })
    expect([...added.selected].sort()).toEqual([1, 4])
    const removed = selectRow(added, lines, 1, { additive: true })
    expect([...removed.selected]).toEqual([4])
  })

  it('Shift+クリックは、起点から押した行まで、同じ側の列の行を範囲で選ぶ', () => {
    const state = selectRow({ selected: new Set([1]), anchor: 1 }, lines, 3, { range: true })
    expect([...state.selected].sort()).toEqual([1, 2, 3])
  })

  it('Shift+クリックで、起点と違う側の行を押したときは、押した行だけを選ぶ', () => {
    const state = selectRow({ selected: new Set([1]), anchor: 1 }, lines, 5, { range: true })
    expect([...state.selected]).toEqual([5])
  })
})

describe('copyRows', () => {
  it('選択した行を、画面上の並び(lines の順)で返し、確定済み明細のid(lineId)は持ち込まない', () => {
    const lines = [row(1, 'debit', { lineId: 11 }), row(2, 'credit', { lineId: 12 }), row(3, 'debit', { lineId: 13 })]
    const clip = copyRows(lines, new Set([3, 1]))
    expect(clip.map((l) => l.amountInput)).toEqual(['100', '300'])
    expect(clip.every((l) => l.lineId === undefined)).toBe(true)
  })
})

describe('deleteRows(行の削除)', () => {
  const lines = [row(1, 'debit'), row(2, 'debit'), row(3, 'credit')]

  it('選択した行を消す', () => {
    const result = deleteRows(lines, new Set([2]), [])
    expect(result.blocked).toBeNull()
    expect(keys(result.lines)).toEqual([1, 3])
  })

  it('借方・貸方のどちらかを0行にする削除は止めて、何も消さない', () => {
    const result = deleteRows(lines, new Set([3]), [])
    expect(result.blocked).toBe('min-rows')
    expect(keys(result.lines)).toEqual([1, 2, 3])
    const both = deleteRows(lines, new Set([1, 2]), [])
    expect(both.blocked).toBe('min-rows')
  })

  it('固定行は消さない(ほかの選択行は消す)', () => {
    const result = deleteRows(lines, new Set([1, 2]), [1])
    expect(result.blocked).toBeNull()
    expect(keys(result.lines)).toEqual([1, 3])
  })
})

describe('overwriteRows(上書き貼り付け)', () => {
  const ctx = { accountById, lockedKeys: [] as number[] }

  it('貼り付け先の行の側(借方/貸方)になる。貸方の行を借方の行へ上書きしても借方の行のまま', () => {
    const lines = [row(1, 'debit'), row(2, 'credit', { amountInput: '9999' })]
    const clip = copyRows(lines, new Set([2]))
    const result = overwriteRows({ lines, selected: new Set([1]), clip, ...ctx })
    expect(result.lines[0].line.side).toBe('debit')
    expect(result.lines[0].line.amountInput).toBe('9999')
    expect(result.lines[0].key).toBe(1)
    expect([...result.selected]).toEqual([1])
  })

  it('1行のコピーは、選択した全行へ上書きする', () => {
    const lines = [row(1, 'debit'), row(2, 'debit'), row(3, 'credit', { amountInput: '777' })]
    const clip = copyRows(lines, new Set([3]))
    const result = overwriteRows({ lines, selected: new Set([1, 2]), clip, ...ctx })
    expect(result.lines.map((l) => l.line.amountInput)).toEqual(['777', '777', '777'])
    expect(result.lines.map((l) => l.line.side)).toEqual(['debit', 'debit', 'credit'])
  })

  it('複数行のコピーは、選択行へ順に上書きし、余りは最後の選択行の下に、その行と同じ側で足す', () => {
    const lines = [row(1, 'debit'), row(2, 'credit', { amountInput: '20' }), row(3, 'credit', { amountInput: '30' }), row(4, 'credit', { amountInput: '40' })]
    const clip = copyRows(lines, new Set([2, 3, 4]))
    const result = overwriteRows({ lines, selected: new Set([1]), clip, ...ctx })
    expect(result.lines.map((l) => [l.line.side, l.line.amountInput])).toEqual([
      ['debit', '20'],
      ['debit', '30'],
      ['debit', '40'],
      ['credit', '20'],
      ['credit', '30'],
      ['credit', '40'],
    ])
    // 足した行には新しい key が付き、全て選択される
    expect(new Set(keys(result.lines)).size).toBe(6)
    expect(result.selected.size).toBe(3)
  })

  it('選択のほうがコピーより多いときは、余った選択行は変えない', () => {
    const lines = [row(1, 'debit'), row(2, 'debit'), row(3, 'debit'), row(4, 'credit', { amountInput: '4' }), row(5, 'credit', { amountInput: '5' })]
    const clip = copyRows(lines, new Set([4, 5]))
    const result = overwriteRows({ lines, selected: new Set([1, 2, 3]), clip, ...ctx })
    expect(result.lines.slice(0, 3).map((l) => l.line.amountInput)).toEqual(['4', '5', '300'])
  })

  it('固定行は上書きしない。選択がすべて固定行なら何も変えない', () => {
    const lines = [row(1, 'debit'), row(2, 'credit', { amountInput: '2' })]
    const clip = copyRows(lines, new Set([2]))
    const result = overwriteRows({ lines, selected: new Set([1]), clip, accountById, lockedKeys: [1] })
    expect(result.lines).toBe(lines)
  })

  it('上書きした行は、貼り付け先の確定済み明細のid(lineId)を保つ', () => {
    const lines = [row(1, 'debit', { lineId: 11 }), row(2, 'credit', { lineId: 12, amountInput: '2' })]
    const clip = copyRows(lines, new Set([2]))
    const result = overwriteRows({ lines, selected: new Set([1]), clip, ...ctx })
    expect(result.lines[0].line.lineId).toBe(11)
  })

  it('取引先を持てない科目の行にそのコピーを貼ると、取引先を外す。持てる科目なら残す', () => {
    const lines = [row(1, 'debit', { accountId: 2 }), row(2, 'debit', { accountId: 1 }), row(3, 'credit', { counterpartyId: 5 })]
    const clip = copyRows(lines, new Set([3]))
    // 3行目(科目1=費用、取引先5)を、科目2(負債)の行1へ: 科目も貼られるので、科目1=費用のまま取引先が残る
    const result = overwriteRows({ lines, selected: new Set([1]), clip, ...ctx })
    expect(result.lines[0].line.accountId).toBe(1)
    expect(result.lines[0].line.counterpartyId).toBe(5)
  })

  it('コピーした行の科目が取引先を持てない科目なら、取引先は外れる', () => {
    const lines = [row(1, 'debit'), row(2, 'credit', { accountId: 2, counterpartyId: 5 })]
    const clip = copyRows(lines, new Set([2]))
    const result = overwriteRows({ lines, selected: new Set([1]), clip, ...ctx })
    expect(result.lines[0].line.counterpartyId).toBeNull()
  })

  it('精算バッチは、バッチを持てる科目(立替金・未払金)のときだけ残す', () => {
    const lines = [row(1, 'debit'), row(2, 'credit', { accountId: 4, settlementBatchId: 9 }), row(3, 'credit', { accountId: 1, settlementBatchId: 9 })]
    const toTaggable = overwriteRows({ lines, selected: new Set([1]), clip: copyRows(lines, new Set([2])), ...ctx })
    expect(toTaggable.lines[0].line.settlementBatchId).toBe(9)
    const toPlain = overwriteRows({ lines, selected: new Set([1]), clip: copyRows(lines, new Set([3])), ...ctx })
    expect(toPlain.lines[0].line.settlementBatchId).toBeNull()
  })

  it('科目に既定の世帯メンバーがあれば、貼った行の世帯メンバーはその既定値にする', () => {
    const lines = [row(1, 'debit'), row(2, 'credit', { accountId: 3, householdMemberId: 1 })]
    const result = overwriteRows({ lines, selected: new Set([1]), clip: copyRows(lines, new Set([2])), ...ctx })
    expect(result.lines[0].line.householdMemberId).toBe(7)
  })

  it('選択がない・コピーがないときは、何も変えない', () => {
    const lines = [row(1, 'debit'), row(2, 'credit')]
    expect(overwriteRows({ lines, selected: new Set(), clip: copyRows(lines, new Set([1])), ...ctx }).lines).toBe(lines)
    expect(overwriteRows({ lines, selected: new Set([1]), clip: [], ...ctx }).lines).toBe(lines)
  })
})

describe('insertRows(下に挿入)', () => {
  it('最後の選択行の下に、その行と同じ側の新しい行(新しい key)として足し、足した行を選択する', () => {
    const lines = [row(1, 'debit'), row(2, 'debit'), row(3, 'credit', { amountInput: '3' })]
    const clip = copyRows(lines, new Set([3]))
    const result = insertRows({ lines, selected: new Set([1]), clip, accountById, lockedKeys: [] })
    expect(result.lines.map((l) => [l.line.side, l.line.amountInput])).toEqual([
      ['debit', '100'],
      ['debit', '3'],
      ['debit', '200'],
      ['credit', '3'],
    ])
    expect(result.selected.size).toBe(1)
    expect(new Set(keys(result.lines)).size).toBe(4)
  })

  it('選択がない・コピーがないときは、何も変えない', () => {
    const lines = [row(1, 'debit'), row(2, 'credit')]
    expect(insertRows({ lines, selected: new Set(), clip: copyRows(lines, new Set([1])), accountById, lockedKeys: [] }).lines).toBe(lines)
    expect(insertRows({ lines, selected: new Set([1]), clip: [], accountById, lockedKeys: [] }).lines).toBe(lines)
  })
})
