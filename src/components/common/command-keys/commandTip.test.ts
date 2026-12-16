/**
 * コマンドのガイド(commandTipProps、計画Issue #411)の単体テスト。ボタンに付ける属性(ホバー・フォーカスで出すふきだしの文言と、
 * 支援技術向けの aria-keyshortcuts)を作る純粋関数を検証する。外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import { commandTipProps } from './commandTip'

describe('commandTipProps', () => {
  it('ふきだしの文言は「ボタン名  キー」で、aria-keyshortcuts にはキーを渡した形で入る', () => {
    expect(commandTipProps('保存', 'Ctrl+Enter', 'Control+Enter')).toEqual({
      'data-command-tip': '保存  Ctrl+Enter',
      'aria-keyshortcuts': 'Control+Enter',
    })
  })

  it('補足を渡すと、キーの後ろに続く', () => {
    expect(commandTipProps('仕訳を削除', 'Ctrl+Delete', 'Control+Delete', '確認を開きます')['data-command-tip']).toBe(
      '仕訳を削除  Ctrl+Delete(確認を開きます)',
    )
  })
})
