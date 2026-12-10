/**
 * memberNameResolver(世帯メンバーのidから名前を引く関数を作る、計画Issue #364)のユニットテスト。
 * 分析画面のダイアログの表の「起票者」に使う。DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import { memberNameResolver } from './memberNameResolver'

describe('memberNameResolver', () => {
  const nameOf = memberNameResolver([
    { id: 1, name: '太郎' },
    { id: 2, name: '花子' },
  ])

  it('世帯メンバーのidから名前を返す', () => {
    expect(nameOf(2)).toBe('花子')
  })

  it('見つからないidは空文字にする', () => {
    expect(nameOf(99)).toBe('')
  })
})
