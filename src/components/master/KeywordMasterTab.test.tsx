// @vitest-environment jsdom
/**
 * KeywordMasterTab(マスタ画面の「キーワード」タブ、計画Issue #219)のコンポーネントテスト。
 * キーワードルール(取引先・相手科目とも任意)の一覧表示、列見出しの押下による昇順・降順の並び替え、
 * 追加・編集・削除、相手科目が資産・負債のときの取引先の無効化、不正な入力(空・重複・対象なし)の
 * 共通検証による拒否を、sql.jsのNode実装(createTestDatabase)で確認する。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Database } from 'sql.js'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../infrastructure/i18n/i18n'
import { createTestDatabase } from '../../infrastructure/db/createTestDatabase'
import { runMigrations } from '../../infrastructure/db/migrations'
import { SqlJsAccountGroupRepository } from '../../infrastructure/db/SqlJsAccountGroupRepository'
import { SqlJsAccountRepository } from '../../infrastructure/db/SqlJsAccountRepository'
import { SqlJsCounterpartyGroupRepository } from '../../infrastructure/db/SqlJsCounterpartyGroupRepository'
import { SqlJsCounterpartyRepository } from '../../infrastructure/db/SqlJsCounterpartyRepository'
import { SqlJsHouseholdMemberRepository } from '../../infrastructure/db/SqlJsHouseholdMemberRepository'
import { SqlJsKeywordRuleRepository } from '../../infrastructure/db/SqlJsKeywordRuleRepository'
import { KeywordMasterTab } from './KeywordMasterTab'

let db: Database
let rules: SqlJsKeywordRuleRepository
let cashId: number
let foodId: number
let aeonId: number

beforeEach(async () => {
  db = await createTestDatabase()
  runMigrations(db)
  rules = new SqlJsKeywordRuleRepository(db)
  const accounts = new SqlJsAccountRepository(db)
  cashId = accounts.create({ category: 'asset', name: '現金', isReconcilable: false }).id
  foodId = accounts.create({ category: 'expense', name: '食費', isReconcilable: null }).id
  aeonId = new SqlJsCounterpartyRepository(db).create({ name: 'イオン' }).id
})

afterEach(cleanup)

function renderTab() {
  render(
    <I18nextProvider i18n={i18n}>
      <KeywordMasterTab
        keywordRuleRepository={rules}
        counterpartyRepository={new SqlJsCounterpartyRepository(db)}
        counterpartyGroupRepository={new SqlJsCounterpartyGroupRepository(db)}
        accountRepository={new SqlJsAccountRepository(db)}
        accountGroupRepository={new SqlJsAccountGroupRepository(db)}
        householdMemberRepository={new SqlJsHouseholdMemberRepository(db)}
      />
    </I18nextProvider>,
  )
}

/** 科目・取引先の選択欄(共通の選択欄)を開き、検索で絞ってから選ぶ。scopeは編集パネルなどの範囲、labelは欄の名称 */
function chooseEntity(label: RegExp | string, name: string, scope: { getByRole: typeof screen.getByRole } = screen) {
  fireEvent.click(scope.getByRole('button', { name: typeof label === 'string' ? new RegExp('^' + label) : label }))
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: name } })
  fireEvent.click(within(dialog).getByRole('button', { name }))
}

/** 一覧のキーワードの行(世帯メンバー・取引先タブと同じツリー表。区分の見出し行・ヘッダー行は除く) */
const dataRows = () => screen.getAllByRole('row').filter((row) => within(row).queryByLabelText(/を選択$/) !== null)
const patternsInOrder = () => dataRows().map((row) => within(row).getAllByRole('button')[0].textContent)

describe('KeywordMasterTab', () => {
  it('追加ボタンは「+ キーワード」と表示し、ボタンの名前は「キーワードを追加」のまま(科目タブと表記をそろえる。計画Issue #322)', async () => {
    renderTab()

    expect(await screen.findByRole('button', { name: 'キーワードを追加' })).toHaveTextContent('+ キーワード')
  })

  it('登録済みのルールを、キーワード・取引先・相手科目の列で一覧し、既定はキーワードの昇順', async () => {
    rules.create({ pattern: 'VISA', accountId: cashId })
    rules.create({ pattern: 'AEON', counterpartyId: aeonId })
    renderTab()

    await screen.findByRole('table')

    expect(patternsInOrder()).toEqual(['AEON', 'VISA'])
    expect(within(dataRows()[0]).getByText('イオン')).toBeInTheDocument()
    expect(screen.queryByText('すべてのキーワード')).not.toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: /キーワード/ })).toHaveAttribute('aria-sort', 'ascending')
  })

  it('科目の列にはルールに指定した科目名だけを出し、取引先だけのルールは空にする(「取引先の既定」は出さない)', async () => {
    rules.create({ pattern: 'AEON', counterpartyId: aeonId })
    rules.create({ pattern: 'ATM', accountId: cashId })
    renderTab()
    await screen.findByRole('table')

    expect(screen.queryByText(/取引先の既定/)).not.toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: '科目' })).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: /相手科目/ })).not.toBeInTheDocument()
    expect(within(dataRows()[1]).getByText('現金')).toBeInTheDocument()
  })

  it('列見出しを押すと、その列で昇順と降順が入れ替わる', async () => {
    rules.create({ pattern: 'ATM', accountId: cashId })
    rules.create({ pattern: 'VISA', accountId: cashId })
    renderTab()
    await screen.findByRole('table')

    fireEvent.click(screen.getByRole('button', { name: 'キーワード' }))

    expect(patternsInOrder()).toEqual(['VISA', 'ATM'])
    expect(screen.getByRole('columnheader', { name: /キーワード/ })).toHaveAttribute('aria-sort', 'descending')
  })

  it('キーワードと相手科目を入力して追加でき、全角は正規化して保存する', async () => {
    renderTab()
    fireEvent.click(await screen.findByRole('button', { name: 'キーワードを追加' }))

    fireEvent.change(screen.getByLabelText(/^キーワード\(摘要/), { target: { value: 'ａｔｍ' } })
    chooseEntity(/^相手科目/, '現金')
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() => expect(rules.findAll()).toHaveLength(1))
    expect(rules.findAll()[0]).toMatchObject({ pattern: 'ATM', accountId: cashId, counterpartyId: null })
  })

  it('相手科目の選択欄に、ユーザー作成の資本科目は出て選べ、システム管理の「初期残高」は出ない(計画Issue #376)', async () => {
    const accounts = new SqlJsAccountRepository(db)
    const capital = accounts.create({ category: 'equity', name: '元入金', isReconcilable: null })
    accounts.create({ category: 'equity', name: '初期残高', isReconcilable: null, isSystemManaged: true })
    renderTab()
    fireEvent.click(await screen.findByRole('button', { name: 'キーワードを追加' }))

    fireEvent.change(screen.getByLabelText(/^キーワード\(摘要/), { target: { value: '出資' } })
    fireEvent.click(screen.getByRole('button', { name: /^相手科目/ }))
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: '初期残高' })).not.toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '元入金' }))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() => expect(rules.findAll()).toHaveLength(1))
    expect(rules.findAll()[0]).toMatchObject({ pattern: '出資', accountId: capital.id })
  })

  it('相手科目に資産・負債の科目を選ぶと、取引先は選べなくなる', async () => {
    renderTab()
    fireEvent.click(await screen.findByRole('button', { name: 'キーワードを追加' }))

    chooseEntity(/^相手科目/, '現金')

    expect(screen.getByRole('button', { name: /^取引先/ })).toBeDisabled()
  })

  it('取引先を選んで追加でき、選んだ取引先が保存される', async () => {
    renderTab()
    fireEvent.click(await screen.findByRole('button', { name: 'キーワードを追加' }))

    fireEvent.change(screen.getByLabelText(/^キーワード\(摘要/), { target: { value: 'AEON' } })
    chooseEntity(/^取引先/, 'イオン')
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    await waitFor(() => expect(rules.findAll()).toHaveLength(1))
    expect(rules.findAll()[0]).toMatchObject({ pattern: 'AEON', counterpartyId: aeonId, accountId: null })
  })

  it('取引先も相手科目も指定しないと保存できず、理由を表示する', async () => {
    renderTab()
    fireEvent.click(await screen.findByRole('button', { name: 'キーワードを追加' }))
    fireEvent.change(screen.getByLabelText(/^キーワード\(摘要/), { target: { value: 'XYZ' } })

    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('取引先か相手科目のどちらかを指定してください')
    expect(rules.findAll()).toHaveLength(0)
  })

  it('空のキーワード、同じ対象の重複は、共通の検証で拒否される', async () => {
    rules.create({ pattern: 'ATM', accountId: cashId })
    renderTab()
    fireEvent.click(await screen.findByRole('button', { name: 'キーワードを追加' }))
    chooseEntity(/^相手科目/, '現金')

    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('キーワードが空です')

    fireEvent.change(screen.getByLabelText(/^キーワード\(摘要/), { target: { value: 'atm' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('同じキーワードがすでにあります')
    expect(rules.findAll()).toHaveLength(1)
  })

  it('一覧の行を選んで編集・保存でき、削除もできる', async () => {
    const rule = rules.create({ pattern: 'ATM', accountId: cashId })
    renderTab()
    fireEvent.click(await screen.findByRole('button', { name: 'ATM' }))

    fireEvent.change(screen.getByLabelText(/^キーワード\(摘要/), { target: { value: 'セブン銀行' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(rules.findById(rule.id)?.pattern).toBe('セブン銀行'))

    fireEvent.click(await screen.findByRole('button', { name: 'セブン銀行' }))
    fireEvent.click(screen.getByRole('button', { name: '削除' }))
    await waitFor(() => expect(rules.findAll()).toHaveLength(0))
  })

  it('検索欄に入れた文字列で、キーワード・取引先・科目のどれかに一致する行だけに絞り込む', async () => {
    rules.create({ pattern: 'ATM', accountId: cashId })
    rules.create({ pattern: 'AEON', counterpartyId: aeonId })
    renderTab()
    await screen.findByRole('table')

    fireEvent.change(screen.getByLabelText('キーワードを検索'), { target: { value: 'イオン' } })

    expect(patternsInOrder()).toEqual(['AEON'])
  })

  it('ヘッダーの「すべて選択」で全行をチェックでき、2件以上チェックすると右に一括操作パネルが開く', async () => {
    rules.create({ pattern: 'ATM', accountId: cashId })
    rules.create({ pattern: 'AEON', counterpartyId: aeonId })
    renderTab()
    await screen.findByRole('table')

    fireEvent.click(screen.getByRole('checkbox', { name: 'すべて選択' }))

    expect(screen.getByRole('region', { name: '一括操作' })).toBeInTheDocument()
    expect(screen.getByText('2件を選択中')).toBeInTheDocument()
  })

  it('一括操作パネルで、選んだルールの科目をまとめて変更できる(取引先は変更しない)', async () => {
    const card = new SqlJsAccountRepository(db).create({ category: 'liability', name: '未払金', isReconcilable: false })
    rules.create({ pattern: 'ATM', accountId: cashId })
    rules.create({ pattern: 'VISA', accountId: cashId })
    renderTab()
    await screen.findByRole('table')
    fireEvent.click(screen.getByLabelText('ATMを選択'))
    fireEvent.click(screen.getByLabelText('VISAを選択'))

    const panel = within(screen.getByRole('region', { name: '一括操作' }))
    chooseEntity('科目', '未払金', panel)
    fireEvent.click(panel.getByRole('button', { name: '変更を適用' }))

    await waitFor(() => expect(rules.findAll().map((r) => r.accountId)).toEqual([card.id, card.id]))
  })

  it('一括操作パネルで、選んだルールの取引先をまとめて変更できる(科目は変更しない)', async () => {
    rules.create({ pattern: 'ATM', accountId: foodId })
    rules.create({ pattern: 'VISA', accountId: foodId })
    renderTab()
    await screen.findByRole('table')
    fireEvent.click(screen.getByLabelText('ATMを選択'))
    fireEvent.click(screen.getByLabelText('VISAを選択'))

    const panel = within(screen.getByRole('region', { name: '一括操作' }))
    chooseEntity('取引先', 'イオン', panel)
    fireEvent.click(panel.getByRole('button', { name: '変更を適用' }))

    await waitFor(() => expect(rules.findAll().map((r) => r.counterpartyId)).toEqual([aeonId, aeonId]))
    expect(rules.findAll().map((r) => r.accountId)).toEqual([foodId, foodId])
  })

  it('一括変更で併記できない組み合わせ(取引先+資産の科目)になるときは、理由を表示して何も変えない', async () => {
    rules.create({ pattern: 'AEON', counterpartyId: aeonId, accountId: foodId })
    rules.create({ pattern: 'AMAZON', counterpartyId: aeonId, accountId: foodId })
    renderTab()
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('checkbox', { name: 'すべて選択' }))

    const panel = within(screen.getByRole('region', { name: '一括操作' }))
    chooseEntity('科目', '現金', panel)
    fireEvent.click(panel.getByRole('button', { name: '変更を適用' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('取引先と相手科目を両方指定できるのは')
    expect(rules.findAll().map((r) => r.accountId)).toEqual([foodId, foodId])
  })

  it('一括操作パネルの「削除」は2回押すと、選んだルールをまとめて削除する', async () => {
    rules.create({ pattern: 'ATM', accountId: cashId })
    rules.create({ pattern: 'VISA', accountId: cashId })
    rules.create({ pattern: 'AEON', counterpartyId: aeonId })
    renderTab()
    await screen.findByRole('table')
    fireEvent.click(screen.getByLabelText('ATMを選択'))
    fireEvent.click(screen.getByLabelText('VISAを選択'))
    const panel = within(screen.getByRole('region', { name: '一括操作' }))

    // 削除ボタンは、押す前から赤(危険な操作)で表示する
    expect(panel.getByRole('button', { name: '選択した2件を削除' })).toHaveClass('master-btn--danger')
    fireEvent.click(panel.getByRole('button', { name: '選択した2件を削除' }))
    expect(rules.findAll()).toHaveLength(3)
    fireEvent.click(panel.getByRole('button', { name: '本当に削除する' }))

    await waitFor(() => expect(rules.findAll().map((r) => r.pattern)).toEqual(['AEON']))
  })

  it('一括操作パネルの「選択を解除」で、チェックを外してパネルを閉じる', async () => {
    rules.create({ pattern: 'ATM', accountId: cashId })
    rules.create({ pattern: 'VISA', accountId: cashId })
    renderTab()
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('checkbox', { name: 'すべて選択' }))

    fireEvent.click(within(screen.getByRole('region', { name: '一括操作' })).getByRole('button', { name: '選択を解除' }))

    expect(screen.queryByRole('region', { name: '一括操作' })).not.toBeInTheDocument()
  })

  describe('選択欄からその場で追加', () => {
    /** 選択欄を開き、検索欄の直下の「+ 新規追加」を押す */
    const pressCreate = (label: RegExp, scope: { getByRole: typeof screen.getByRole } = screen) => {
      fireEvent.click(scope.getByRole('button', { name: label }))
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^\+ .*追加$/ }))
    }

    it('編集パネルの取引先の「+ 新規追加」で取引先を作ると、その取引先が選ばれる(入力中のキーワードは保たれる)', async () => {
      renderTab()
      fireEvent.click(await screen.findByRole('button', { name: 'キーワードを追加' }))
      fireEvent.change(screen.getByLabelText(/^キーワード\(摘要/), { target: { value: 'スタバ' } })

      pressCreate(/^取引先/)
      const dialog = within(screen.getByRole('dialog', { name: '取引先を追加' }))
      fireEvent.change(dialog.getByLabelText('取引先名'), { target: { value: 'スターバックス' } })
      fireEvent.click(dialog.getByRole('button', { name: '追加' }))

      await waitFor(() => expect(new SqlJsCounterpartyRepository(db).findAll().map((c) => c.name)).toContain('スターバックス'))
      expect(await screen.findByRole('button', { name: /^取引先.*スターバックス/ })).toBeInTheDocument()
      expect(screen.getByLabelText(/^キーワード\(摘要/)).toHaveValue('スタバ')
    })

    it('編集パネルの科目の「+ 新規追加」で「科目を登録」が開き、区分は全区分から選べて、費用で始まる', async () => {
      renderTab()
      fireEvent.click(await screen.findByRole('button', { name: 'キーワードを追加' }))

      pressCreate(/^相手科目/)

      const select = within(screen.getByRole('dialog', { name: '科目を登録' })).getByLabelText('区分') as HTMLSelectElement
      expect(Array.from(select.options).map((o) => o.value)).toEqual(['asset', 'liability', 'revenue', 'expense', 'equity'])
      expect(select.value).toBe('expense')
    })

    it('一括操作パネルの取引先の「+ 新規追加」で取引先を作ると、その取引先が選ばれる', async () => {
      rules.create({ pattern: 'ATM', accountId: foodId })
      rules.create({ pattern: 'VISA', accountId: foodId })
      renderTab()
      await screen.findByRole('table')
      fireEvent.click(screen.getByLabelText('ATMを選択'))
      fireEvent.click(screen.getByLabelText('VISAを選択'))
      const panel = within(screen.getByRole('region', { name: '一括操作' }))

      pressCreate(/^取引先/, panel)
      const dialog = within(screen.getByRole('dialog', { name: '取引先を追加' }))
      fireEvent.change(dialog.getByLabelText('取引先名'), { target: { value: '新しい店' } })
      fireEvent.click(dialog.getByRole('button', { name: '追加' }))

      await waitFor(() => expect(new SqlJsCounterpartyRepository(db).findAll().map((c) => c.name)).toContain('新しい店'))
      expect(await panel.findByRole('button', { name: /^取引先.*新しい店/ })).toBeInTheDocument()
    })
  })
})
