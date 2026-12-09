/**
 * 予算の入力欄の文字列を金額にする(計画Issue #155の仕様。#339 フェーズCで旧予算タブから移した)。
 * 全角数字は半角に、桁区切りのカンマと空白は取り除く。
 * 空欄はnull(削除)、0以上の整数以外はundefined(無効)を返す。
 */
export function parseBudgetInput(text: string): number | null | undefined {
  const normalized = text.normalize('NFKC').replace(/[,\s]/g, '')
  if (normalized === '') return null
  return /^\d+$/.test(normalized) ? Number(normalized) : undefined
}
