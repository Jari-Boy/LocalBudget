// @vitest-environment jsdom
/**
 * GroupedMasterTab(取引先・プロジェクト等のツリー表の共通部分)の並べ替えの失敗の表示を検証する(計画Issue #326)。
 * 一覧の下の方で作業していても気づけるよう、並べ替えの保存が失敗したときは、画面の上のメッセージではなく
 * ダイアログで出すこと、原因(例外のメッセージ)は折りたたんで添えること、閉じるとダイアログが消えることを確認する。
 * 外部依存なし(保存処理はモック。DBは使わない)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../infrastructure/i18n/i18n'
import type { TreeTableNode } from '../common/tree-table/treeTableModel'
import { GroupedMasterTab, type GroupedMasterActions } from './GroupedMasterTab'
import { UnsavedGuardHarness } from './UnsavedGuardHarness'
import { groupNodeId } from './masterTreeNodes'

afterEach(cleanup)

const group = (id: number): TreeTableNode => ({
  id: groupNodeId(id),
  kind: 'group',
  category: 'project',
  parentId: null,
  name: `グループ${id}`,
  cells: [],
})

const tree = {
  categories: [{ key: 'project', name: 'プロジェクト' }],
  nodes: [group(1), group(2)],
  sortOrders: new Map([
    [groupNodeId(1), 0],
    [groupNodeId(2), 1],
  ]),
}

/** jsdomはレイアウトを持たないため、行の位置と高さ(100px)を与えて、中央(グループの中へ)に落とす */
function dropInto(source: HTMLElement, target: HTMLElement) {
  fireEvent.dragStart(source, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } })
  vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({
    top: 0,
    height: 100,
    left: 0,
    right: 0,
    bottom: 100,
    width: 100,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  })
  const over = createEvent.dragOver(target)
  Object.defineProperty(over, 'clientY', { value: 50 })
  fireEvent(target, over)
  fireEvent.drop(target)
}

const rowOf = (name: string) => screen.getByRole('button', { name }).closest('tr')!

function renderFailingTab() {
  const actions = {
    applyUpdate: vi.fn().mockRejectedValue(new Error('cannot set a descendant group (or itself) as the parent group')),
    createGroup: vi.fn(),
    createLeaf: vi.fn(),
    rename: vi.fn(),
    setLeafActive: vi.fn(),
    remove: vi.fn(),
  } as unknown as GroupedMasterActions
  render(
    <I18nextProvider i18n={i18n}>
      <UnsavedGuardHarness>
        <GroupedMasterTab
          tree={tree}
          columns={[]}
          leafLabel="プロジェクト"
          actions={actions}
          isLeafActive={() => true}
          leafBlockedText={() => ''}
          onChanged={async () => {}}
        />
      </UnsavedGuardHarness>
    </I18nextProvider>,
  )
}

describe('GroupedMasterTab 並べ替えの失敗', () => {
  it('並べ替えの保存が失敗したら、ダイアログで知らせ、原因を折りたたんで添える', async () => {
    renderFailingTab()

    dropInto(rowOf('グループ1'), rowOf('グループ2'))

    const dialog = await screen.findByRole('alertdialog', { name: '並べ替えに失敗しました' })
    expect(dialog).toHaveTextContent('移動に失敗しました。もう一度お試しください。')
    expect(dialog).toHaveTextContent('cannot set a descendant group (or itself) as the parent group')
    expect(screen.getByText('原因を表示').closest('details')).not.toHaveAttribute('open')
    // 画面の上に出していたメッセージは出さない
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('ダイアログを閉じると、ダイアログが消える', async () => {
    renderFailingTab()
    dropInto(rowOf('グループ1'), rowOf('グループ2'))
    await screen.findByRole('alertdialog')

    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  })
})
