// @vitest-environment jsdom
/**
 * webSearchConsent(摘要のウェブ検索の初回確認の記録、計画Issue #334 項目4)のユニットテスト。
 * 確認済みかどうかを、このブラウザのlocalStorageだけに持つ(バックアップには含めない)。
 * localStorageが使えない環境では「確認済みでない」に倒れ、検索のたびに確認を出す(確認を飛ばす方向には倒さない)。
 * 外部依存: なし(jsdomのlocalStorageのみ)。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hasConfirmedWebSearch, markWebSearchConfirmed } from './webSearchConsent'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('webSearchConsent', () => {
  it('初期状態では確認済みでない', () => {
    expect(hasConfirmedWebSearch()).toBe(false)
  })

  it('確認済みにすると、以後は確認済みになる', () => {
    markWebSearchConfirmed()
    expect(hasConfirmedWebSearch()).toBe(true)
  })

  it('不正な値が入っていても確認済みとは見なさない', () => {
    localStorage.setItem('localbudget:web-search-confirmed', 'maybe')
    expect(hasConfirmedWebSearch()).toBe(false)
  })

  it('localStorageを読めない環境では確認済みでない(確認を飛ばさない)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(hasConfirmedWebSearch()).toBe(false)
  })

  it('localStorageに書けない環境でも、例外を投げない', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(() => markWebSearchConfirmed()).not.toThrow()
  })
})
