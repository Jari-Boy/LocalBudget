import type { TFunction } from 'i18next'
import { DEFAULT_LOCALE } from '../../infrastructure/i18n/locale'

/** マイナスは「-」でなく「△」で表す(分析画面の金額・割合の共通の表記、計画Issue #339)。format には絶対値を渡す */
const withTriangle = (value: number, format: (abs: number) => string) =>
  `${value < 0 ? '△' : ''}${format(Math.abs(value))}`

const AMOUNT_FORMAT = new Intl.NumberFormat(DEFAULT_LOCALE)

/** 金額(円)。分析画面は金額が並ぶので通貨記号を付けず、桁区切りの数字だけにする */
export const yen = (value: number) => withTriangle(value, (abs) => AMOUNT_FORMAT.format(abs))

export const percent = (value: number) => withTriangle(value, (abs) => `${abs}%`)

/** 差額・収支など、増減を示す金額。プラスには「+」を付ける。 */
export const signedYen = (value: number) => (value > 0 ? `+${yen(value)}` : yen(value))

/** 縦軸の目盛り用の短い表記(1万円以上は「N万」)。 */
export const compactYen = (value: number) =>
  withTriangle(value, (abs) => (abs >= 10000 ? `${(abs / 10000).toLocaleString('ja-JP')}万` : String(abs)))

/** 年つきの月の見出し(「2026年7月」)。t は分析画面の名前空間 */
export const yearMonthLabel = (t: TFunction, month: string): string =>
  t('yearMonthOption', { year: month.slice(0, 4), month: Number(month.slice(5, 7)) })

/** 横軸に出すラベルの数の上限 */
const MAX_AXIS_LABELS = 12
/** ラベルを出す間隔(月)の候補。1年を割り切る値にして、1月が必ず出るようにする。2年以上は年の倍数 */
const AXIS_STEPS = [1, 2, 3, 4, 6, 12, 24, 36, 60, 120, 240, 600]

/**
 * 推移グラフの横軸のラベル(計画Issue #339)。月('YYYY-MM')と同じ長さの配列を返し、出さない列は空文字にする。
 * 表示する月が増えてもラベルが重ならないよう12個以下に間引き、1月が必ず出る間隔にする。
 * 最初の月(間引かないとき)と1月には年を添え(「25年1月」)、1年以上の間隔では年だけを出す。
 */
export function trendAxisLabels(months: readonly string[]): string[] {
  const step = AXIS_STEPS.find((s) => Math.ceil(months.length / s) <= MAX_AXIS_LABELS) ?? months.length
  return months.map((month, i) => {
    const year = Number(month.slice(0, 4))
    const monthNumber = Number(month.slice(5, 7))
    if ((year * 12 + monthNumber - 1) % step !== 0) return ''
    const shortYear = month.slice(2, 4)
    if (step >= 12) return `${shortYear}年`
    return monthNumber === 1 || (step === 1 && i === 0) ? `${shortYear}年${monthNumber}月` : `${monthNumber}月`
  })
}
