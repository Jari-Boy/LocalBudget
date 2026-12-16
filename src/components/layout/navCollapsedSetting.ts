/**
 * サイドナビの開閉状態(計画Issue #416)。折り畳むと幅の狭いアイコンレールになる。
 * 画面の見た目設定なので localStorage にだけ保存し、バックアップには含めない。再訪時に復元する。
 * 初期値は「開いた状態」。localStorage が使えない環境や不正な値でも開いた状態に倒れ、画面は壊れない。
 */
const STORAGE_KEY = 'localbudget:nav-collapsed'

export function loadNavCollapsed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'yes'
  } catch {
    return false
  }
}

export function saveNavCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, collapsed ? 'yes' : 'no')
  } catch {
    // 保存できなくても開閉自体は動く(次回は開いた状態に戻る)
  }
}
