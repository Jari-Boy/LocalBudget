// @vitest-environment jsdom
/**
 * サイドナビの開閉状態の保存(navCollapsedSetting、計画Issue #416)のテスト。
 * 画面の見た目設定として localStorage にだけ保存し(バックアップには含めない)、再訪時に復元する。
 * 何も保存されていない・不正な値・localStorage が使えない環境では「開いた状態(折り畳まない)」に倒れることを検証する。
 * 外部依存: jsdom の localStorage(DB・ネットワークには依存しない)。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadNavCollapsed, saveNavCollapsed } from './navCollapsedSetting'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('navCollapsedSetting', () => {
  it('何も保存されていないときは開いた状態(折り畳まない)', () => {
    expect(loadNavCollapsed()).toBe(false)
  })

  it('折り畳みを保存すると、読み込みで折り畳み状態が復元される', () => {
    saveNavCollapsed(true)
    expect(loadNavCollapsed()).toBe(true)
  })

  it('開いた状態を保存すると、読み込みで開いた状態になる', () => {
    saveNavCollapsed(true)
    saveNavCollapsed(false)
    expect(loadNavCollapsed()).toBe(false)
  })

  it('不正な値が保存されていても開いた状態になる', () => {
    localStorage.setItem('localbudget:nav-collapsed', 'maybe')
    expect(loadNavCollapsed()).toBe(false)
  })

  it('localStorage が使えない環境でも、読み込みは開いた状態、保存は例外を投げない', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(loadNavCollapsed()).toBe(false)
    expect(() => saveNavCollapsed(true)).not.toThrow()
  })
})
