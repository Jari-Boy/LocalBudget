import type { CreatableAccountCategory } from './AccountCreateForm'

/**
 * 資本(equity)の科目を使えない画面(明細取込の取込先。資産・負債だけ)が、科目の登録フォームに渡す区分
 * (計画Issue #316)。出すと、登録した科目がその場で選ばれて資本の科目が入ってしまう。
 * 取込の相手科目・キーワードの科目・定期仕訳の行は、ユーザー作成の資本を選べるため、これを渡さない(計画Issue #376)。
 * 渡す配列を毎回作り直さないよう、定数にしている。
 */
export const NO_EQUITY_CATEGORIES: readonly CreatableAccountCategory[] = ['asset', 'liability', 'revenue', 'expense']
