// @vitest-environment jsdom
/**
 * 選択欄の「+ 新規追加」の共通フック(useEntityCreation)のコンポーネントテスト。
 * 科目・取引先・プロジェクトを「その場で作る」導線(要求の関数 + 作成ダイアログ)を、画面ごとに組み立て直さず共用するための部品。
 * 要求の関数を呼ぶと作成ダイアログが開き、作成するとRepositoryの create → 作成後の通知 → 呼び出し側への「作ったid」の適用 → 閉じる、の順で進むことを検証する。
 * 外部依存なし(Repositoryはモック)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../../../infrastructure/i18n/i18n'
import { useEntityCreation, type EntityCreationOptions } from './useEntityCreation'

afterEach(cleanup)

function setup(overrides: Partial<EntityCreationOptions> = {}) {
  const repositories = {
    accountRepository: { create: vi.fn() },
    accountGroupRepository: { create: vi.fn(async (input: { name: string }) => ({ id: 7, ...input })) },
    counterpartyRepository: { create: vi.fn(async (input: { name: string }) => ({ id: 50, name: input.name })) },
    counterpartyGroupRepository: { create: vi.fn(async (input: { name: string }) => ({ id: 8, ...input })) },
    projectRepository: { create: vi.fn(async (input: { name: string }) => ({ id: 60, name: input.name })) },
    projectGroupRepository: { create: vi.fn(async (input: { name: string }) => ({ id: 9, ...input })) },
  }
  const onCreated = {
    account: vi.fn(),
    accountGroup: vi.fn(),
    counterparty: vi.fn(),
    counterpartyGroup: vi.fn(),
    project: vi.fn(),
    projectGroup: vi.fn(),
  }
  const apply = vi.fn()
  function Host() {
    const { requests, dialogs } = useEntityCreation({
      repositories: repositories as unknown as EntityCreationOptions['repositories'],
      data: { accountGroups: [], members: [], counterpartyGroups: [], projectGroups: [] },
      onCreated,
      ...overrides,
    })
    return (
      <>
        <button onClick={() => requests.onRequestCreateProject?.(apply)}>プロジェクトを作る</button>
        <button onClick={() => requests.onRequestCreateCounterparty?.(apply)}>取引先を作る</button>
        <button onClick={() => requests.onRequestCreateAccount?.((id, created) => apply(id, created))}>科目を作る</button>
        <button onClick={() => requests.onRequestCreateAccount?.(apply, { categories: ['expense', 'revenue'], initialCategory: 'expense' })}>損益の科目を作る</button>
        <button onClick={() => requests.onRequestCreateAccount?.(apply, { categories: ['asset', 'liability', 'revenue', 'expense'], initialCategory: 'asset' })}>資産負債の科目を作る</button>
        {dialogs}
      </>
    )
  }
  render(<Host />)
  return { repositories, onCreated, apply }
}

const dialogNamed = (name: string) => within(screen.getByRole('dialog', { name }))

describe('useEntityCreation', () => {
  it('プロジェクトを作ると、Repositoryで作成し、作成後の通知と、呼び出し側への作ったidの適用を行って、ダイアログを閉じる', async () => {
    const { repositories, onCreated, apply } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'プロジェクトを作る' }))
    fireEvent.change(dialogNamed('プロジェクトを追加').getByLabelText('プロジェクト名'), { target: { value: '夏の旅行' } })
    fireEvent.click(dialogNamed('プロジェクトを追加').getByRole('button', { name: '追加' }))
    await waitFor(() => expect(repositories.projectRepository.create).toHaveBeenCalledWith({ name: '夏の旅行', projectGroupId: null }))
    await waitFor(() => expect(apply).toHaveBeenCalledWith(60))
    expect(onCreated.project).toHaveBeenCalledWith({ id: 60, name: '夏の旅行' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'プロジェクトを追加' })).not.toBeInTheDocument())
  })

  it('取引先を作ると、Repositoryで作成し、作成後の通知と、作ったidの適用を行って、ダイアログを閉じる', async () => {
    const { repositories, onCreated, apply } = setup()
    fireEvent.click(screen.getByRole('button', { name: '取引先を作る' }))
    fireEvent.change(dialogNamed('取引先を追加').getByLabelText('取引先名'), { target: { value: '新しい店' } })
    fireEvent.click(dialogNamed('取引先を追加').getByRole('button', { name: '追加' }))
    await waitFor(() => expect(repositories.counterpartyRepository.create).toHaveBeenCalledWith({ name: '新しい店', counterpartyGroupId: null }))
    await waitFor(() => expect(apply).toHaveBeenCalledWith(50))
    expect(onCreated.counterparty).toHaveBeenCalledWith({ id: 50, name: '新しい店' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '取引先を追加' })).not.toBeInTheDocument())
  })

  it('取消すと、何も作らず・何も適用せず、ダイアログを閉じる', () => {
    const { repositories, apply } = setup()
    fireEvent.click(screen.getByRole('button', { name: '取引先を作る' }))
    fireEvent.click(dialogNamed('取引先を追加').getByRole('button', { name: /キャンセル|取消/ }))
    expect(screen.queryByRole('dialog', { name: '取引先を追加' })).not.toBeInTheDocument()
    expect(repositories.counterpartyRepository.create).not.toHaveBeenCalled()
    expect(apply).not.toHaveBeenCalled()
  })

  it('科目の要求で「科目を登録」のダイアログが開く', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '科目を作る' }))
    expect(screen.getByRole('dialog', { name: '科目を登録' })).toBeInTheDocument()
  })

  it('nested を渡すと、作成ダイアログの背面を入れ子用(別のダイアログの上)にする', () => {
    setup({ nested: true })
    fireEvent.click(screen.getByRole('button', { name: '科目を作る' }))
    expect(screen.getByRole('dialog', { name: '科目を登録' }).parentElement).toHaveClass('import-dialog__backdrop--nested')
  })

  it('nested を渡さなければ、入れ子用の指定を付けない', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '科目を作る' }))
    expect(screen.getByRole('dialog', { name: '科目を登録' }).parentElement).not.toHaveClass('import-dialog__backdrop--nested')
  })

  it('科目の要求に区分の指定がなければ、全区分(資本を含む)から選べ、初期は費用', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '科目を作る' }))
    const select = dialogNamed('科目を登録').getByLabelText('区分') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['asset', 'liability', 'revenue', 'expense', 'equity'])
    expect(select.value).toBe('expense')
  })

  it('科目の要求に区分を指定すると、その区分だけから選べ、指定した区分で始まる(取引先の既定の科目は費用・収益だけ)', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '損益の科目を作る' }))
    const select = dialogNamed('科目を登録').getByLabelText('区分') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['expense', 'revenue'])
    expect(select.value).toBe('expense')
  })

  it('資産・負債の科目を作る要求(取込マッピング)では、資本を出さず、資産で始まる', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '資産負債の科目を作る' }))
    const select = dialogNamed('科目を登録').getByLabelText('区分') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['asset', 'liability', 'revenue', 'expense'])
    expect(select.value).toBe('asset')
  })

  it('持っているRepositoryの種類の分だけ要求を返す(取引先だけのとき、科目・プロジェクトの要求は undefined)', () => {
    let result: ReturnType<typeof useEntityCreation> | undefined
    function Probe() {
      result = useEntityCreation({
        repositories: {
          counterpartyRepository: { create: vi.fn() },
          counterpartyGroupRepository: { create: vi.fn() },
        },
        data: { accountGroups: [], members: [], counterpartyGroups: [], projectGroups: [] },
        onCreated: {
          account: vi.fn(),
          accountGroup: vi.fn(),
          counterparty: vi.fn(),
          counterpartyGroup: vi.fn(),
          project: vi.fn(),
          projectGroup: vi.fn(),
        },
      })
      return null
    }
    render(<Probe />)
    expect(result?.requests.onRequestCreateCounterparty).toBeTypeOf('function')
    expect(result?.requests.onRequestCreateAccount).toBeUndefined()
    expect(result?.requests.onRequestCreateProject).toBeUndefined()
  })
})
