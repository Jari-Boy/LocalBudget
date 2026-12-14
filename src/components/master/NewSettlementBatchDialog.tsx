import { useState } from 'react'
import type { HouseholdMember } from '../../domain/household-member/HouseholdMember'
import type { NewSettlementBatchInput, SettlementBatchPartner } from '../../domain/settlement-batch/SettlementBatch'
import { QuickCreateDialog } from '../statement-import/QuickCreateDialog'
import { MemberSelect } from './MemberSelect'
import { PartnerSelect } from './PartnerSelect'
import { useSettlementBatchGroups } from './SettlementBatchGroupsContext'
import { useSettlementBatchPartners } from './SettlementBatchPartnersContext'

export interface NewSettlementBatchDialogProps {
  /** 作る。失敗したら例外を投げる(ダイアログは開いたままエラーを出す) */
  onSubmit: (input: NewSettlementBatchInput) => Promise<void>
  onCancel: () => void
  /** 名前の入力欄の下に出す注意(同名のバッチがあるなど)。nullなら出さない */
  nameNotice?: (name: string) => string | null
}

/**
 * 精算バッチをその場で作るダイアログ(計画Issue #269。計画Issue #340で、世帯メンバーと相手を必須にした)。
 * バッチ名・世帯メンバー・相手(世帯メンバーまたは取引先)のすべてがそろうまで追加できない。組は作成後に変更できないため、
 * ここで決める。相手の候補には、選んだ世帯メンバー自身を出さない(同じ人どうしの組は作れない)。
 * 選択肢は、SettlementBatchPartnersProviderから受け取る。親のグループ(案件)は任意で、精算バッチグループがあるときだけ、
 * 割勘タブの案件の追加と同じ「親のグループ」の欄(階層のインデントつき)を出す。
 */
export function NewSettlementBatchDialog({ onSubmit, onCancel, nameNotice }: NewSettlementBatchDialogProps) {
  const { members, counterparties, counterpartyGroups } = useSettlementBatchPartners()
  const batchGroups = useSettlementBatchGroups()
  const [memberId, setMemberId] = useState('')
  const [partner, setPartner] = useState<SettlementBatchPartner | null>(null)
  const memberIdNumber = memberId === '' ? null : Number(memberId)
  const excludedMemberIds = new Set(memberIdNumber === null ? [] : [memberIdNumber])
  // 個人のメンバーだけを組に使う(グループのメンバーは、仕訳の行の世帯メンバーにできないため)
  const individuals = (m: HouseholdMember) => !m.isGroup

  return (
    <QuickCreateDialog
      title="精算バッチを追加"
      nameLabel="バッチ名"
      nameNotice={nameNotice}
      failedMessage="精算バッチの追加に失敗しました"
      submitDisabled={memberIdNumber === null || partner === null}
      groupField={batchGroups.length === 0 ? undefined : { label: '親のグループ', groups: batchGroups }}
      onSubmit={async (name, groupId) => {
        if (memberIdNumber === null || partner === null) return
        await onSubmit({
          name,
          householdMemberId: memberIdNumber,
          partner,
          ...(groupId === null ? {} : { settlementBatchGroupId: groupId }),
        })
      }}
      onCancel={onCancel}
    >
      <div className="import-field">
        <span className="import-field__label">世帯メンバー</span>
        <MemberSelect
          label="世帯メンバー"
          members={members}
          filter={individuals}
          value={memberId}
          onChange={(next) => {
            setMemberId(next)
            // 選んだ世帯メンバーと同じ人が相手に残っていたら外す
            if (partner?.kind === 'householdMember' && String(partner.id) === next) setPartner(null)
          }}
          placeholder="世帯メンバーを選ぶ"
        />
      </div>
      <div className="import-field">
        <span className="import-field__label">相手</span>
        <PartnerSelect
          label="相手"
          members={members.filter(individuals)}
          counterparties={counterparties}
          counterpartyGroups={counterpartyGroups}
          value={partner}
          onChange={setPartner}
          excludedMemberIds={excludedMemberIds}
        />
        <span className="import-note">世帯メンバーと相手は、作成後は変更できません。</span>
      </div>
    </QuickCreateDialog>
  )
}
