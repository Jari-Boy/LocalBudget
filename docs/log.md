# docs 更新履歴

OKF v0.2 の `log.md`。docs 配下の追加・構造変更・方針変更を日付ごとに新しい順で記録する。個々の設計判断は [decisions/](./decisions/index.md) に書く。

## 2026-12-20

* **Add**: [decisions/2026-12-20-02.md](./decisions/2026-12-20-02.md)(仕訳画面ヘッダーの起票の入口をラベル+3ボタンにする、計画Issue #446)を追加した。[decisions/2026-11-16-04.md](./decisions/2026-11-16-04.md)に一部置き換えの関係を足し、[architecture.md](./architecture.md)・[domain.md](./domain.md)・[domain/journal-templates.md](./domain/journal-templates.md)・[domain/statement-import.md](./domain/statement-import.md)・[guides/patterns.md](./guides/patterns.md)のボタン名を直した。
* **Add**: [decisions/2026-12-20-01.md](./decisions/2026-12-20-01.md)(オンボーディング・ヘルプ・about へのデザイン統一の適用、計画Issue #434)を追加した。[architecture.md](./architecture.md)に実装状況を追記し、[decisions/2026-12-19-07.md](./decisions/2026-12-19-07.md)の7項目目(「勘定科目」が未対応との記述)を誤りだった旨の訂正に書き換えた。

## 2026-12-19

* **Add**: [decisions/2026-12-19-07.md](./decisions/2026-12-19-07.md)(分析・予算・履歴へのデザイン統一の適用、計画Issue #433)を追加した。[architecture.md](./architecture.md)に実装状況を追記した。
* **Add**: [decisions/2026-12-19-06.md](./decisions/2026-12-19-06.md)(マスタ・設定へのデザイン統一の適用、計画Issue #432)を追加した。[architecture.md](./architecture.md)に実装状況を追記した。
* **Add**: [decisions/2026-12-19-05.md](./decisions/2026-12-19-05.md)(割勘・精算へのデザイン統一の適用、計画Issue #431)を追加した。[architecture.md](./architecture.md)に実装状況を追記した。
* **Add**: [decisions/2026-12-19-04.md](./decisions/2026-12-19-04.md)(絞り込みの選択欄で無効な項目も出す、計画Issue #439)を追加した。[decisions/2026-08-13-04.md](./decisions/2026-08-13-04.md)に一部置き換えの関係を足した。[architecture.md](./architecture.md)に実装状況を追記した。
* **Add**: [decisions/2026-12-19-03.md](./decisions/2026-12-19-03.md)(明細取込・証憑へのデザイン統一の適用、計画Issue #430)を追加した。[architecture.md](./architecture.md)に実装状況を追記した。
* **Add**: [decisions/2026-12-19-02.md](./decisions/2026-12-19-02.md)(仕訳の領域へのデザイン統一の適用、計画Issue #429)を追加した。[architecture.md](./architecture.md)に実装状況を追記した。
* **Add**: [decisions/2026-12-19-01.md](./decisions/2026-12-19-01.md)(旧テーマの撤去と、更新バナー・iOS 案内のトークン化、計画Issue #428)を追加した。[architecture.md](./architecture.md)に実装状況を追記した。

## 2026-12-18

* **Add**: [decisions/2026-12-18-02.md](./decisions/2026-12-18-02.md)(共通部品と全体の枠のデザイン統一。ボタンの仕様と、14px・18pxの寄せ方、計画Issue #427)を追加した。[architecture.md](./architecture.md)に実装状況を追記した。
* **Add**: [decisions/2026-12-18-01.md](./decisions/2026-12-18-01.md)(分析画面の財務諸表タブに純資産変動計算書をサブタブとして足す、計画Issue #435)を追加した。[domain/financial-statements.md](./domain/financial-statements.md)に実装状況を追記済み。

## 2026-12-16

* **Add**: [decisions/2026-12-16-10.md](./decisions/2026-12-16-10.md)(選択欄のポップアップの z-index を 65 にし、ModalDialog の背面に隠れて関連仕訳の追加ダイアログで選べなかった不具合を直す、計画Issue #425)を追加した。[domain/statement-import.md](./domain/statement-import.md)の「N行を上書き」の確認の背面を 66 に直した。
* **Add**: [decisions/2026-12-16-09.md](./decisions/2026-12-16-09.md)(画面全体のデザイン統一の基盤として、余白・角丸・文字サイズのスケール、用語集、CSSの生値の検出と許容リストを決める、計画Issue #414)を追加した。[architecture.md](./architecture.md)に実装状況を追記した。
* **Add**: [decisions/2026-12-16-08.md](./decisions/2026-12-16-08.md)(画面の中のメッセージを共通部品 InlineMessage、「読み込み中」を LoadingText にまとめ、未定義クラスを検出する、計画Issue #421)を追加した。[architecture.md](./architecture.md) に反映した。
* **Add**: [decisions/2026-12-16-07.md](./decisions/2026-12-16-07.md)(明細取込の証憑の記録と、科目をまたぐ重複の検知、計画Issue #417)を追加した。[domain/statement-import.md](./domain/statement-import.md) 1.10、[architecture.md](./architecture.md)、[guides/schema-migration.md](./guides/schema-migration.md)、[schema/statement_import.sql](./schema/statement_import.sql)、[index.md](./index.md) に反映した。
* **Add**: [decisions/2026-12-16-06.md](./decisions/2026-12-16-06.md)(割勘の下書き(一時保存)と、取り消しの「下書きに戻す」、計画Issue #410)を追加した。[domain/expense-splitting.md](./domain/expense-splitting.md) 1.5・1.8、[architecture.md](./architecture.md)、[guides/schema-migration.md](./guides/schema-migration.md)、[schema/journal.sql](./schema/journal.sql) に反映した。
* **Add**: [decisions/2026-12-16-05.md](./decisions/2026-12-16-05.md)(左のサイドナビを幅56pxのアイコンレールに折り畳めるようにする、計画Issue #416)を追加した。[architecture.md](./architecture.md) に反映した。
* **Add**: [decisions/2026-12-16-04.md](./decisions/2026-12-16-04.md)(仕訳の右パネルの保存・削除確認のキーを一覧にフォーカスがあっても効かせ、キーのガイドを左そろえ+折り返しにする、計画Issue #411)を追加した。[2026-12-16-03](./decisions/2026-12-16-03.md)に `partially_superseded_by` を足した。
* **Add**: [decisions/2026-12-16-03.md](./decisions/2026-12-16-03.md)(仕訳の行の操作の帯を右クリックメニューに移し、編集画面に保存・キャンセル・削除の共通のキー操作を付ける、計画Issue #411)を追加した。[2026-12-14-07](./decisions/2026-12-14-07.md)に `partially_superseded_by` を足した。[architecture.md](./architecture.md)・[domain/journal.md](./domain/journal.md) に反映した。
* **Add**: [decisions/2026-12-16-02.md](./decisions/2026-12-16-02.md)(複数タブの警告と外部更新の警告を固定コンテナ StickyBanners にまとめて画面上端に固定する、計画Issue #413)を追加した。[architecture.md](./architecture.md) に反映した。
* **Add**: [decisions/2026-12-16-01.md](./decisions/2026-12-16-01.md)(分析画面の比較を開いた直後から「前期」にし、仕訳行ダイアログで当期と比較期を切り替えて見られるようにする、計画Issue #409)を追加した。[architecture.md](./architecture.md) に反映した。

## 2026-12-15

* **Add**: [decisions/2026-12-15-02.md](./decisions/2026-12-15-02.md)(共通ダイアログ ModalDialog を createPortal で body 直下に出す、計画Issue #403)を追加した。[architecture.md](./architecture.md) に反映した。

## 2026-12-14

* **Add**: [decisions/2026-12-14-09.md](./decisions/2026-12-14-09.md)(関連仕訳の行をチェックしてまとめて外す・移す。一括操作バーは設けない、計画Issue #371)を追加した。[domain/journal.md](./domain/journal.md) に反映した。
* **Add**: [decisions/2026-12-14-08.md](./decisions/2026-12-14-08.md)(割勘仕訳を取り消したら、割勘専用の関連仕訳グループも消す)を追加した。[2026-12-10-08](./decisions/2026-12-10-08.md)に `partially_superseded_by` を足した。[domain/journal.md](./domain/journal.md)・[domain/expense-splitting.md](./domain/expense-splitting.md)・[schema/journal.sql](./schema/journal.sql)(スキーマv20)に反映した。
* **Add**: [decisions/2026-12-14-07.md](./decisions/2026-12-14-07.md)(仕訳の行エディタと一覧のインライン編集の行操作と、行を線で区切る見た目、計画Issue #397)を追加した。[2026-11-29-02](./decisions/2026-11-29-02.md)・[2026-11-12-07](./decisions/2026-11-12-07.md)に `partially_superseded_by` を足した。表示専用の見た目も通常の行にそろえたため、[2026-12-14-01](./decisions/2026-12-14-01.md) にも足した。
* **Add**: [decisions/2026-12-14-06.md](./decisions/2026-12-14-06.md)(仕訳の詳細ダイアログに「この仕訳に移動」を足し、仕訳一覧のその仕訳を仕訳単位で開く。仕訳を指定して開いた訪問だけ仕訳単位にし、保存済みの表示方式は書き換えない(計画Issue #391)。2026-11-12-07を一部置き換える)
* **Add**: [decisions/2026-12-14-03.md](./decisions/2026-12-14-03.md)(仕訳の下書き明細に精算バッチの列を持たせ、保存時は検証せず確定時に検証する、計画Issue #387)を追加した。[domain/journal.md](./domain/journal.md)・[domain/settlement.md](./domain/settlement.md)・[architecture.md](./architecture.md) に反映した。
* **Add**: [decisions/2026-12-14-02.md](./decisions/2026-12-14-02.md)(確定済みの仕訳の詳細に「この仕訳から起票」のメニューを置き、コピーして起票(金額あり・なし)・関連仕訳を起票・相殺仕訳を起票を新規仕訳フォームへの展開で行う。「この仕訳を割勘」のボタンは外す、計画Issue #385)を追加した。`2026-11-08-01`・`2026-11-09-02` を一部置き換え済みにした。[domain/journal.md](./domain/journal.md) に反映した。
* **Add**: [decisions/2026-12-14-01.md](./decisions/2026-12-14-01.md)(自動調整仕訳の詳細を、通常の仕訳の詳細と同じ部品の表示専用モードで出す、計画Issue #383)を追加した。[domain/journal.md](./domain/journal.md) に反映した。

## 2026-12-13

* **Add**: [decisions/2026-12-13-02.md](./decisions/2026-12-13-02.md)(仕訳の編集ダイアログを共通部品にして、分析・予算・割勘履歴・精算の詳細と関連仕訳から仕訳画面へ移らずに編集できるようにする、計画Issue #382)を追加した。`2026-12-07-02`・`2026-12-12-02` を一部置き換え済みにした。[domain/journal.md](./domain/journal.md)・[domain/expense-splitting.md](./domain/expense-splitting.md)・[domain/financial-statements.md](./domain/financial-statements.md)・[architecture.md](./architecture.md) に反映した。

## 2026-12-12

* **Add**: [decisions/2026-12-12-02.md](./decisions/2026-12-12-02.md)(割勘タブの候補表の仕訳を、編集アイコンから開く編集ダイアログで直せるようにする、計画Issue #378)を追加した。`2026-11-23-03` を一部置き換え済みにした。[domain/expense-splitting.md](./domain/expense-splitting.md) 1.7に反映した。

## 2026-12-10

* **Add**: [decisions/2026-12-10-08.md](./decisions/2026-12-10-08.md)(割勘の関連仕訳は、元仕訳の既存グループへ参加せず、元仕訳と割勘仕訳だけの新規グループ1つで結ぶ、計画Issue #369)を追加した。`2026-12-10-05` を置き換え済みにした。[domain/journal.md](./domain/journal.md)・[domain/expense-splitting.md](./domain/expense-splitting.md) に反映した。
* **Add**: [decisions/2026-12-10-07.md](./decisions/2026-12-10-07.md)(関連仕訳の追加を、複数選択できるModalDialogに置き換える、計画Issue #367)を追加した。`2026-11-29-02` を一部置き換え済みにした。[domain/journal.md](./domain/journal.md)・[architecture.md](./architecture.md)・[guides/patterns.md](./guides/patterns.md) に反映した。
* **Add**: [decisions/2026-12-10-06.md](./decisions/2026-12-10-06.md)(関連仕訳と分析ダイアログの仕訳行を共通の6列の表に揃え、関連仕訳の操作を「⋯」メニューにまとめる。精算タブの「このバッチの仕訳」に起票者の列を足し、関連仕訳の行は詳細ダイアログを出し、ボタン名を「この仕訳を編集」に改める、計画Issue #364)を追加した。`2026-12-09-04` を一部置き換え済みにした。[domain/journal.md](./domain/journal.md)・[domain/financial-statements.md](./domain/financial-statements.md) ・[domain/settlement.md](./domain/settlement.md) に反映した。
* **Add**: [decisions/2026-12-10-05.md](./decisions/2026-12-10-05.md)(割勘では、選んだ全ての元仕訳から割勘仕訳が辿れるよう、専用の関連仕訳グループの結び方を使う、計画Issue #363)を追加した。[domain/journal.md](./domain/journal.md)・[domain/expense-splitting.md](./domain/expense-splitting.md) に反映した。
* **Add**: [decisions/2026-12-10-04.md](./decisions/2026-12-10-04.md)(精算タブで、同じ世帯メンバーの未収金と未払金を純額で出し、精算完了のクローズで相殺する。向きのカードは純額が0でない組ごと、計画Issue #362)を追加した。`2026-12-06-01`・`2026-11-09-02` を一部置き換え済みにした。[domain/settlement.md](./domain/settlement.md) 1.9に反映した。
* **Add**: [decisions/2026-12-10-03.md](./decisions/2026-12-10-03.md)(精算タブの「バッチの操作」を廃止し、クローズを「精算完了」に集約する。精算済みバッチに「再オープン」を置き、固定バーを折りたためるようにする、計画Issue #359)を追加した。`2026-12-06-01`・`2026-11-23-04` を一部置き換え済みにした。[domain/settlement.md](./domain/settlement.md) 1.9に反映した。
* **Add**: [decisions/2026-12-10-02.md](./decisions/2026-12-10-02.md)(仕訳の絞り込み欄を、割勘・精算では候補表のカード内に置き、下スクロールで隠れ・上スクロールで出る枠にし、起票者の軸を足す、計画Issue #355)を追加した。`2026-11-23-01`・`2026-11-28-05` を一部置き換え済みにした。[domain/journal.md](./domain/journal.md)・[architecture.md](./architecture.md) に反映した。

## 2026-12-09

* **Add**: [decisions/2026-12-09-06.md](./decisions/2026-12-09-06.md)(精算タブの「+ 精算の仕訳を起票」を、仕訳画面の新規仕訳と同じ入力欄のダイアログに置き換える、計画Issue #341)を追加した。`2026-11-09-02`・`2026-12-06-01` を一部置き換える。
* **Add**: [decisions/2026-12-09-05.md](./decisions/2026-12-09-05.md)(「今日」を現地時刻で求める共通関数 localToday、計画Issue #347)を追加した。
* **Add**: [decisions/2026-12-09-04.md](./decisions/2026-12-09-04.md)(分析画面のダイアログの仕訳行の表・仕訳の詳細の作り直し・列幅の調整・ダイアログの幅、計画Issue #351)を追加した。`2026-12-07-02` を一部置き換え済みにした。
* **Add**: [decisions/2026-12-09-02.md](./decisions/2026-12-09-02.md)(分析画面の財務諸表の字下げ・金額の「△」表記・BSの棒グラフと貸借一致の表示の削除・右クリックメニュー、計画Issue #339 フェーズD)を追加した。`2026-11-09-03`・`2026-12-07-02` を一部置き換え済みにした。
* **Add**: [decisions/2026-12-09-01.md](./decisions/2026-12-09-01.md)(分析画面の最初の期間を最も新しい仕訳の月にする、計画Issue #339)を追加した。`2026-12-07-01` を一部置き換え済みにした。

## 2026-12-07

* **Add**: [decisions/2026-12-07-02.md](./decisions/2026-12-07-02.md)(費用の内訳の切り口とグループをその場で開く階層、「その他」の棒のはみ出しの修正、グラフのツールチップの位置、計画Issue #339 フェーズB)を追加した。`2026-11-09-03`・`2026-12-07-01` を一部置き換え済みにした。
* **Add**: [decisions/2026-12-07-01.md](./decisions/2026-12-07-01.md)(分析画面の期間を「月｜年」の単位と◀▶で選ぶ形にし、精算バッチの絞り込みを足す、計画Issue #339 フェーズA)を追加した。[domain/financial-statements.md](./domain/financial-statements.md)・[domain/settlement.md](./domain/settlement.md) に反映した。[decisions/2026-11-09-03.md](./decisions/2026-11-09-03.md)は一部置き換え済みとした。

## 2026-12-06

* **Add**: [decisions/2026-12-06-01.md](./decisions/2026-12-06-01.md)(精算タブの刷新、計画Issue #342)を追加した。精算タブをバッチの一覧と作業画面の2画面にし、仕訳の全行から紐づける行を選び、科目を変えて紐づけられる行を足し、バッチの管理操作を一覧のダイアログへ移した。[domain/settlement.md](./domain/settlement.md) 1.9に反映した。[decisions/2026-11-04-02.md](./decisions/2026-11-04-02.md)・[decisions/2026-12-03-01.md](./decisions/2026-12-03-01.md)は一部置き換え済みとした。

## 2026-12-05

* **Update**: [decisions/2026-12-03-01.md](./decisions/2026-12-03-01.md) の決定7に、精算タブの左の一覧の案件ごとのまとめと、履歴タブの「案件」の列を足した(計画Issue #340)。履歴を案件ごとにまとめる案は採らなかった。[domain/settlement.md](./domain/settlement.md)・[domain/expense-splitting.md](./domain/expense-splitting.md)・[architecture.md](./architecture.md) に反映した。
* **Update**: [decisions/2026-12-03-01.md](./decisions/2026-12-03-01.md) に、割勘1回につき仕訳1件の決定(項8)を足した(計画Issue #340)。分担相手ごとに仕訳を分ける従来の方針をやめ、取り消し・バッチの削除・履歴の扱いを変えた。[domain/expense-splitting.md](./domain/expense-splitting.md)・[domain/settlement.md](./domain/settlement.md)・[architecture.md](./architecture.md) に反映した。
* **Update**: [decisions/2026-12-03-01.md](./decisions/2026-12-03-01.md) の案件の扱いを、実機確認で変更した(計画Issue #340)。摘要と同名のグループの自動作成をやめ、案件を割勘タブで必須で選ぶ精算バッチのグループにし、摘要は任意に、新しいバッチ名は「案件 | 世帯メンバー × 相手」、バッチは組ごとに選べるようにした。[domain/expense-splitting.md](./domain/expense-splitting.md)・[domain/settlement.md](./domain/settlement.md)・[architecture.md](./architecture.md) に反映した。

## 2026-12-03

* **Creation**: [decisions/2026-12-03-01.md](./decisions/2026-12-03-01.md) を追加した(計画Issue #340、精算バッチを「世帯メンバー + 相手」の組にし、割勘を相手・立替者ごとのバッチに分ける。スキーマv16)。[domain/settlement.md](./domain/settlement.md)・[domain/expense-splitting.md](./domain/expense-splitting.md)・[domain/counterparties.md](./domain/counterparties.md)・[domain/household-members.md](./domain/household-members.md)・[architecture.md](./architecture.md)・[guides/schema-migration.md](./guides/schema-migration.md) に反映した。

## 2026-12-01

* **Creation**: [decisions/2026-12-01-01.md](./decisions/2026-12-01-01.md) を追加した(計画Issue #334 項目4、公開前の文書整備と「このアプリについて」、摘要の虫眼鏡を初回確認つきのボタンへ)。2026-11-25-01 を一部置き換える。[domain/statement-import.md](./domain/statement-import.md)・[architecture.md](./architecture.md)・[guides/deploy-cloudflare-pages.md](./guides/deploy-cloudflare-pages.md) に反映した。

## 2026-11-30

* **Creation**: [decisions/2026-11-30-09.md](./decisions/2026-11-30-09.md) と [guides/deploy-cloudflare-pages.md](./guides/deploy-cloudflare-pages.md) を追加した(計画Issue #334、セキュリティヘッダーのHTTP配信とデプロイ手順)。2026-08-03-11 を一部置き換える。[architecture.md](./architecture.md) の7章・11章と [guides/knowledge.md](./guides/knowledge.md) に反映した。
* **Creation**: [decisions/2026-11-30-08.md](./decisions/2026-11-30-08.md) を追加した(計画Issue #334、バックアップ取り込みの検証強化)。2026-11-30-07 を一部置き換える(取り込み直後は破棄しない、への例外)。[architecture.md](./architecture.md)・[guides/schema-migration.md](./guides/schema-migration.md) に反映した。
* **Creation**: [decisions/2026-11-30-07.md](./decisions/2026-11-30-07.md) を追加した(計画Issue #296、操作履歴の永続化。スキーマv15)。2026-11-15-05 を一部置き換える。[domain/journal.md](./domain/journal.md)・[architecture.md](./architecture.md)・[schema/operation_history.sql](./schema/operation_history.sql)・[guides/schema-migration.md](./guides/schema-migration.md) に反映した。
* **Creation**: [decisions/2026-11-30-06.md](./decisions/2026-11-30-06.md) を追加した(計画Issue #326、並べ替えの保存失敗をErrorDialogで知らせ、保存中のドロップを無視する)。[guides/patterns.md](./guides/patterns.md) にパターンを追記した。
* **Creation**: [decisions/2026-11-30-05.md](./decisions/2026-11-30-05.md) を追加した(計画Issue #275、精算バッチのグループ化。スキーマv14)。[domain/settlement.md](./domain/settlement.md)・[schema/settlement_batches.sql](./schema/settlement_batches.sql)・[guides/schema-migration.md](./guides/schema-migration.md) に反映した。
* **Creation**: [decisions/2026-11-30-04.md](./decisions/2026-11-30-04.md) を追加した(計画Issue #319、定期仕訳ルールの科目選択欄から初期残高・残高調整を除く)。
* **Creation**: [decisions/2026-11-30-03.md](./decisions/2026-11-30-03.md) を追加した(計画Issue #315、科目・プロジェクト・取引先の統合で統合元を削除可能にする。プロジェクトの統合を新設)。
* **Creation**: [decisions/2026-11-30-02.md](./decisions/2026-11-30-02.md) を追加した(計画Issue #318、「さらにN件表示」のページ番号式への置き換えと一括編集の選択の全ページ保持)。2026-11-22-01・2026-11-12-07・2026-11-23-02・2026-11-22-04 を一部置き換える。
* **Creation**: [decisions/2026-11-30-01.md](./decisions/2026-11-30-01.md) を追加した(計画Issue #325、借方・貸方の列順の統一と割勘へのプロジェクト列の追加)。

## 2026-11-29

* **Creation**: [decisions/2026-11-29-02.md](./decisions/2026-11-29-02.md) を追加した(計画Issue #321、仕訳画面・定期仕訳編集の見た目の整理)。2026-11-09-04 の9番と 2026-11-15-02 の4番を一部置き換える。
* **Creation**: [decisions/2026-11-29-01.md](./decisions/2026-11-29-01.md) を追加した(計画Issue #322、マスタ画面の見やすさの改善)。

## 2026-11-28

* **Update**: [domain/journal.md](./domain/journal.md) の絞り込みの節に、借方・貸方に分けた条件(`debit`・`credit`)と複合仕訳での判定、期間の日付/月の切替、金額の範囲スライダーを追記し、判断を [decisions/2026-11-28-08.md](./decisions/2026-11-28-08.md) に記録した(計画Issue #314)。
* **Update**: [domain.md](./domain.md) と各ドメイン文書・[architecture.md](./architecture.md) を現行の姿に合わせて直した(計画Issue #310 フェーズ1)。簿記用語の見せ方の方針、軸の数、ドメインをまたぐ機能の入口表(2.1)、旧画面名、切れていたドメイン文書間のアンカーを直した。
* **Creation**: 意思決定ログを「1決定=1ファイル」に分けた [decisions/](./decisions/index.md) を追加し、元の `decisions.md` を削除した(計画Issue #310 フェーズ2)。決定の本文は書き換えずに移し、置き換え関係(`supersedes`・`superseded_by` など)を frontmatter に足した。参照元(各文書・agents・コード内のコメント)は新しい場所へ張り替えた。

## 2026-11-25

* **Creation**: OKF 運用規約([guides/okf-conventions.md](./guides/okf-conventions.md))と、実証実験の評価観点・所見の記録([guides/okf-experiment.md](./guides/okf-experiment.md))を追加した。`npm run docs:check`(準拠チェック、CI の `docs-check` ジョブ)を導入し、`.claude/agents/doc-updater.md` を OKF 対応にした。
* **Update**: `domain/*.md` の `resource` に、対応する実装のディレクトリ(`src/domain/<集約>`)を追加した。実装側の移動・削除を `docs:check` で検知するため。
* **Creation**: docs を OKF v0.2 のバンドルとして整備した(計画Issue #284、実証実験)。全ての概念文書に frontmatter(`type`・`title`・`description`・`tags`、domain 文書は対応する schema を `resource`)を付与し、[index.md](./index.md) と本ファイルを追加した。
* **Update**: [architecture.md](./architecture.md) の、リポジトリに存在しない `CLAUDE.md` への言及と、実体と異なる `ReadOnlyStorageAdapter` の名称を訂正した(監査の結果は計画Issue #284 のコメント)。
