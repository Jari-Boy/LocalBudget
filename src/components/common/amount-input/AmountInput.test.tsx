// @vitest-environment jsdom
/**
 * AmountInput(金額の入力欄。桁区切りのカンマを付けて表示する共通部品、計画Issue #339 フェーズC)のコンポーネントテスト。
 * 検証すること: (0)全角数字は半角にして onChange に渡す(計画Issue #397)、(1)数字は3桁ごとにカンマを付けて表示する(全角数字は半角にして)、(2)入力(カンマ付きでも)は、カンマと空白を除いた
 * 文字列を onChange に渡す、(3)数字として読めない文字(「abc」「-5」)は、直せるよう、そのまま表示する、(4)空欄は空欄のまま、
 * (5)aria-label・placeholder などの属性を input に渡す。カーソル位置の保持は、実ブラウザで確認する(jsdomは入力の途中のカーソルを再現できない)。
 * 外部依存: なし(jsdom)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AmountInput } from './AmountInput'
import { formatAmountText } from './formatAmountText'

afterEach(cleanup)

describe('formatAmountText', () => {
  it('数字は3桁ごとにカンマを付ける', () => {
    expect(formatAmountText('0')).toBe('0')
    expect(formatAmountText('999')).toBe('999')
    expect(formatAmountText('1000')).toBe('1,000')
    expect(formatAmountText('138067')).toBe('138,067')
    expect(formatAmountText('1234567890')).toBe('1,234,567,890')
  })

  it('全角数字は半角にして、カンマを付ける。すでにあるカンマ・空白は取り除いてから付け直す', () => {
    expect(formatAmountText('１２００')).toBe('1,200')
    expect(formatAmountText('1,2 00')).toBe('1,200')
  })

  it('数字だけでない文字列(abc・-5・小数)と空欄は、そのまま返す', () => {
    expect(formatAmountText('abc')).toBe('abc')
    expect(formatAmountText('-5')).toBe('-5')
    expect(formatAmountText('12.5')).toBe('12.5')
    expect(formatAmountText('')).toBe('')
  })
})

describe('AmountInput', () => {
  it('値を、桁区切りのカンマを付けて表示する', () => {
    render(<AmountInput aria-label="金額" value="138067" onChange={() => {}} />)
    expect(screen.getByLabelText('金額')).toHaveValue('138,067')
  })

  it('入力すると、カンマと空白を除いた文字列を onChange に渡す', () => {
    const onChange = vi.fn()
    render(<AmountInput aria-label="金額" value="1234" onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('金額'), { target: { value: '1,2345' } })
    expect(onChange).toHaveBeenCalledWith('12345')
  })

  it('全角数字の入力・貼り付けは、半角にして onChange に渡す(カンマ・全角カンマ・空白も除く。計画Issue #397)', () => {
    const onChange = vi.fn()
    render(<AmountInput aria-label="金額" value="" onChange={onChange} />)
    const input = screen.getByLabelText('金額')
    fireEvent.change(input, { target: { value: '１２３４' } })
    expect(onChange).toHaveBeenLastCalledWith('1234')
    fireEvent.change(input, { target: { value: '１，２００' } })
    expect(onChange).toHaveBeenLastCalledWith('1200')
    fireEvent.change(input, { target: { value: '１２　００' } })
    expect(onChange).toHaveBeenLastCalledWith('1200')
  })

  it('数字として読めない入力は、直せるよう、そのまま表示する', () => {
    const onChange = vi.fn()
    const { rerender } = render(<AmountInput aria-label="金額" value="" onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('金額'), { target: { value: 'abc' } })
    expect(onChange).toHaveBeenCalledWith('abc')
    rerender(<AmountInput aria-label="金額" value="abc" onChange={onChange} />)
    expect(screen.getByLabelText('金額')).toHaveValue('abc')
  })

  it('空欄は空欄のまま表示する', () => {
    render(<AmountInput aria-label="金額" value="" placeholder="金額" onChange={() => {}} />)
    expect(screen.getByLabelText('金額')).toHaveValue('')
    expect(screen.getByPlaceholderText('金額')).toBeInTheDocument()
  })

  it('その他の属性(aria-label・className・onBlur・onKeyDown)を input に渡す', () => {
    const onBlur = vi.fn()
    const onKeyDown = vi.fn()
    render(<AmountInput aria-label="金額" className="x" value="1" onChange={() => {}} onBlur={onBlur} onKeyDown={onKeyDown} />)
    const input = screen.getByLabelText('金額')
    expect(input).toHaveClass('x')
    fireEvent.blur(input)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onBlur).toHaveBeenCalledTimes(1)
    expect(onKeyDown).toHaveBeenCalledTimes(1)
  })
})
