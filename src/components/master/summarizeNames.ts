/** 名前を並べる件数の既定の上限。これを超えたら「最初の数件 + 全体の件数」に切り詰める */
export const NAME_SUMMARY_LIMIT = 5

/**
 * 選んだ行の名前を、画面からあふれないように並べる(計画Issue #315)。上限以下なら全部を「、」でつなぎ、
 * 超えたら最初の上限件数と全体の件数(「A、B、C、D、Eほか(全95件)」)にする。
 */
export function summarizeNames(names: readonly string[], limit: number = NAME_SUMMARY_LIMIT): string {
  if (names.length <= limit) return names.join('、')
  return `${names.slice(0, limit).join('、')}ほか(全${names.length}件)`
}
