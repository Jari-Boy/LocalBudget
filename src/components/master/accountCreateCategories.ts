import type { CreatableAccountCategory } from './AccountCreateForm'

/**
 * 資本(equity)の科目を使わない画面(明細取込の相手科目・取込先、定期仕訳の行)が、科目の登録フォームに渡す区分
 * (計画Issue #316)。資本の科目の新設を許可しても、この画面の選択欄には資本を出さない作りのままなので、
 * 登録フォームの区分にも資本を出さない(出すと、登録した科目がその場で選ばれて資本の科目が入ってしまう)。
 * 渡す配列を毎回作り直さないよう、定数にしている。
 */
export const NO_EQUITY_CATEGORIES: readonly CreatableAccountCategory[] = ['asset', 'liability', 'revenue', 'expense']
