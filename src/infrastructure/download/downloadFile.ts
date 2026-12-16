/**
 * バイト列を、指定のファイル名でブラウザにダウンロードさせる(証憑の原本CSV・一括ZIP、計画Issue #417)。
 * 一時的な<a download>をクリックする方式は downloadDatabaseBackup と同じ。DOM APIに依存するため
 * Vitestでは検証せず、画面のテストでは差し替えて、Playwrightで確かめる。
 */
export function downloadFile(name: string, bytes: Uint8Array, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeType }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
