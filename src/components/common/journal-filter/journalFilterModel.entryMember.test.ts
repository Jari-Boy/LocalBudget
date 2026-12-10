/**
 * 仕訳の絞り込みの「起票者」(entryMemberIds、計画Issue #355)の、UI値とJournalEntryFilterの相互変換・件数バッジ・
 * 借方貸方の切り替えとの関係(journalFilterModel)のユニットテスト。
 * 起票者は仕訳単位の軸なので、借方・貸方に分けて検索へ切り替えても条件が消えず、世帯メンバー軸とは別に数える。
 * DB・DOM非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import {
  countActiveConditions,
  getEntryMemberValues,
  setEntryMemberValues,
  toCombinedMode,
  toSplitMode,
} from './journalFilterModel'

describe('getEntryMemberValues / setEntryMemberValues', () => {
  it('起票者のIDを、選択ツリーの値(数値IDの文字列)の配列として取り出す', () => {
    expect(getEntryMemberValues({ entryMemberIds: [1, 3] })).toEqual(['1', '3'])
  })

  it('未指定のときは空配列を返す', () => {
    expect(getEntryMemberValues({})).toEqual([])
  })

  it('値の配列を、数値IDのentryMemberIdsとして書く', () => {
    expect(setEntryMemberValues({}, ['2', '5'])).toEqual({ entryMemberIds: [2, 5] })
  })

  it('空配列で起票者の指定を消し、ほかの条件は残す', () => {
    expect(setEntryMemberValues({ entryMemberIds: [1], memo: 'a' }, [])).toEqual({ memo: 'a' })
  })

  it('世帯メンバー(明細)の条件を書き換えない', () => {
    expect(setEntryMemberValues({ householdMemberIds: [4] }, ['1'])).toEqual({ householdMemberIds: [4], entryMemberIds: [1] })
  })
})

describe('起票者と件数バッジ・借方貸方の切り替え', () => {
  it('起票者を指定すると、有効な条件が1件増える', () => {
    expect(countActiveConditions({ entryMemberIds: [1, 2] })).toBe(1)
  })

  it('起票者と世帯メンバーは別の条件として数える', () => {
    expect(countActiveConditions({ entryMemberIds: [1], householdMemberIds: [2] })).toBe(2)
  })

  it('借方・貸方に分ける切り替えでも、起票者の条件は消えない', () => {
    expect(toSplitMode({ entryMemberIds: [1], householdMemberIds: [2] })).toEqual({ entryMemberIds: [1] })
  })

  it('まとめてに戻す切り替えでも、起票者の条件は消えない', () => {
    expect(toCombinedMode({ entryMemberIds: [1], debit: { householdMemberIds: [2] } })).toEqual({ entryMemberIds: [1] })
  })
})
