/**
 * ボタンに付ける、コマンド(キー操作)のガイドの属性(計画Issue #411)。ホバー・フォーカスで出すふきだし(commandTip.css が
 * data-command-tip を表示する)と、支援技術向けの aria-keyshortcuts を作る。
 * @param label ボタンの名前
 * @param keys ふきだしに出すキーの表記(例: Ctrl+Enter)
 * @param ariaKeys aria-keyshortcuts の書式(例: Control+Enter)
 * @param note キーの後ろに添える補足(例: 確認を開きます)
 */
export function commandTipProps(label: string, keys: string, ariaKeys: string, note?: string) {
  return {
    'data-command-tip': `${label}  ${keys}${note === undefined ? '' : `(${note})`}`,
    'aria-keyshortcuts': ariaKeys,
  }
}
