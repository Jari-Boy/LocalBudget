/**
 * スクロールに連動して絞り込み欄を隠す量(scrollHideModel、計画Issue #355)のユニットテスト。
 * 欄は、下へスクロールした分だけ少しずつ隠れ、上へスクロールした分だけ少しずつ出る(隠れた量 offset は 0〜欄の高さ)こと、
 * ページの先頭付近・フォーカス中や一覧が開いている間(keepVisible)・固定位置に付いていない間(canHide が false)は
 * 全部出す(offset が 0)ことを検証する。DB・DOM非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import { initialScrollHideState, nextScrollHideState, type ScrollHideOptions, type ScrollHideState } from './scrollHideModel'

const options: ScrollHideOptions = { height: 100, topLimit: 0, canHide: true, keepVisible: false }

/** 最初の位置から始めて、続くスクロール位置を順に流したときの最後の状態 */
function run(positions: readonly number[], opts: Partial<ScrollHideOptions> = {}): ScrollHideState {
  const [first = 0, ...rest] = positions
  return rest.reduce((state, y) => nextScrollHideState(state, y, { ...options, ...opts }), initialScrollHideState(first))
}

describe('nextScrollHideState', () => {
  it('はじめは隠れていない(隠れた量が0)', () => {
    expect(initialScrollHideState(300).offset).toBe(0)
  })

  it('下へスクロールした分だけ、隠れた量が増える', () => {
    expect(run([300, 330]).offset).toBe(30)
    expect(run([300, 310, 340]).offset).toBe(40)
  })

  it('隠れた量は欄の高さを超えない(全部隠れたあとは増えない)', () => {
    expect(run([300, 500]).offset).toBe(100)
    expect(run([300, 500, 700]).offset).toBe(100)
  })

  it('上へスクロールした分だけ、隠れた量が減る(少しずつ出る)', () => {
    expect(run([300, 500, 470]).offset).toBe(70)
    expect(run([300, 500, 450, 440]).offset).toBe(40)
  })

  it('上へ欄の高さ以上スクロールすると、全部出る(隠れた量が0より減らない)', () => {
    expect(run([300, 500, 300]).offset).toBe(0)
  })

  it('途中まで隠れたところから下へ戻ると、そこからまた隠れていく', () => {
    expect(run([300, 360, 340, 370]).offset).toBe(70)
  })

  it('ページの先頭(topLimit以下)では、隠れていても全部出す', () => {
    expect(run([300, 500, 0]).offset).toBe(0)
  })

  it('keepVisible のとき(欄の中にフォーカスがある・一覧が開いている)は、下へスクロールしても隠さない', () => {
    expect(run([300, 500], { keepVisible: true }).offset).toBe(0)
  })

  it('keepVisible になると、隠れていても全部出す', () => {
    const hidden = run([300, 500])
    expect(hidden.offset).toBe(100)

    expect(nextScrollHideState(hidden, 500, { ...options, keepVisible: true }).offset).toBe(0)
  })

  it('canHide が false(固定位置に付いていない)の間は、下へスクロールしても隠さない', () => {
    expect(run([300, 500], { canHide: false }).offset).toBe(0)
  })

  it('canHide が false の間に動いた分は数えず、付いた時点から数える', () => {
    const state = run([300, 500], { canHide: false })

    expect(nextScrollHideState(state, 520, options).offset).toBe(20)
  })

  it('欄の高さが変わっても、隠れた量は新しい高さに収まる', () => {
    const hidden = run([300, 500])

    expect(nextScrollHideState(hidden, 510, { ...options, height: 60 }).offset).toBe(60)
  })
})
