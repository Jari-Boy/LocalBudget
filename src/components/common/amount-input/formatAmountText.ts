/**
 * 入力中の金額の文字列を、表示用にする。数字だけ(全角数字は半角にし、カンマと空白は取り除いてから)なら、3桁ごとに
 * カンマを付ける。それ以外(「abc」「-5」「12.5」)と空欄は、直せるよう、そのまま返す。DB非依存の純粋関数。
 */
export function formatAmountText(text: string): string {
  const digits = text.normalize('NFKC').replace(/[,\s]/g, '')
  return /^\d+$/.test(digits) ? Number(digits).toLocaleString('en-US') : text
}
