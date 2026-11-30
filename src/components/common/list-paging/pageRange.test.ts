/**
 * ページ番号式の一覧のページ区切り(clampPage・pageRange・pageNumbers)のユニットテスト。
 * 明細取込画面(計画Issue #263)から共通部品に移した(計画Issue #318)。仕訳一覧・割勘画面・明細取込が共通で使う。
 * 検証するのは、ページ番号を範囲に収めること、ページの範囲(開始・終了・表示用の番号)、ページ送りに並べる番号と「…」の省き方。
 * 外部依存はない(React・DB を使わない)。
 */
import { describe, expect, it } from 'vitest'
import { clampPage, pageNumbers, pageRange } from './pageRange'

describe('clampPage', () => {
  it('ページ番号を1〜ページ数の範囲に収める', () => {
    expect(clampPage(0, 5)).toBe(1)
    expect(clampPage(3, 5)).toBe(3)
    expect(clampPage(9, 5)).toBe(5)
  })

  it('ページ数が0(行が無い)のときは1にする', () => {
    expect(clampPage(4, 0)).toBe(1)
  })
})

describe('pageRange', () => {
  it('1ページ目は先頭から1ページ分の範囲を返し、ページ数は切り上げる', () => {
    expect(pageRange({ total: 120, page: 1, pageSize: 50 })).toEqual({ page: 1, pageCount: 3, start: 0, end: 50, from: 1, to: 50 })
  })

  it('最終ページは残りの件数だけを返す', () => {
    expect(pageRange({ total: 120, page: 3, pageSize: 50 })).toEqual({ page: 3, pageCount: 3, start: 100, end: 120, from: 101, to: 120 })
  })

  it('範囲外のページ番号は最終ページに収める(行が減ったとき)', () => {
    expect(pageRange({ total: 60, page: 9, pageSize: 50 }).page).toBe(2)
  })

  it('行が0件のときは範囲が空で、ページ数は0', () => {
    expect(pageRange({ total: 0, page: 1, pageSize: 50 })).toEqual({ page: 1, pageCount: 0, start: 0, end: 0, from: 0, to: 0 })
  })
})

describe('pageNumbers', () => {
  it('ページ数が少ないときは、すべての番号を並べる', () => {
    expect(pageNumbers(2, 5)).toEqual([1, 2, 3, 4, 5])
  })

  it('先頭に近いときは、先頭の数ページと最終ページの間を「…」で省く', () => {
    expect(pageNumbers(1, 8)).toEqual([1, 2, 3, 4, 'gap', 8])
  })

  it('途中のページでは、先頭・最終ページと、いまのページの前後を出して、離れた所は「…」で省く', () => {
    expect(pageNumbers(5, 10)).toEqual([1, 'gap', 4, 5, 6, 'gap', 10])
  })

  it('最終ページに近いときは、先頭と、最後の数ページを出す', () => {
    expect(pageNumbers(8, 8)).toEqual([1, 'gap', 5, 6, 7, 8])
  })

  it('ページが1つ(または0)のときは、番号を並べない', () => {
    expect(pageNumbers(1, 1)).toEqual([])
    expect(pageNumbers(1, 0)).toEqual([])
  })
})
