import { fireEvent, screen } from '@testing-library/react'

/**
 * ツリー表のテスト用の操作(計画Issue #322)。マスタ画面のグループは閉じて始まるため、グループの中の行を操作するテストは、
 * 最初にこれですべてのグループを開く。グループの行を右クリックして「すべてのグループを展開」を選ぶ、利用者と同じ操作で開く。
 * グループがまだ描画されていなければ、描画されるまで待つ。
 */
export async function expandAllGroups(): Promise<void> {
  const toggles = await screen.findAllByRole('button', { name: /を開閉$/ })
  fireEvent.contextMenu(toggles[0].closest('tr')!)
  fireEvent.click(screen.getByRole('menuitem', { name: 'すべてのグループを展開' }))
}
