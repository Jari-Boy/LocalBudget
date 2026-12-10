/**
 * スクロールの向きで、絞り込み欄などを隠す・出すの判定(計画Issue #355)。DOMに依存しない純粋関数。
 * 下へスクロールして隠れた欄を、上へスクロールすると出す。向きを変えた位置(anchorY)から、しきい値(threshold)以上動いて
 * はじめて切り替える。小さな動きや、向きを変えた直後の往復では切り替えない。
 */
export interface ScrollHideState {
  /** 直前に見たスクロール位置 */
  lastY: number
  /** 動いた量を数える起点。向きが変わるたびに、そこへそろえる */
  anchorY: number
  direction: 'down' | 'up' | null
  hidden: boolean
}

export interface ScrollHideOptions {
  /** 切り替えるのに必要な、同じ向きへの動き(px) */
  threshold: number
  /** この位置以下(ページの先頭付近)では、常に出す */
  topLimit: number
  /** 欄が固定位置に付いているか。付いていない間(まだ画面の上へ流れていない間)は隠さない */
  canHide: boolean
  /** 欄の中にフォーカスがある・選択欄の一覧が開いているときは、隠さず出す */
  keepVisible: boolean
}

export function initialScrollHideState(y: number): ScrollHideState {
  return { lastY: y, anchorY: y, direction: null, hidden: false }
}

export function nextScrollHideState(state: ScrollHideState, y: number, options: ScrollHideOptions): ScrollHideState {
  // ページの先頭付近・フォーカス中・固定位置から外れている間は、欄が見えるのが自然なので出して、数え直す
  if (y <= options.topLimit || options.keepVisible || !options.canHide) {
    return { lastY: y, anchorY: y, direction: null, hidden: false }
  }
  if (y === state.lastY) return state

  const direction = y > state.lastY ? 'down' : 'up'
  // 向きが変わったら、そこから数え直す
  const anchorY = direction !== state.direction ? state.lastY : state.anchorY

  let hidden = state.hidden
  if (direction === 'down' && !hidden && y - anchorY >= options.threshold) hidden = true
  if (direction === 'up' && hidden && anchorY - y >= options.threshold) hidden = false

  return { lastY: y, anchorY, direction, hidden }
}
