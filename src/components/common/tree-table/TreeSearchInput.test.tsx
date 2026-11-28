// @vitest-environment jsdom
/**
 * ツリー表の検索欄(TreeSearchInput、計画Issue #219・#322)のコンポーネントテスト。
 * 入力で値が通知されること、文字があるときだけ「検索を解除」ボタンが出て、押すと空にして入力欄へフォーカスを戻すことを検証する。
 * 外部依存はi18nのみ(DB・Repositoryなし)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../../infrastructure/i18n/i18n'
import { TreeSearchInput } from './TreeSearchInput'

afterEach(cleanup)

function setup(value: string, onChange = vi.fn()) {
  render(
    <I18nextProvider i18n={i18n}>
      <TreeSearchInput value={value} onChange={onChange} leafLabel="科目" />
    </I18nextProvider>,
  )
  return { onChange }
}

describe('TreeSearchInput', () => {
  it('入力した文字列を、onChangeで通知する', () => {
    const { onChange } = setup('')

    fireEvent.change(screen.getByRole('textbox', { name: '科目を検索' }), { target: { value: '食' } })

    expect(onChange).toHaveBeenCalledWith('食')
  })

  it('検索欄が空のときは、「検索を解除」ボタンを出さない', () => {
    setup('')

    expect(screen.queryByRole('button', { name: '検索を解除' })).not.toBeInTheDocument()
  })

  it('文字があるときだけ「検索を解除」ボタンが出て、押すと空文字を通知して入力欄にフォーカスを戻す', () => {
    const { onChange } = setup('食')

    fireEvent.click(screen.getByRole('button', { name: '検索を解除' }))

    expect(onChange).toHaveBeenCalledWith('')
    expect(screen.getByRole('textbox', { name: '科目を検索' })).toHaveFocus()
  })

  it('空白だけの文字列でも、ボタンを出す(入力欄に何か入っているため)', () => {
    setup('  ')

    expect(screen.getByRole('button', { name: '検索を解除' })).toBeInTheDocument()
  })
})
