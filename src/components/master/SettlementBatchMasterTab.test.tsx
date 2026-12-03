// @vitest-environment jsdom
/**
 * SettlementBatchMasterTab(計画Issue #275)のコンポーネントテスト。
 * マスタ画面の「精算バッチ」タブ: グループと精算バッチのツリー表示(組・状態の列)、右パネルでの名称・所属グループ・
 * 並び順の編集(世帯メンバー × 相手の組は作成後に変更できず、読み取り専用。計画Issue #340)、グループの新設と、
 * 組を決めるダイアログを経た精算バッチの新設、2回押しの削除と、仕訳で使用中のときの削除不可の理由表示を、
 * sql.jsのNode実装(createTestDatabase)を使って確認する。ツリー表の共通部分(GroupedMasterTab)の挙動は
 * プロジェクトタブのテストで検証済みのため、ここでは精算バッチ固有の振る舞いに絞る。外部依存: sql.js(ネットワークアクセスなし)。
 */
import '@testing-library/jest-dom/vitest'
import { expandAllGroups } from '../common/tree-table/treeTestHelpers'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../infrastructure/i18n/i18n'
import { createTestDatabase } from '../../infrastructure/db/createTestDatabase'
import { runMigrations } from '../../infrastructure/db/migrations'
import { SqlJsAccountRepository } from '../../infrastructure/db/SqlJsAccountRepository'
import { SqlJsCounterpartyGroupRepository } from '../../infrastructure/db/SqlJsCounterpartyGroupRepository'
import { SqlJsCounterpartyRepository } from '../../infrastructure/db/SqlJsCounterpartyRepository'
import { SqlJsHouseholdMemberRepository } from '../../infrastructure/db/SqlJsHouseholdMemberRepository'
import { SqlJsJournalEntryRepository } from '../../infrastructure/db/SqlJsJournalEntryRepository'
import { SqlJsSettlementBatchGroupRepository } from '../../infrastructure/db/SqlJsSettlementBatchGroupRepository'
import { SqlJsSettlementBatchRepository } from '../../infrastructure/db/SqlJsSettlementBatchRepository'
import { SettlementBatchPartnersContext } from './SettlementBatchPartnersContext'
import { UnsavedGuardHarness } from './UnsavedGuardHarness'
import { SettlementBatchMasterTab } from './SettlementBatchMasterTab'

let db: Database
let batches: SqlJsSettlementBatchRepository
let groups: SqlJsSettlementBatchGroupRepository
let counterparties: SqlJsCounterpartyRepository
let memberId: number
let spouseId: number
let friendId: number

/** 組を持つバッチを作る(世帯メンバー(夫)と、取引先(友達A)または世帯メンバー(妻)の組。計画Issue #340) */
function createBatch(name: string, extra: { partner?: 'friend' | 'spouse'; settlementBatchGroupId?: number | null; sortOrder?: number } = {}) {
  const { partner = 'friend', ...rest } = extra
  return batches.create({
    name,
    type: 'expense_splitting',
    householdMemberId: memberId,
    partner: partner === 'friend' ? { kind: 'counterparty', id: friendId } : { kind: 'householdMember', id: spouseId },
    ...rest,
  })
}

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  batches = new SqlJsSettlementBatchRepository(db)
  groups = new SqlJsSettlementBatchGroupRepository(db)
  counterparties = new SqlJsCounterpartyRepository(db)
  const members = new SqlJsHouseholdMemberRepository(db)
  memberId = members.create({ name: '夫' }).id
  spouseId = members.create({ name: '妻' }).id
  friendId = counterparties.create({ name: '友達A' }).id
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})

function renderTab() {
  const partners = {
    members: new SqlJsHouseholdMemberRepository(db).findAll(),
    counterparties: counterparties.findAll(),
    counterpartyGroups: new SqlJsCounterpartyGroupRepository(db).findAll(),
  }
  render(
    <I18nextProvider i18n={i18n}>
      <SettlementBatchPartnersContext.Provider value={partners}>
      <UnsavedGuardHarness>
        <SettlementBatchMasterTab
          settlementBatchRepository={batches}
          settlementBatchGroupRepository={groups}
          counterpartyRepository={counterparties}
          counterpartyGroupRepository={new SqlJsCounterpartyGroupRepository(db)}
          journalEntryRepository={new SqlJsJournalEntryRepository(db)}
        />
      </UnsavedGuardHarness>
      </SettlementBatchPartnersContext.Provider>
    </I18nextProvider>,
  )
}

const panel = (name: string) => within(screen.getByRole('region', { name }))
const open = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))

/** 選択欄(共通の選択欄)を開き、検索で絞ってから選ぶ。labelは欄の名称、scopeは操作する範囲 */
function choose(label: string, name: string, scope: { getByRole: typeof screen.getByRole } = screen) {
  fireEvent.click(scope.getByRole('button', { name: new RegExp('^' + label) }))
  const dialog = within(screen.getByRole('dialog', { name: label }))
  fireEvent.change(dialog.getByRole('searchbox'), { target: { value: name } })
  fireEvent.click(dialog.getByRole('button', { name }))
}

describe('SettlementBatchMasterTab', () => {
  it('追加ボタンは「+ グループ」「+ 精算バッチ」と表示し、ボタンの名前は「〜を追加」になる', async () => {
    renderTab()

    expect(await screen.findByRole('button', { name: 'グループを追加' })).toHaveTextContent('+ グループ')
    expect(screen.getByRole('button', { name: '精算バッチを追加' })).toHaveTextContent('+ 精算バッチ')
  })

  it('「すべての精算バッチ」の見出しの下に、グループと精算バッチがツリーで表示される', async () => {
    const group = groups.create({ name: '2026年' })
    createBatch('沖縄旅行', { settlementBatchGroupId: group.id })

    renderTab()
    await expandAllGroups()

    expect(await screen.findByText('すべての精算バッチ')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '2026年' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '沖縄旅行' })).toBeInTheDocument()
  })

  it('未分類のバッチ(グループなし)も一覧に出る', async () => {
    createBatch('忘年会')

    renderTab()

    expect(await screen.findByRole('button', { name: '忘年会' })).toBeInTheDocument()
  })

  it('精算バッチを選ぶと右パネルに名称と所属グループが出て、名称を保存できる', async () => {
    const group = groups.create({ name: '2026年' })
    const batch = createBatch('沖縄旅行', { settlementBatchGroupId: group.id })
    renderTab()
    await expandAllGroups()
    await open('沖縄旅行')

    const editor = panel('精算バッチの編集')
    expect(editor.getByRole('button', { name: '所属グループ: 2026年' })).toBeInTheDocument()
    fireEvent.change(editor.getByLabelText('名称'), { target: { value: '沖縄家族旅行' } })
    fireEvent.click(editor.getByRole('button', { name: '保存' }))

    await waitFor(() => expect(batches.findById(batch.id)!.name).toBe('沖縄家族旅行'))
  })

  it('所属グループを選び直すと、すぐに別のグループへ移る', async () => {
    const y2025 = groups.create({ name: '2025年' })
    const y2026 = groups.create({ name: '2026年' })
    const batch = createBatch('京都旅行', { settlementBatchGroupId: y2025.id })
    renderTab()
    await expandAllGroups()
    await open('京都旅行')

    choose('所属グループ', '2026年', panel('精算バッチの編集'))

    await waitFor(() => expect(batches.findById(batch.id)!.settlementBatchGroupId).toBe(y2026.id))
  })

  it('組(世帯メンバー × 相手)は、ツリーの列と右パネルに読み取り専用で出て、編集欄はない(計画Issue #340)', async () => {
    createBatch('沖縄旅行')
    createBatch('外食', { partner: 'spouse' })
    renderTab()

    await open('沖縄旅行')

    const editor = panel('精算バッチの編集')
    expect(editor.getByText('夫 × 友達A')).toBeInTheDocument()
    expect(editor.getByText(/組は作成後に変更できません/)).toBeInTheDocument()
    expect(editor.queryByRole('button', { name: /^相手/ })).toBeNull()
    expect(screen.getAllByText('夫 × 友達A').length).toBeGreaterThan(0)
    expect(screen.getAllByText('夫 × 妻').length).toBeGreaterThan(0)
  })

  it('「下へ」で並び順が入れ替わる', async () => {
    const first = createBatch('A', { sortOrder: 0 })
    const second = createBatch('B', { sortOrder: 1 })
    renderTab()
    await open('A')

    fireEvent.click(panel('精算バッチの編集').getByRole('button', { name: '下へ' }))

    await waitFor(() => expect(batches.findById(first.id)!.sortOrder).toBe(1))
    expect(batches.findById(second.id)!.sortOrder).toBe(0)
  })

  it('「グループを追加」でグループが作られ、編集パネルが開く', async () => {
    renderTab()

    fireEvent.click(await screen.findByRole('button', { name: 'グループを追加' }))

    expect(await screen.findByRole('region', { name: 'グループの編集' })).toBeInTheDocument()
    expect(groups.findAll()).toHaveLength(1)
  })

  it('「精算バッチを追加」は組(世帯メンバーと相手)を決めるダイアログを開き、決めて追加すると精算バッチが作られて編集パネルが開く', async () => {
    renderTab()

    fireEvent.click(await screen.findByRole('button', { name: '精算バッチを追加' }))
    const dialog = within(await screen.findByRole('dialog', { name: '精算バッチを追加' }))
    fireEvent.change(dialog.getByLabelText('バッチ名'), { target: { value: '新しい旅行' } })
    fireEvent.click(dialog.getByRole('button', { name: /^世帯メンバー/ }))
    fireEvent.click(screen.getByRole('button', { name: '夫' }))
    fireEvent.click(dialog.getByRole('button', { name: /^相手/ }))
    fireEvent.click(screen.getByRole('button', { name: '友達A' }))
    fireEvent.click(dialog.getByRole('button', { name: '追加' }))

    expect(await screen.findByRole('region', { name: '精算バッチの編集' })).toBeInTheDocument()
    expect(batches.findAll()).toHaveLength(1)
    expect(batches.findAll()[0]).toMatchObject({ name: '新しい旅行', type: 'expense_splitting', householdMemberId: memberId, counterpartyId: friendId })
  })

  it('組を決めるダイアログをキャンセルすると、精算バッチは作られず、編集パネルも開かない', async () => {
    renderTab()

    fireEvent.click(await screen.findByRole('button', { name: '精算バッチを追加' }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: '精算バッチを追加' })).getByRole('button', { name: 'キャンセル' }))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '精算バッチを追加' })).toBeNull())
    expect(batches.findAll()).toHaveLength(0)
    expect(screen.queryByRole('region', { name: '精算バッチの編集' })).toBeNull()
  })

  it('使われていない精算バッチは、「削除」を2回押すと削除される', async () => {
    const batch = createBatch('沖縄旅行')
    renderTab()
    await open('沖縄旅行')

    fireEvent.click(panel('精算バッチの編集').getByRole('button', { name: '削除' }))
    expect(batches.findById(batch.id)).not.toBeNull()
    fireEvent.click(panel('精算バッチの編集').getByRole('button', { name: '本当に削除する' }))

    await waitFor(() => expect(batches.findById(batch.id)).toBeNull())
  })

  it('仕訳で使用中の精算バッチは、削除ボタンが押せず、理由が表示される', async () => {
    const batch = createBatch('沖縄旅行')
    const accounts = new SqlJsAccountRepository(db)
    const cashId = accounts.create({ category: 'asset', name: '現金', isReconcilable: false }).id
    // 精算バッチのタグを付けられるのは、システム管理の立替金・未払金だけ
    const advanceId = accounts.create({ category: 'asset', name: '立替金', isReconcilable: false, isSystemManaged: true }).id
    new SqlJsJournalEntryRepository(db).create({
      entryDate: '2026-11-01',
      householdMemberId: memberId,
      lines: [
        { householdMemberId: memberId, accountId: advanceId, side: 'debit', amount: 1000, settlementBatchId: batch.id },
        { householdMemberId: memberId, accountId: cashId, side: 'credit', amount: 1000 },
      ],
    })
    renderTab()
    await open('沖縄旅行')

    const editor = panel('精算バッチの編集')

    expect(editor.getByRole('button', { name: '削除' })).toBeDisabled()
    expect(editor.getByText(/仕訳の明細1行で使用中のため削除できません/)).toBeInTheDocument()
  })

  it('右パネルに有効/無効のボタンは出ない(クローズは振替仕訳を伴う精算タブの操作のため)', async () => {
    createBatch('沖縄旅行')
    renderTab()
    await open('沖縄旅行')

    const editor = panel('精算バッチの編集')

    expect(editor.queryByRole('button', { name: /^(無効にする|有効にする)$/ })).not.toBeInTheDocument()
    expect(editor.getByRole('button', { name: '削除' })).toBeInTheDocument()
  })

  it('クローズ済み(精算済み)の精算バッチも一覧に出て、移動・改名ができる', async () => {
    const batch = createBatch('京都旅行')
    batches.deactivate(batch.id)
    renderTab()

    await open('京都旅行')
    fireEvent.change(panel('精算バッチの編集').getByLabelText('名称'), { target: { value: '京都旅行2025' } })
    fireEvent.click(panel('精算バッチの編集').getByRole('button', { name: '保存' }))

    await waitFor(() => expect(batches.findById(batch.id)).toMatchObject({ name: '京都旅行2025', isActive: false }))
  })
})
