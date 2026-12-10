/**
 * スクロールに連動して、絞り込み欄などを隠す量の計算(計画Issue #355)。DOMに依存しない純粋関数。
 * 欄は、下へスクロールした分だけ少しずつ隠れ、上へスクロールした分だけ少しずつ出る(一般的な「スクロールで縮むバー」の動き)。
 * 隠れた量(offset)は 0(全部出ている)〜欄の高さ(全部隠れている)で、スクロール位置の変化量をそのまま足し引きする。
 */
export interface ScrollHideState {
  /** 直前に見たスクロール位置 */
  lastY: number
  /** 隠れた量(px)。0 = 全部出ている、欄の高さ = 全部隠れている */
  offset: number
}

export interface ScrollHideOptions {
  /** 欄の高さ(px)。隠れた量の上限 */
  height: number
  /** この位置以下(ページの先頭付近)では、全部出す */
  topLimit: number
  /** 欄が固定位置に付いているか。付いていない間(まだ画面の上へ流れていない間)は隠さない */
  canHide: boolean
  /** 欄の中にフォーカスがある・選択欄の一覧が開いているときは、隠さず全部出す */
  keepVisible: boolean
}

export function initialScrollHideState(y: number): ScrollHideState {
  return { lastY: y, offset: 0 }
}

export function nextScrollHideState(state: ScrollHideState, y: number, options: ScrollHideOptions): ScrollHideState {
  // ページの先頭付近・フォーカス中・固定位置から外れている間は、欄が全部見えるのが自然なので出して、数え直す
  if (y <= options.topLimit || options.keepVisible || !options.canHide) {
    return { lastY: y, offset: 0 }
  }
  const offset = Math.min(Math.max(state.offset + (y - state.lastY), 0), Math.max(options.height, 0))
  return { lastY: y, offset }
}
