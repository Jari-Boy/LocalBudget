const pad2 = (n: number) => String(n).padStart(2, '0')

/**
 * 端末の現地時刻の「今日」(YYYY-MM-DD)。
 * `toISOString()` はUTCなので、日本時間の0時〜8時59分が前日になる。利用者にとっての今日はこちらで求める(計画Issue #347)。
 */
export function localToday(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}
