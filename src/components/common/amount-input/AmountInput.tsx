import { useLayoutEffect, useRef, type ChangeEvent, type InputHTMLAttributes } from 'react'
import { formatAmountText } from './formatAmountText'

export interface AmountInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  /** 入力中の文字列(カンマなし)。表示は桁区切りのカンマを付ける */
  value: string
  /** 全角を半角にし、カンマと空白を除いた文字列を渡す */
  onChange: (value: string) => void
}

/** カンマと空白以外の文字が、先頭からいくつあるか(カーソルの位置を、カンマの数に左右されずに表す) */
const significantCount = (text: string) => text.replace(/[,\s]/g, '').length

/**
 * 金額の入力欄(計画Issue #339 フェーズC)。入力中も桁区切りのカンマを付けて表示する(例: 138,067)。onChange には
 * カンマと空白を除いた文字列を渡すので、呼び出し側は従来どおり数字として読める(「abc」のような入力は、そのまま表示して直せる)。
 * 入力の途中を編集しても、カンマが増減したぶんだけカーソルをずらし、末尾に飛ばさない。
 */
export function AmountInput({ value, onChange, ...rest }: AmountInputProps) {
  const ref = useRef<HTMLInputElement>(null)
  /** 直前の入力で、カーソルより前にあった(カンマ・空白を除く)文字の数。描き直したあとに、カーソルを戻すために使う */
  const caretAfter = useRef<number | null>(null)
  const display = formatAmountText(value)

  useLayoutEffect(() => {
    const input = ref.current
    const target = caretAfter.current
    caretAfter.current = null
    if (input === null || target === null || document.activeElement !== input) return
    // 表示の中で、(カンマ・空白を除いた)文字がtarget個並んだ直後の位置へ
    let seen = 0
    let position = 0
    while (position < display.length && seen < target) {
      if (!/[,\s]/.test(display[position])) seen++
      position++
    }
    input.setSelectionRange(position, position)
  })

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const typed = event.target.value
    caretAfter.current = significantCount(typed.slice(0, event.target.selectionStart ?? typed.length))
    // 全角数字・全角カンマ・全角空白は、半角にしてから取り除く(計画Issue #397)
    onChange(typed.normalize('NFKC').replace(/[,\s]/g, ''))
  }

  return <input {...rest} ref={ref} type="text" value={display} onChange={handleChange} />
}
