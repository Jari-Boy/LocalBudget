// @vitest-environment jsdom
/**
 * GroupedMasterTab(取引先・プロジェクト等のツリー表の共通部分)のドラッグ移動の保存中の挙動を検証する(計画Issue #326)。
 * 保存と再読み込みが終わる前に次のドロップを受け付けると、古い一覧から計算した並びでDBを更新してしまい、
 * 循環参照などの検証に引っかかって「並べ替えに失敗しました」がたまに出る。そのため、保存中のドロップは無視する。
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

function renderTab(actions: GroupedMasterActions) {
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

describe('GroupedMasterTab 保存中のドロップ', () => {
  it('ドロップの保存中に次のドロップをしても、古い一覧から計算した並びを保存しない', async () => {
    let finishSave: () => void = () => {}
    const applyUpdate = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishSave = resolve
        }),
    )
    const actions = {
      applyUpdate,
      createGroup: vi.fn(),
      createLeaf: vi.fn(),
      rename: vi.fn(),
      setLeafActive: vi.fn(),
      remove: vi.fn(),
    } as unknown as GroupedMasterActions
    renderTab(actions)

    // グループ1をグループ2の中へ(保存は終わらせない)
    dropInto(rowOf('グループ1'), rowOf('グループ2'))
    await waitFor(() => expect(applyUpdate).toHaveBeenCalledTimes(1))

    // 保存中に、一覧は古いまま、グループ2をグループ1の中へ(DB上は循環になる)
    dropInto(rowOf('グループ2'), rowOf('グループ1'))
    expect(applyUpdate).toHaveBeenCalledTimes(1)

    finishSave()
    await waitFor(() => expect(applyUpdate).toHaveBeenCalledTimes(1))
  })
})
