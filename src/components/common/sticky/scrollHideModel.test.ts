/**
 * スクロールの向きで絞り込み欄を隠す・出すの判定(scrollHideModel、計画Issue #355)のユニットテスト。
 * 下へのスクロールが「しきい値」を超えたら隠し、上へのスクロールがしきい値を超えたら出すこと、小さな動き・向きを変えた直後の
 * 往復では切り替わらないこと、ページの先頭付近では常に出すこと、フォーカス中・一覧が開いている間(keepVisible)は隠さないこと、
 * 固定位置に付いていない間(canHide が false)は隠さないことを検証する。DB・DOM非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import { initialScrollHideState, nextScrollHideState, type ScrollHideOptions, type ScrollHideState } from './scrollHideModel'

const options: ScrollHideOptions = { threshold: 24, topLimit: 0, canHide: true, keepVisible: false }

/** 最初の位置から始めて、続くスクロール位置を順に流したときの最後の状態 */
function run(positions: readonly number[], opts: Partial<ScrollHideOptions> = {}): ScrollHideState {
  const [first = 0, ...rest] = positions
  return rest.reduce((state, y) => nextScrollHideState(state, y, { ...options, ...opts }), initialScrollHideState(first))
}

describe('nextScrollHideState', () => {
  it('はじめは隠さない', () => {
    expect(initialScrollHideState(0).hidden).toBe(false)
  })

  it('下へのスクロールがしきい値に届くまでは隠さない', () => {
    expect(run([100, 110, 120]).hidden).toBe(false)
  })

  it('下へしきい値以上スクロールすると隠す', () => {
    expect(run([100, 130]).hidden).toBe(true)
  })

  it('小刻みな下スクロールでも、合計がしきい値を超えれば隠す', () => {
    expect(run([100, 110, 120, 130]).hidden).toBe(true)
  })

  it('隠れたあと、上へのスクロールがしきい値に届くまでは出さない', () => {
    expect(run([100, 140, 130, 125]).hidden).toBe(true)
  })

  it('隠れたあと、上へしきい値以上スクロールすると出す', () => {
    expect(run([100, 140, 110]).hidden).toBe(false)
  })

  it('向きを変えた時点から数え直す(下へ少し・上へ少しの往復では切り替わらない)', () => {
    expect(run([100, 115, 100, 115, 100, 115]).hidden).toBe(false)
  })

  it('ページの先頭(topLimit以下)では、隠れていても出す', () => {
    expect(run([100, 140, 0]).hidden).toBe(false)
  })

  it('keepVisible のとき(欄の中にフォーカスがある・一覧が開いている)は、下へスクロールしても隠さない', () => {
    expect(run([100, 200], { keepVisible: true }).hidden).toBe(false)
  })

  it('keepVisible になると、隠れていても出す', () => {
    const hidden = run([100, 140])
    expect(hidden.hidden).toBe(true)

    expect(nextScrollHideState(hidden, 140, { ...options, keepVisible: true }).hidden).toBe(false)
  })

  it('canHide が false(固定位置に付いていない)の間は、下へスクロールしても隠さない', () => {
    expect(run([100, 200], { canHide: false }).hidden).toBe(false)
  })

  it('canHide が false の間に動いた分は数えず、付いた時点から数える', () => {
    const state = run([100, 200], { canHide: false })

    expect(nextScrollHideState(state, 210, options).hidden).toBe(false)
    expect(nextScrollHideState(state, 230, options).hidden).toBe(true)
  })
})
