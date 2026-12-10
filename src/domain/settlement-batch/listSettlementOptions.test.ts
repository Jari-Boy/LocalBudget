/**
 * listSettlementOptions(精算タブの作業画面で、向きのカードに出す「科目×世帯メンバー」の選択肢を求める純粋関数、
 * 計画Issue #362)のユニットテスト。残高が0でない組ごとに1つの選択肢になり、並びは世帯メンバーごと(同じ人の中は
 * 未収金→未払金)で、既定の選択は従来どおり「未収金を先に、その方向で最初に残高があるメンバー」になることを検証する。
 * 残高が残る組が無いときは、方向ごとに1つずつ(残高0)に戻す。DB非依存の純粋関数。
 */
import { describe, expect, it } from 'vitest'
import type { SettlementBatch } from './SettlementBatch'
import type { SettlementBatchSummary, SettlementDirectionSummary } from './summarizeSettlementBatch'
import { defaultSettlementOption, listSettlementOptions } from './listSettlementOptions'

const batch: SettlementBatch = {
  id: 1,
  name: 'バッチ',
  type: 'expense_splitting',
  householdMemberId: 1,
  otherHouseholdMemberId: 2,
  counterpartyId: null,
  isActive: true,
  settlementBatchGroupId: null,
  sortOrder: 0,
  createdAt: '',
  updatedAt: '',
}

function direction(
  d: 'advance' | 'payable',
  breakdown: { householdMemberId: number | null; balance: number }[],
): SettlementDirectionSummary {
  return {
    direction: d,
    accountId: d === 'advance' ? 10 : 20,
    hasLines: breakdown.length > 0,
    balance: breakdown.reduce((sum, b) => sum + b.balance, 0),
    breakdown,
  }
}

function summary(advance: SettlementDirectionSummary, payable: SettlementDirectionSummary): SettlementBatchSummary {
  return { batch, advance, payable, hasLines: advance.hasLines || payable.hasLines, isSettled: false, offsets: [] }
}

describe('listSettlementOptions', () => {
  it('夫・妻とも未収金と未払金を持つと、4つの選択肢が世帯メンバーごと(未収金→未払金)に並ぶ', () => {
    const s = summary(
      direction('advance', [
        { householdMemberId: 2, balance: 1200 },
        { householdMemberId: 1, balance: 3000 },
      ]),
      direction('payable', [
        { householdMemberId: 2, balance: 3000 },
        { householdMemberId: 1, balance: 1200 },
      ]),
    )

    expect(listSettlementOptions(s)).toEqual([
      { direction: 'advance', householdMemberId: 1, balance: 3000 },
      { direction: 'payable', householdMemberId: 1, balance: 1200 },
      { direction: 'advance', householdMemberId: 2, balance: 1200 },
      { direction: 'payable', householdMemberId: 2, balance: 3000 },
    ])
  })

  it('残高が0の組は選択肢に出さない', () => {
    const s = summary(
      direction('advance', [
        { householdMemberId: 1, balance: 3000 },
        { householdMemberId: 2, balance: 0 },
      ]),
      direction('payable', [{ householdMemberId: 2, balance: 3000 }]),
    )

    expect(listSettlementOptions(s)).toEqual([
      { direction: 'advance', householdMemberId: 1, balance: 3000 },
      { direction: 'payable', householdMemberId: 2, balance: 3000 },
    ])
  })

  it('負の残高(相手へ返す向きの割勘)の組も、残高が0でなければ選択肢に出す', () => {
    const s = summary(direction('advance', [{ householdMemberId: 2, balance: -500 }]), direction('payable', []))

    expect(listSettlementOptions(s)).toEqual([{ direction: 'advance', householdMemberId: 2, balance: -500 }])
  })

  it('世帯メンバーが無い行(メンバーnull)の残高は、対象者にできないので選択肢にしない(バッチの組のメンバーで残高0に戻す)', () => {
    const s = summary(direction('advance', [{ householdMemberId: null, balance: 700 }]), direction('payable', []))

    expect(listSettlementOptions(s)).toEqual([
      { direction: 'advance', householdMemberId: 1, balance: 0 },
      { direction: 'payable', householdMemberId: 1, balance: 0 },
    ])
  })

  it('残高が残る組が無いときは、明細のある方向ごとに残高0の選択肢を1つずつ返す', () => {
    const s = summary(
      direction('advance', [{ householdMemberId: 2, balance: 0 }]),
      direction('payable', [{ householdMemberId: 1, balance: 0 }]),
    )

    expect(listSettlementOptions(s)).toEqual([
      { direction: 'advance', householdMemberId: 2, balance: 0 },
      { direction: 'payable', householdMemberId: 1, balance: 0 },
    ])
  })

  it('明細がまったく無いときは、バッチの組の世帯メンバーで方向ごとに残高0の選択肢を返す', () => {
    const s = summary(direction('advance', []), direction('payable', []))

    expect(listSettlementOptions(s)).toEqual([
      { direction: 'advance', householdMemberId: 1, balance: 0 },
      { direction: 'payable', householdMemberId: 1, balance: 0 },
    ])
  })
})

describe('defaultSettlementOption', () => {
  it('未収金の選択肢があれば、その中の最初の世帯メンバーを既定にする(従来の挙動)', () => {
    const options = [
      { direction: 'payable' as const, householdMemberId: 1, balance: 1200 },
      { direction: 'advance' as const, householdMemberId: 2, balance: 1200 },
      { direction: 'advance' as const, householdMemberId: 3, balance: 900 },
    ]

    expect(defaultSettlementOption(options)).toEqual({ direction: 'advance', householdMemberId: 2, balance: 1200 })
  })

  it('未収金の選択肢が無ければ、先頭の選択肢を既定にする', () => {
    const options = [{ direction: 'payable' as const, householdMemberId: 1, balance: 1200 }]

    expect(defaultSettlementOption(options)).toEqual(options[0])
  })

  it('選択肢が無ければundefinedを返す', () => {
    expect(defaultSettlementOption([])).toBeUndefined()
  })
})
