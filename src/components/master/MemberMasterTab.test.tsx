// @vitest-environment jsdom
/**
 * MemberMasterTab(計画Issue #154)のコンポーネントテスト。
 * マスタ画面の「世帯メンバー」タブ: 名称・種類(個人/グループ)・状態の一覧、個人とグループの追加、
 * 右パネルでの名称の変更、グループの構成メンバーの追加・解除(現行の世帯メンバー管理画面から
 * 引き継ぐ)、有効/無効の切り替え、2回押しの削除と、仕訳・仕訳の起票者・科目の名義・定期仕訳ルールで
 * 使用中のときの削除不可の理由表示と、名称が未保存のまま別の行・別の画面へ移ろうとしたときの確認
 * (保存して移動・破棄して移動・キャンセル・保存失敗・設定オフ、計画Issue #190)を、sql.jsのNode実装(createTestDatabase)を使って確認する。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { saveUnsavedWarningEnabled } from '../common/unsaved-changes/unsavedWarningSetting'
import { UnsavedGuardHarness } from './UnsavedGuardHarness'
import type { Database } from 'sql.js'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../infrastructure/i18n/i18n'
import { createTestDatabase } from '../../infrastructure/db/createTestDatabase'
import { runMigrations } from '../../infrastructure/db/migrations'
import { SqlJsAccountRepository } from '../../infrastructure/db/SqlJsAccountRepository'
import { SqlJsHouseholdMemberRepository } from '../../infrastructure/db/SqlJsHouseholdMemberRepository'
import { SqlJsJournalEntryRepository } from '../../infrastructure/db/SqlJsJournalEntryRepository'
import { SqlJsRecurringTransactionRuleRepository } from '../../infrastructure/db/SqlJsRecurringTransactionRuleRepository'
import { MemberMasterTab } from './MemberMasterTab'
import { twoLineRuleLines } from '../../domain/recurring-transaction/twoLineRuleLines'

let db: Database
let members: SqlJsHouseholdMemberRepository
let accounts: SqlJsAccountRepository
let entries: SqlJsJournalEntryRepository

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  members = new SqlJsHouseholdMemberRepository(db)
  accounts = new SqlJsAccountRepository(db)
  entries = new SqlJsJournalEntryRepository(db)
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})

function renderTab() {
  render(
    <I18nextProvider i18n={i18n}>
      <UnsavedGuardHarness>
        <MemberMasterTab
          householdMemberRepository={members}
          accountRepository={accounts}
          journalEntryRepository={entries}
          recurringTransactionRuleRepository={new SqlJsRecurringTransactionRuleRepository(db)}
        />
      </UnsavedGuardHarness>
    </I18nextProvider>,
  )
}

const panel = () => within(screen.getByRole('region', { name: '世帯メンバーの編集' }))
const open = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))

/** メンバーを起票者にした仕訳を1件登録する */
function postEntry(authorId: number, lineMemberId = 1) {
  const expense = accounts.create({ category: 'expense', name: '食費', isReconcilable: null })
  const cash = accounts.create({ category: 'asset', name: '現金', isReconcilable: false })
  entries.create({
    entryDate: '2026-11-01',
    householdMemberId: authorId,
    lines: [
      { accountId: expense.id, side: 'debit', amount: 1000, householdMemberId: lineMemberId },
      { householdMemberId: 1, accountId: cash.id, side: 'credit', amount: 1000 },
    ],
  })
  return { expense, cash }
}

describe('MemberMasterTab', () => {
  it('追加ボタンは「+ 世帯メンバー」「+ グループ」と表示し、ボタンの名前は「〜を追加」のまま(科目タブと表記をそろえる。計画Issue #322)', async () => {
    renderTab()

    expect(await screen.findByRole('button', { name: '世帯メンバーを追加' })).toHaveTextContent('+ 世帯メンバー')
    expect(screen.getByRole('button', { name: 'グループを追加' })).toHaveTextContent('+ グループ')
  })

  it('名称・種類・状態の一覧が表示され、グループの種類には構成メンバーが出る', async () => {
    const husband = members.create({ name: '夫' })
    const wife = members.create({ name: '妻' })
    const couple = members.create({ name: '夫婦', isGroup: true })
    members.addGroupMember(couple.id, husband.id)
    members.addGroupMember(couple.id, wife.id)

    renderTab()

    const row = (await screen.findByRole('button', { name: '夫婦' })).closest('tr')!
    expect(within(row).getByText('グループ(夫・妻)')).toBeInTheDocument()
    const personRow = screen.getByRole('button', { name: '夫' }).closest('tr')!
    expect(within(personRow).getByText('個人')).toBeInTheDocument()
    // 状態の列は、文字でなく目のボタン(有効なら「無効にする」)で表す(計画Issue #322)
    expect(within(personRow).getByRole('button', { name: '夫を無効にする' })).toBeInTheDocument()
  })

  it('一覧の状態の目のボタンで、右パネルを開かずに無効にでき、押し直すと有効に戻る(計画Issue #322)', async () => {
    const husband = members.create({ name: '夫' })
    renderTab()

    fireEvent.click(await screen.findByRole('button', { name: '夫を無効にする' }))
    await waitFor(() => expect(members.findById(husband.id)!.isActive).toBe(false))
    expect(screen.queryByRole('region', { name: '世帯メンバーの編集' })).not.toBeInTheDocument()

    fireEvent.click(await screen.findByRole('button', { name: '夫を有効にする' }))
    await waitFor(() => expect(members.findById(husband.id)!.isActive).toBe(true))
  })

  it('「世帯メンバーを追加」で個人が、「グループを追加」でグループが作られ、編集パネルが開く', async () => {
    renderTab()

    fireEvent.click(await screen.findByRole('button', { name: '世帯メンバーを追加' }))
    await waitFor(() => expect(members.findAll()).toHaveLength(1))
    expect(members.findAll()[0].isGroup).toBe(false)
    expect(await screen.findByRole('region', { name: '世帯メンバーの編集' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'グループを追加' }))
    await waitFor(() => expect(members.findAll()).toHaveLength(2))
    expect(members.findAll()[1].isGroup).toBe(true)
  })

  it('名称を変えて保存すると、DBに反映される', async () => {
    const husband = members.create({ name: '夫' })
    renderTab()
    await open('夫')

    fireEvent.change(panel().getByLabelText('名称'), { target: { value: 'お父さん' } })
    fireEvent.click(panel().getByRole('button', { name: '保存' }))

    await waitFor(() => expect(members.findById(husband.id)!.name).toBe('お父さん'))
  })

  it('グループの構成メンバーは、チェックで追加・解除でき、すぐにDBへ反映される', async () => {
    const husband = members.create({ name: '夫' })
    members.create({ name: '妻' })
    const couple = members.create({ name: '夫婦', isGroup: true })
    renderTab()
    await open('夫婦')

    fireEvent.click(panel().getByRole('checkbox', { name: '夫' }))
    await waitFor(() => expect(members.findGroupMembers(couple.id).map((m) => m.id)).toEqual([husband.id]))

    fireEvent.click(panel().getByRole('checkbox', { name: '夫' }))
    await waitFor(() => expect(members.findGroupMembers(couple.id)).toHaveLength(0))
  })

  it('個人の編集パネルには、構成メンバーの欄が出ない', async () => {
    members.create({ name: '夫' })
    renderTab()
    await open('夫')

    expect(panel().queryByText('構成メンバー')).not.toBeInTheDocument()
  })

  it('「無効にする」と、DBで無効になり、「有効にする」で戻る', async () => {
    const husband = members.create({ name: '夫' })
    renderTab()
    await open('夫')

    fireEvent.click(panel().getByRole('button', { name: '無効にする' }))
    await waitFor(() => expect(members.findById(husband.id)!.isActive).toBe(false))

    fireEvent.click(await panel().findByRole('button', { name: '有効にする' }))
    await waitFor(() => expect(members.findById(husband.id)!.isActive).toBe(true))
  })

  it('使われていないメンバーは、「削除」を2回押すと削除される', async () => {
    const husband = members.create({ name: '夫' })
    renderTab()
    await open('夫')

    fireEvent.click(panel().getByRole('button', { name: '削除' }))
    expect(members.findById(husband.id)).not.toBeNull()
    fireEvent.click(panel().getByRole('button', { name: '本当に削除する' }))

    await waitFor(() => expect(members.findById(husband.id)).toBeNull())
  })

  it('仕訳の起票者になっているメンバーは、削除できず理由が表示される', async () => {
    const husband = members.create({ name: '夫' })
    postEntry(husband.id)
    renderTab()
    await open('夫')

    expect(panel().getByRole('button', { name: '削除' })).toBeDisabled()
    expect(panel().getByText(/仕訳の起票者1件で使用中のため削除できません/)).toBeInTheDocument()
  })

  it('仕訳の明細・科目の名義・定期仕訳ルールで使用中の理由も表示される', async () => {
    const author = members.create({ name: '妻' })
    const husband = members.create({ name: '夫' })
    const { expense, cash } = postEntry(author.id, husband.id)
    accounts.create({ category: 'asset', name: '楽天銀行', isReconcilable: true, householdMemberId: husband.id })
    new SqlJsRecurringTransactionRuleRepository(db).create({
      name: '家賃',
      lines: twoLineRuleLines(expense.id, cash.id, 1000),
      frequency: 'monthly',
      dayOfMonth: 1,
      bookkeeperHouseholdMemberId: husband.id,
    })
    renderTab()
    await open('夫')

    expect(panel().getByText(/仕訳の明細1行/)).toBeInTheDocument()
    expect(panel().getByText(/科目の名義1件/)).toBeInTheDocument()
    expect(panel().getByText(/定期仕訳ルール1件/)).toBeInTheDocument()
  })
})

describe('MemberMasterTab 未保存の編集の警告(計画Issue #190)', () => {
  /** 夫・妻を作り、夫を開いて名称を「夫さん」に書き換えた(未保存の)状態にする */
  async function editHusbandName() {
    members.create({ name: '夫' })
    members.create({ name: '妻' })
    renderTab()
    await open('夫')
    fireEvent.change(panel().getByLabelText('名称'), { target: { value: '夫さん' } })
  }
  const dialog = () => screen.queryByRole('dialog', { name: '未保存の変更があります' })

  it('名称を書き換えていないときは、別の行を選んでも確認は出ない', async () => {
    members.create({ name: '夫' })
    members.create({ name: '妻' })
    renderTab()
    await open('夫')
    await open('妻')
    expect(dialog()).not.toBeInTheDocument()
    expect(panel().getByLabelText('名称')).toHaveValue('妻')
  })

  it('開いただけ・入力を元の値に戻したときは、別の画面への移動でも確認は出ない', async () => {
    members.create({ name: '夫' })
    renderTab()
    await open('夫')
    fireEvent.change(panel().getByLabelText('名称'), { target: { value: '夫さん' } })
    fireEvent.change(panel().getByLabelText('名称'), { target: { value: '夫' } })
    fireEvent.click(screen.getByRole('link', { name: '他の画面へ' }))
    expect(dialog()).not.toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/other')
  })

  it('未保存のまま別の行を選ぶと確認が出て、キャンセルでは行を移らず入力が残る', async () => {
    await editHusbandName()
    await open('妻')
    expect(dialog()).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'キャンセル' }))
    expect(dialog()).not.toBeInTheDocument()
    expect(panel().getByLabelText('名称')).toHaveValue('夫さん')
  })

  it('「破棄して移動」で、保存せずに別の行へ移る', async () => {
    await editHusbandName()
    await open('妻')
    fireEvent.click(screen.getByRole('button', { name: '破棄して移動' }))
    expect(panel().getByLabelText('名称')).toHaveValue('妻')
    expect(members.findAll().map((m) => m.name)).toContain('夫')
  })

  it('「保存して移動」で、名称を保存してから別の行へ移る', async () => {
    await editHusbandName()
    await open('妻')
    fireEvent.click(screen.getByRole('button', { name: '保存して移動' }))
    await waitFor(() => expect(panel().getByLabelText('名称')).toHaveValue('妻'))
    expect(members.findAll().map((m) => m.name)).toContain('夫さん')
  })

  it('未保存のままサイドナビのリンクを押すと確認が出て、「破棄して移動」で移動する', async () => {
    await editHusbandName()
    fireEvent.click(screen.getByRole('link', { name: '他の画面へ' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/master/here')
    expect(dialog()).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '破棄して移動' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/other')
  })

  it('名称が空で保存できないときは、「保存して移動」でも移動せず、入力が残る', async () => {
    members.create({ name: '夫' })
    members.create({ name: '妻' })
    renderTab()
    await open('夫')
    fireEvent.change(panel().getByLabelText('名称'), { target: { value: '' } })
    await open('妻')
    fireEvent.click(screen.getByRole('button', { name: '保存して移動' }))
    await waitFor(() => expect(dialog()).not.toBeInTheDocument())
    expect(panel().getByLabelText('名称')).toHaveValue('')
  })

  it('設定が「出さない」のときは、未保存でも確認なしで別の行へ移る', async () => {
    saveUnsavedWarningEnabled(false)
    await editHusbandName()
    await open('妻')
    expect(dialog()).not.toBeInTheDocument()
    expect(panel().getByLabelText('名称')).toHaveValue('妻')
  })

  it('検索欄に入れた文字列で、名称に一致する世帯メンバーだけに絞り込める(計画Issue #219)', async () => {
    members.create({ name: '夫' })
    members.create({ name: '妻' })
    renderTab()
    await screen.findByRole('button', { name: '夫' })

    fireEvent.change(screen.getByLabelText('世帯メンバーを検索'), { target: { value: '妻' } })

    expect(screen.queryByRole('button', { name: '夫' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '妻' })).toBeInTheDocument()
  })
})


describe('MemberMasterTab 詳細パネルのキャンセル(計画Issue #237)', () => {
  it('変更が無い間は「キャンセル」が押せず、書き換えると押せて、押すと確認なしで保存済みの値に戻る', async () => {
    members.create({ name: '夫' })
    renderTab()
    await open('夫')
    expect(panel().getByRole('button', { name: 'キャンセル' })).toBeDisabled()
    fireEvent.change(panel().getByLabelText('名称'), { target: { value: '夫2' } })

    fireEvent.click(panel().getByRole('button', { name: 'キャンセル' }))

    expect(panel().getByLabelText('名称')).toHaveValue('夫')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(panel().getByRole('button', { name: 'キャンセル' })).toBeDisabled()
  })

  it('変更があるときのEscは「変更を破棄しますか?」を出し、「破棄する」で戻り、「編集を続ける」では入力が残る', async () => {
    members.create({ name: '夫' })
    renderTab()
    await open('夫')
    fireEvent.change(panel().getByLabelText('名称'), { target: { value: '夫2' } })

    fireEvent.keyDown(panel().getByLabelText('名称'), { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: '変更を破棄しますか?' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '編集を続ける' }))
    expect(panel().getByLabelText('名称')).toHaveValue('夫2')

    fireEvent.keyDown(panel().getByLabelText('名称'), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: '破棄する' }))
    expect(panel().getByLabelText('名称')).toHaveValue('夫')
  })

  it('変更が無いときのEscは、何も出さない', async () => {
    members.create({ name: '夫' })
    renderTab()
    await open('夫')
    fireEvent.keyDown(panel().getByLabelText('名称'), { key: 'Escape' })

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
