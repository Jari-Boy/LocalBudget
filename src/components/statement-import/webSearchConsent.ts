/**
 * 摘要のウェブ検索(明細取込の虫眼鏡)で、「摘要をGoogleに送る」確認に同意済みかの記録(計画Issue #334 項目4)。
 * 同意はlocalStorageにだけ持つ(このブラウザだけの設定で、バックアップには含めない。別の端末へ移したときに
 * 同意まで引き継がないため)。localStorageが使えない環境や不正な値は「同意済みでない」に倒し、確認を飛ばさない
 * (使えない環境では検索のたびに確認が出る)。
 */
const STORAGE_KEY = 'localbudget:web-search-confirmed'

export function hasConfirmedWebSearch(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'yes'
  } catch {
    return false
  }
}

export function markWebSearchConfirmed(): void {
  try {
    localStorage.setItem(STORAGE_KEY, 'yes')
  } catch {
    // 記録できなくても検索自体は動く(次回も確認が出る)
  }
}
