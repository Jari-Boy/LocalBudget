// @vitest-environment jsdom
/**
 * 選択ツリー(TreeSelect)のコンポーネントテスト(計画Issue #150)。
 * 科目・取引先・プロジェクトで共通に使うドロップダウン。ボタンの直下に開き、検索欄・区分の見出し・
 * 入れ子のグループ・折りたたみを持つ。グループごとの選択は任意で許可でき、外側のクリックと
 * Escで閉じ、キーボードだけで操作できることを検証する。無効(disabled)のときは、現在の値を表示したまま
 * 押せず開かないこと(承認待ちの定期仕訳パネルで、行の2段目を読み取り専用で見せるために使う、計画Issue #164)も検証する。
 * 計画Issue #203で追加した複数選択モード(multiple)も検証する。項目・グループを複数選べ、選んでも
 * ポップアップが閉じず、選択中の項目にチェックが付き、ボタンに「先頭 ほか○件」を出し、
 * 「指定なし」で選択をすべて消せること。単一モードの挙動は前半のテストが保証する。
 * 外部依存なし(DB・Repositoryに依存せず、汎用のノード型だけを受け取る)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TreeSelect, type TreeSelectProps } from './TreeSelect'
import type { TreeSelectCategory } from './treeSelectModel'

afterEach(cleanup)

const item = (value: string, isActive = true) => ({ kind: 'item' as const, value, name: value, isActive })

const categories: TreeSelectCategory[] = [
  {
    key: 'expense',
    name: '費用',
    nodes: [
      {
        kind: 'group',
        id: 'food',
        name: '食費',
        children: [item('外食'), item('食料品')],
      },
      item('雑費'),
    ],
  },
  { key: 'revenue', name: '収益', nodes: [item('給与')] },
]

type SingleProps = Extract<TreeSelectProps, { value: string }>
type MultiProps = Extract<TreeSelectProps, { multiple: true }>

function renderSelect(overrides: Partial<SingleProps> = {}) {
  const onChange = vi.fn()
  const view = render(
    <div>
      <button type="button">外側</button>
      <TreeSelect
        label="科目"
        categories={categories}
        value=""
        onChange={onChange}
        {...overrides}
      />
    </div>,
  )
  return { onChange, ...view }
}

const trigger = () => screen.getByRole('button', { name: /^科目/ })
const popup = () => screen.getByRole('dialog', { name: '科目' })

describe('TreeSelect', () => {
  it('未選択のときはボタンに「指定なし」を、選択中は項目名を表示する', () => {
    renderSelect()
    expect(trigger()).toHaveTextContent('指定なし')
    cleanup()
    renderSelect({ value: '雑費' })
    expect(trigger()).toHaveTextContent('雑費')
  })

  it('グループを選択中のときは「グループ名(配下すべて)」と表示する', () => {
    renderSelect({ value: 'g:food', allowGroupSelect: true })
    expect(trigger()).toHaveTextContent('食費(配下すべて)')
  })

  it('ボタンを押すとポップアップが開き、検索欄にフォーカスが移る', () => {
    renderSelect()
    expect(trigger()).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger())
    expect(trigger()).toHaveAttribute('aria-expanded', 'true')
    expect(within(popup()).getByRole('searchbox', { name: '科目を検索' })).toHaveFocus()
  })

  it('区分の見出しとグループが表示され、グループは最初は閉じている', () => {
    renderSelect()
    fireEvent.click(trigger())
    expect(within(popup()).getByText('費用')).toBeInTheDocument()
    expect(within(popup()).getByText('収益')).toBeInTheDocument()
    const food = within(popup()).getByRole('button', { name: '食費' })
    expect(food).toHaveAttribute('aria-expanded', 'false')
    expect(within(popup()).queryByRole('button', { name: '外食' })).toBeNull()
  })

  it('選択中の項目を含むグループは最初から開いている', () => {
    renderSelect({ value: '外食' })
    fireEvent.click(trigger())
    expect(within(popup()).getByRole('button', { name: '食費' })).toHaveAttribute('aria-expanded', 'true')
    expect(within(popup()).getByRole('button', { name: '外食' })).toHaveAttribute('aria-current', 'true')
  })

  it('グループの見出しを押すと開閉できる', () => {
    renderSelect()
    fireEvent.click(trigger())
    const food = within(popup()).getByRole('button', { name: '食費' })
    fireEvent.click(food)
    expect(within(popup()).getByRole('button', { name: '外食' })).toBeInTheDocument()
    fireEvent.click(food)
    expect(within(popup()).queryByRole('button', { name: '外食' })).toBeNull()
  })

  it('項目を選ぶとonChangeが呼ばれ、ポップアップが閉じてボタンへフォーカスが戻る', () => {
    const { onChange } = renderSelect({ value: '外食' })
    fireEvent.click(trigger())
    fireEvent.click(within(popup()).getByRole('button', { name: '食料品' }))
    expect(onChange).toHaveBeenCalledWith('食料品')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger()).toHaveFocus()
  })

  it('検索語を入力すると一致する項目だけが残り、グループが自動で開く', () => {
    renderSelect()
    fireEvent.click(trigger())
    fireEvent.change(within(popup()).getByRole('searchbox'), { target: { value: '食料' } })
    expect(within(popup()).getByRole('button', { name: '食料品' })).toBeInTheDocument()
    expect(within(popup()).queryByRole('button', { name: '外食' })).toBeNull()
    expect(within(popup()).queryByRole('button', { name: '雑費' })).toBeNull()
  })

  it('一致する項目がなければ「該当する項目がありません」を表示する', () => {
    renderSelect()
    fireEvent.click(trigger())
    fireEvent.change(within(popup()).getByRole('searchbox'), { target: { value: 'zzz' } })
    expect(within(popup()).getByText('該当する項目がありません')).toBeInTheDocument()
  })

  it('無効な項目は選択中のものを除いて表示しない', () => {
    renderSelect({
      value: '旧科目',
      categories: [{ key: 'a', name: 'A', nodes: [item('現行'), item('旧科目', false), item('廃止', false)] }],
    })
    fireEvent.click(trigger())
    expect(within(popup()).getByRole('button', { name: '旧科目' })).toBeInTheDocument()
    expect(within(popup()).queryByRole('button', { name: '廃止' })).toBeNull()
  })

  it('allowGroupSelectのときだけ、グループに「すべて」ボタンが出てグループ値で選べる', () => {
    const { onChange } = renderSelect({ allowGroupSelect: true })
    fireEvent.click(trigger())
    fireEvent.click(within(popup()).getByRole('button', { name: '食費をすべて選ぶ' }))
    expect(onChange).toHaveBeenCalledWith('g:food')
    cleanup()
    renderSelect()
    fireEvent.click(trigger())
    expect(within(popup()).queryByRole('button', { name: '食費をすべて選ぶ' })).toBeNull()
  })

  it('emptyLabelを渡すと先頭に選択解除の項目が出て、選ぶと空文字で通知する', () => {
    const { onChange } = renderSelect({ value: '雑費', emptyLabel: '指定なし' })
    fireEvent.click(trigger())
    fireEvent.click(within(popup()).getByRole('button', { name: '指定なし' }))
    expect(onChange).toHaveBeenCalledWith('')
  })

  it('Escで閉じてボタンへフォーカスが戻る', () => {
    renderSelect()
    fireEvent.click(trigger())
    fireEvent.keyDown(within(popup()).getByRole('searchbox'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger()).toHaveFocus()
  })

  it('外側のクリックで閉じる(ポップアップ内のクリックでは閉じない)', () => {
    renderSelect()
    fireEvent.click(trigger())
    fireEvent.pointerDown(within(popup()).getByRole('searchbox'))
    expect(screen.getByRole('dialog', { name: '科目' })).toBeInTheDocument()
    fireEvent.pointerDown(screen.getByRole('button', { name: '外側' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('↓↑キーで検索欄と各行の間をフォーカス移動できる', () => {
    renderSelect({ value: '外食' })
    fireEvent.click(trigger())
    const search = within(popup()).getByRole('searchbox')
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    const first = within(popup()).getAllByRole('button')[0]
    expect(first).toHaveFocus()
    fireEvent.keyDown(first, { key: 'ArrowDown' })
    expect(within(popup()).getAllByRole('button')[1]).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(search).toHaveFocus()
  })

  it('ポップアップは、overflowで切れる親の枠の中ではなく画面全体に固定して描画する(表の中でも見切れない、計画Issue #151)', () => {
    const { container } = renderSelect()
    fireEvent.click(trigger())

    expect(container.contains(popup())).toBe(false)
    expect(popup()).toHaveStyle({ position: 'fixed' })
  })

  it('外側のクリックで閉じる動きは、画面に固定したポップアップの中のクリックでは起きない', () => {
    renderSelect()
    fireEvent.click(trigger())

    fireEvent.pointerDown(within(popup()).getByRole('searchbox'))

    expect(popup()).toBeInTheDocument()
  })

  it('新規追加のボタンは、スクロールする一覧の外の検索欄の直下に固定され、一覧が長くても常に見える(計画Issue #218)', () => {
    renderSelect({ onCreate: vi.fn(), createLabel: '科目を新規追加' })
    fireEvent.click(trigger())

    const create = within(popup()).getByRole('button', { name: '+ 科目を新規追加' })

    expect(create.closest('.tree-select__list')).toBeNull()
    expect(create.previousElementSibling).toBe(within(popup()).getByRole('searchbox'))
  })

  it('createLabelを渡さなければ、用語集どおり「+ 追加」を出す(「新規追加」とは書かない。計画Issue #427)', () => {
    renderSelect({ onCreate: vi.fn() })
    fireEvent.click(trigger())

    expect(within(popup()).getByRole('button', { name: '+ 追加' })).toBeInTheDocument()
    expect(within(popup()).queryByRole('button', { name: /新規追加/ })).not.toBeInTheDocument()
  })

  it('onCreateを渡すと新規追加のボタンが出て、押すと閉じてonCreateが呼ばれる(計画Issue #151)', () => {
    const onCreate = vi.fn()
    renderSelect({ onCreate, createLabel: '科目を新規追加' })
    fireEvent.click(trigger())

    fireEvent.click(within(popup()).getByRole('button', { name: '+ 科目を新規追加' }))

    expect(onCreate).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog', { name: '科目' })).not.toBeInTheDocument()
  })

  it('onCreateを渡さなければ新規追加のボタンは出ない', () => {
    renderSelect()
    fireEvent.click(trigger())

    expect(within(popup()).queryByRole('button', { name: /新規追加/ })).not.toBeInTheDocument()
  })

  it('ボタンはlistboxのポップアップを持つことをaria-haspopupで示す', () => {
    renderSelect()
    expect(trigger()).toHaveAttribute('aria-haspopup', 'dialog')
  })
})

describe('TreeSelect(無効、計画Issue #164)', () => {
  it('disabled のとき、現在の値は表示されるが、ボタンは押せず、ポップアップも開かない', () => {
    renderSelect({ disabled: true, value: '雑費' })

    expect(trigger()).toHaveTextContent('雑費')
    expect(trigger()).toBeDisabled()
    fireEvent.click(trigger())
    expect(screen.queryByRole('dialog', { name: '科目' })).not.toBeInTheDocument()
  })
})

describe('TreeSelect: 複数選択モード(計画Issue #203)', () => {
  function renderMulti(values: string[] = [], overrides: Partial<MultiProps> = {}) {
    const onValuesChange = vi.fn()
    const view = render(
      <div>
        <button type="button">外側</button>
        <TreeSelect
          multiple
          label="科目"
          categories={categories}
          values={values}
          onValuesChange={onValuesChange}
          allowGroupSelect
          emptyLabel="指定なし"
          {...overrides}
        />
      </div>,
    )
    return { onValuesChange, ...view }
  }

  it('未選択は「指定なし」、1件のときはその項目名、複数のときは「先頭 ほか○件」をボタンに出す', () => {
    const { unmount } = renderMulti([])
    expect(trigger()).toHaveTextContent('指定なし')
    unmount()
    const one = renderMulti(['外食'])
    expect(trigger()).toHaveTextContent('外食')
    one.unmount()
    renderMulti(['外食', '雑費', '給与'])
    expect(trigger()).toHaveTextContent('外食 ほか2件')
  })

  it('グループを含む選択は「グループ名(配下すべて)」と数え、ホバーの説明(title)に全件を出す', () => {
    renderMulti(['g:food', '雑費'])
    expect(trigger()).toHaveTextContent('食費(配下すべて) ほか1件')
    expect(trigger()).toHaveAttribute('title', '食費(配下すべて)、雑費')
  })

  it('項目を押すと選択に追加してonValuesChangeを呼び、ポップアップは閉じない', () => {
    const { onValuesChange } = renderMulti(['雑費'])
    fireEvent.click(trigger())
    fireEvent.click(within(popup()).getByRole('button', { name: '食費' }))
    fireEvent.click(within(popup()).getByRole('button', { name: '外食' }))
    expect(onValuesChange).toHaveBeenCalledWith(['雑費', '外食'])
    expect(screen.getByRole('dialog', { name: '科目' })).toBeInTheDocument()
  })

  it('選択中の項目をもう一度押すと選択から外れる', () => {
    const { onValuesChange } = renderMulti(['外食', '雑費'])
    fireEvent.click(trigger())
    fireEvent.click(within(popup()).getByRole('button', { name: '外食' }))
    expect(onValuesChange).toHaveBeenCalledWith(['雑費'])
  })

  it('選択中の項目はaria-pressedで示し、選択中の項目を含むグループは最初から開いている', () => {
    renderMulti(['外食'])
    fireEvent.click(trigger())
    expect(within(popup()).getByRole('button', { name: '外食' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(popup()).getByRole('button', { name: '雑費' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('グループの「すべて」はオン/オフで切り替わり、オンの間は配下の項目がグループ経由で対象と示される', () => {
    const { onValuesChange } = renderMulti(['g:food'])
    fireEvent.click(trigger())
    const all = within(popup()).getByRole('button', { name: '食費をすべて選ぶ' })
    expect(all).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(popup()).getByRole('button', { name: '食費' }))
    const child = within(popup()).getByRole('button', { name: '外食' })
    expect(child).toHaveAttribute('aria-pressed', 'false')
    expect(child).toHaveAttribute('data-via-group', 'true')
    fireEvent.click(all)
    expect(onValuesChange).toHaveBeenCalledWith([])
    expect(screen.getByRole('dialog', { name: '科目' })).toBeInTheDocument()
  })

  it('グループがオフの「すべて」を押すとグループを選択に追加する', () => {
    const { onValuesChange } = renderMulti(['雑費'])
    fireEvent.click(trigger())
    fireEvent.click(within(popup()).getByRole('button', { name: '食費をすべて選ぶ' }))
    expect(onValuesChange).toHaveBeenCalledWith(['雑費', 'g:food'])
  })

  it('「指定なし」を押すと選択をすべて消し、ポップアップは閉じない', () => {
    const { onValuesChange } = renderMulti(['外食', '雑費'])
    fireEvent.click(trigger())
    fireEvent.click(within(popup()).getByRole('button', { name: '指定なし' }))
    expect(onValuesChange).toHaveBeenCalledWith([])
    expect(screen.getByRole('dialog', { name: '科目' })).toBeInTheDocument()
  })

  it('Escと外側のクリックとボタンの再押下で閉じる', () => {
    renderMulti(['雑費'])
    fireEvent.click(trigger())
    fireEvent.keyDown(within(popup()).getByRole('searchbox'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(trigger())
    fireEvent.pointerDown(screen.getByRole('button', { name: '外側' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(trigger())
    fireEvent.click(trigger())
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
