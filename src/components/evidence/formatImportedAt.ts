/**
 * 取込日時(DBはUTCの'YYYY-MM-DD HH:MM:SS')を、画面用のローカル時刻'YYYY-MM-DD HH:MM'にする。
 * 読めない値はそのまま返す。
 */
export function formatImportedAt(importedAt: string): string {
  const date = new Date(`${importedAt.replace(' ', 'T')}Z`)
  if (Number.isNaN(date.getTime())) return importedAt
  const p = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}`
}
