import { DEFAULT_LOCALE } from './locale'

/**
 * マイナスは「-」でなく「△」で表す(金額・割合の共通の表記、計画Issue #339)。format には絶対値を渡す。
 * -0は「△」を付けない。
 */
export const withTriangle = (value: number, format: (abs: number) => string): string =>
  `${value < 0 ? '△' : ''}${format(Math.abs(value))}`

const AMOUNT_FORMAT = new Intl.NumberFormat(DEFAULT_LOCALE)

/**
 * 金額(円)を、通貨記号なしの桁区切りの数字にする(分析画面・仕訳の詳細など、金額が並ぶ表示用)。
 * マイナスは「△」。通貨記号つきの表示が必要な場合は formatCurrency を使う。
 */
export const formatAmount = (value: number): string => withTriangle(value, (abs) => AMOUNT_FORMAT.format(abs))
