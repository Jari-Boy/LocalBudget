---
type: Architecture
title: アーキテクチャ方針
description: アプリ全体のアーキテクチャ方針(技術選定・永続化・DBアクセス層・テスト戦略など)とその理由・トレードオフ。
tags: [architecture]
---
# アーキテクチャ方針

このドキュメントは、ローカル家計簿PWAの全体アーキテクチャ方針を定めるものである。実装に着手する前に技術選定とその理由・トレードオフを明文化し、以後の設計判断の拠り所とする。

## 1. 目的とスコープ

- 家計簿データをサーバーと通信せずユーザーのブラウザ内に保持し、ユーザー側にデータ主権を持たせるWebアプリを構築する。
- 本ドキュメントはアーキテクチャ方針の確定を目的とし、実装は別タスクとして扱う。
- 対象プラットフォームはPWA（ブラウザ上で動作し、インストール可能）。ネイティブアプリ化は対象外。
- ドメインは**複式簿記**をベースに構築する。勘定科目・仕訳等の詳細なドメインモデルは本ドキュメントの対象外とし、別ファイル（`docs/domain.md`を入口とし、詳細は`docs/domain/*.md`）で定義する。本ドキュメントでは複式簿記であることが他のアーキテクチャ判断（DBスキーマ、外部明細取込、Repository層のインターフェース設計等）に与える影響のみ扱う。

## 2. 全体アーキテクチャ概要

```
起票入力
   ├─ 外部明細取込（金融機関/カード会社のCSV） → 読み取り・マッピング定義 → 仕訳レビュー画面
   └─ マニュアル起票（手入力） ─────────────────┘
                                                      │
React UI (メインスレッド、i18n対応)
   │  RPC (postMessage)
   ▼
Web Worker
   │  ├─ sql.js (SQLite WASM, インメモリDB)
   │  ├─ Repository層（Account / JournalEntry 等、複式簿記ドメインの永続化）
   │  └─ StorageAdapter (永続化先の抽象化)
   │        ├─ IndexedDBStorageAdapter   … 全ブラウザ対応・ブラウザ内保存
   │        └─ FileSystemAccessStorageAdapter … Chromium系のみ・ユーザー選択フォルダ保存
   ▼
永続化先: IndexedDB / ローカルフォルダ or クラウド同期フォルダ

Service Worker
   └─ アプリシェル（HTML/CSS/JS/WASMバイナリ/アイコン）のprecache
```

- DBの実体はWeb Worker内でsql.jsが保持するインメモリSQLiteであり、Reactのメインスレッドは直接DBに触れず、RPC経由でのみやり取りする。
- 「永続化」はDBの状態（バイト列）をどこに書き出すかの問題として`StorageAdapter`に切り出し、UI層・DBアクセス層とは独立に差し替えられるようにする。

## 3. 技術スタック一覧

| レイヤー | 採用技術 | 理由 |
|---|---|---|
| UIフレームワーク | React + TypeScript | チーム/個人の習熟、型安全性 |
| ビルドツール | Vite | 高速な開発体験、PWAプラグインの充実 |
| PWA化 | vite-plugin-pwa（Workbox） | Vite標準的な選択肢、Service Worker生成の自動化 |
| ローカルDB | sql.js（SQLite WASM） | Node/Vitest上でそのまま動作しTDDと相性が良い |
| DBアクセス | Repositoryパターン + Web Worker RPC | UIブロッキング回避、永続化方式の差し替え容易性 |
| RPCプロトコル | Comlink | postMessageの手続き的なやり取りを型安全なProxy関数呼び出しとして扱える。ドメインエラーの伝播は既定の`"throw"` transferHandlerを差し替えて拡張（詳細は`docs/decisions/2026-08-01-10.md`） |
| テスト | Vitest（ユニット/統合）、Playwright（E2E） | 詳細は「10. テスト戦略」参照 |

## 4. データ永続化方式・保存先選択（ADR）

### 4.1 SQLite WASMエンジンの選定

| 観点 | sql.js + StorageAdapter（採用） | 公式 `@sqlite.org/sqlite-wasm` + OPFS |
|---|---|---|
| 永続化 | DB全体をバイト列にシリアライズし、StorageAdapter経由で保存 | OPFS上への実ファイルI/O（差分書き込み） |
| Node/Vitestでのテスト容易性 | 可能（そのままVitestで動く） | 不可（jsdomにOPFSは存在せずPlaywright必須） |
| マルチタブ | StorageAdapter側の設計次第（要検討事項として残す） | `opfs-sahpool`は単一コネクション排他ロックで2タブ目が失敗しうる |
| 大規模DBでの書き込み性能 | DB全体シリアライズのため劣化しやすい | 差分書き込みで高速 |

**決定**: MVPでは`sql.js`を採用する。本プロジェクトの開発方針が要求するTDD（テストファイルを先に書き、red→green→refactorで進める）を、DBアクセス層も含めてNode/Vitest上で実践できることを最優先する。

**再評価トリガー条件**（以下に該当したらOPFS系への移行を検討する）:
- DBファイルサイズが大きくなり、書き込みのたびの全体シリアライズが体感できるレイテンシを生む
- 複数タブを同時に開いて編集する要求が明確に出てくる
- 真のマルチデバイス同期機能に着手し、より堅牢なファイルI/Oが必要になる

### 4.2 保存先のユーザー選択

ユーザーがDBの保存先を選べることを要件とする。選択肢は次の2系統。

1. **ブラウザのローカルストレージ（IndexedDB）** — デフォルト。全ブラウザで動作。
2. **ユーザー自身が契約する個人クラウドの同期フォルダ**（Dropbox / Google Drive / OneDrive等のデスクトップ同期クライアントが作るローカルフォルダ）— File System Access API (`showDirectoryPicker`) でユーザーがフォルダを選択し、アプリがそこにDBファイルを書き込む。OS側の同期クライアントが自動的にクラウドへアップロードするため、**アプリ自体は一切外部サーバーと通信しない**という原則を保ったままクラウド保存を実現できる。

この抽象化のため、`StorageAdapter`インターフェースを定義する。

```
interface StorageAdapter {
  load(): Promise<Uint8Array | null>
  save(data: Uint8Array): Promise<void>
}
```

- `IndexedDBStorageAdapter`: IndexedDBにバイト列を保存。全ブラウザ対応。
- `FileSystemAccessStorageAdapter`: ユーザーが選択したディレクトリハンドルに対し、`FileSystemWritableFileStream`で書き込む。ディレクトリハンドルはIndexedDBに保存しておき、次回起動時に`queryPermission`/`requestPermission`で権限を再確認する。Firefox/Safari等の非対応環境では、コンストラクタが明示的なエラー（`FileSystemAccessNotSupportedError`）をスローする。**IndexedDBへの自動フォールバックは行わない**（このStorageAdapterを使うかどうかの選択・非対応環境での代替導線はUI側の責務とする。着手前にユーザーと協議の上での設計判断、詳細は`docs/decisions/2026-08-02-04.md`参照）。

**ブラウザ対応状況（2026年7月時点、Web検索で確認済み）**:

| ブラウザ | `showDirectoryPicker`等のローカルディスクピッカー | 備考 |
|---|---|---|
| Chrome / Edge / Opera（デスクトップ） | 対応 | Chromium 86+ |
| Firefox | **非対応** | Mozillaが標準化上のポジションとして非対応を明言。OPFS（`navigator.storage.getDirectory`）は111+で対応 |
| Safari（macOS/iPadOS/iOS） | **非対応** | WebKitはOPFSのみ対応（15.2+）、ローカルディスクピッカーは未実装かつ対応予定なし |

この制約により、Firefox/Safariでは「フォルダを選んで自動的に書き込む」体験を提供できない。したがって、**全ブラウザ共通のフォールバックとして手動エクスポート/インポート機能が必須**となる（詳細は「8. バックアップ／エクスポート・インポート設計」）。

**データ整合性上の注意点**:
- クラウド同期フォルダへの書き込みは、OS側同期クライアントが同時にファイルを読もうとするタイミングと競合する可能性がある。書き込みはデバウンス（例: 最終更新から一定時間後、またはページ非表示時）し、頻繁な書き込みを避ける。
- 複数端末が同じ同期フォルダのDBファイルを非同期に編集すると、クラウドサービス側で「競合コピー」が生成されたり、後勝ちで上書きされデータが失われるリスクがある。この方式は「バックアップミラー」であり「リアルタイムマルチデバイス同期」ではないことをユーザーにも明示する（詳細は「9. 既知の制約・将来課題」）。

**実装状況（Issue #25）**: `StorageAdapter`インターフェース・`IndexedDBStorageAdapter`・Web Worker起動時のロードフロー（`IndexedDBStorageAdapter.load()`で復元 → マイグレーション適用 → DB変更の自動永続化開始）を実装済み。DB変更の自動永続化（`withAutoSave`）は`sql.js`の`Database#run()`を監視し、BEGIN〜COMMIT/ROLLBACKのトランザクション境界単位で`save()`を1回呼ぶ設計（トランザクション途中の保存によるクラッシュ時の不完全な永続化を避けるため）。上記のデバウンスはIssue #58で実装済み（未実装だった当時の記述は下記「実装状況（Issue #58）」に置き換え）。詳細な設計判断は`docs/decisions/2026-08-02-01.md`を参照。

**実装状況（Issue #57）**: `FileSystemAccessStorageAdapter`・`isFileSystemAccessSupported`（対応環境判定関数）・`FileSystemAccessNotSupportedError`（非対応環境での明示的エラー型）・`databaseFileCodec`（DBバイト列とファイルI/O間の変換ロジック、8章参照）・`ensureReadWritePermission`（`queryPermission`/`requestPermission`による権限確認）・`directoryHandleStore`（`FileSystemDirectoryHandle`のIndexedDB永続化）を実装済み。`showDirectoryPicker`はユーザージェスチャーを要求しWindowでのみ呼び出せるため、ディレクトリの選択（`selectNewDirectory`）・復元（`restoreDirectory`）は`load`/`save`とは独立した明示的な操作として提供し、呼び出しタイミング（初回起動時の選択・起動時の復元）はUI側（別Issue）の責務としている。IndexedDBStorageAdapterと`directoryHandleStore`が個別実装していたIndexedDBの「単一object store・単一固定キーへのget/put」パターンは`indexedDbSingleRecordStore`として共通化した（evaluatorレビューでのDRY違反指摘を受けた事後リファクタ、詳細は`docs/decisions/2026-08-02-05.md`）。動作検証はNode/jsdomにIndexedDB・File System Access APIの実装がないためPlaywright（実ブラウザ）で行う（`e2e/file-system-access-storage-adapter.spec.ts`、10章参照）。

**実装状況（Issue #58）**: 上記のデバウンスを実装済み。`withAutoSave`は`save()`の実行を即時から`SAVE_DEBOUNCE_MS`（2秒、統計取込・一括削除等の連続書き込みを1回にまとめつつデータ損失ウィンドウも小さく抑えるバランス値として設計協議で合意）のtrailing debounceに変更し、書き込みトランザクション境界（`scheduleSave()`）ごとにタイマーをリセットする。`AutoSaveController`に`flush()`を追加し（計画Issue #173で、保留中のタイマーと以後の保存を止める`stop()`も追加。バックアップ読み込み時のみ使用、8章参照）、タイマーを待たず即座に`save()`を実行できるようにした。`withAutoSave`はWeb Worker内で動作し`document`を持たない（`visibilitychange`を直接購読できない）ため、ページ非表示の検知はメインスレッド側（`flushOnPageHide`、`createDbClient.ts`から呼び出し）に置き、`document`の`visibilitychange`（`hidden`時）と`window`の`pagehide`の両方（実際のタブ閉じ操作でどちらか一方のみが発火するブラウザ差を考慮）を購読してRPC越しに`RepositoryRegistry.autoSave.flush()`を呼び出す構成にした。`AutoSaveController`はメソッドを持つオブジェクトのため`RepositoryRegistry.autoSave`の型には`Comlink.proxy()`によるProxyMarkedの付与が必要だった（詳細は`docs/decisions/2026-08-02-09.md`）。`visibilitychange`と`pagehide`がほぼ同時に発火するタブ閉じ操作等で`flush()`が重複し`storageAdapter.save()`が並行実行されることを防ぐため、`withAutoSave`内部に進行中の保存完了を待って1回だけ再実行するコアレシングガード（`inFlightSave`/`pendingRerun`）を実装済み（IndexedDBでは実害はないが、将来`FileSystemAccessStorageAdapter`配線時の同一ファイルへの並行書き込みリスクに備える）。詳細な設計判断は`docs/decisions/2026-08-02-10.md`を参照。

**実装状況（Issue #174）**: 保存先をブラウザ内（IndexedDB）とユーザー選択フォルダから設定画面（`/settings`、`StorageSection`）で選べるようにした。
- **保存先の選択の永続化**: `storageConfig`（`{ kind: 'indexeddb' | 'folder' }`）をIndexedDBに保存する。フォルダのディレクトリハンドルは`directoryHandleStore`に置く。どちらもメインスレッドとWorkerの両方から読めるようIndexedDBにしている。
- **Workerの起動**: `db.worker.ts`は`openStorageAdapter`で、保存された選択に応じた`StorageAdapter`（IndexedDB、またはハンドルから作る`FileSystemAccessStorageAdapter.fromDirectoryHandle`）を使う。Workerには`window`が無いため、フォルダの選択（`showDirectoryPicker`）と権限の再要求はメインスレッドで行い、Workerは保存済みのハンドルを読んで`queryPermission`が`granted`であることだけ確かめる（そうでなければ`FolderNotConnectedError`でDBを開かずに止まる）。
- **起動時の再接続**: ブラウザの再起動で権限が「確認が必要」に戻ることがあり、`requestPermission`にはユーザーのクリックが要る。`StorageGate`がWorkerを作る前に`resolveStartupStorage`で判定し、開けないときは「フォルダに再接続」画面を出す（再接続ボタンで権限を再取得、「ブラウザ保存に戻す」導線あり。ハンドルが残っていなければこの導線だけ）。
- **切り替え**（`createStorageApi`、RPCの`storage`）: フォルダへは、今のデータを書き込む`copy`か、既存ファイルを開く`open`。`open`は`assertImportableDatabase`（`assertValidDatabaseSchema` → `runMigrations`の順、バックアップの読み込みと共通）を通らなければ何も変えない。ブラウザ内へは、フォルダの最新をコピーする`copy`か、ブラウザ内に残っている（フォルダに切り替えた時点の）データをそのまま使う`keep`。順序は「検証 → flush・stop → データの書き込み → ハンドルの保存 → 保存先の選択の保存」で、途中で失敗すれば保存先の選択を変えない。`flush()`・`stop()`の後に失敗した場合は、`AutoSaveController.resume()`で自動保存を再開してからエラーを伝える（再開しないと、画面は動くのに以後の変更が保存されない）。`resume()`は`stop()`で止めた状態を戻す。成功時は再開せず、再読み込みで起動し直す。成功後はページを再読み込みし、起動し直したWorkerが新しい保存先から読む（バックアップの読み込みと同じ方式）。フォルダに切り替えた後はIndexedDBへ並行して書き込まず、元のデータは削除しない。
- **保存先欄の注記**: フォルダ保存中の保存先欄は、`FileSystemDirectoryHandle`がフルパスを返さないためフォルダ名のみを表示し、「表示できるのはフォルダ名のみ」の注記を添える。
- **2タブの書き込み競合**: ページ（メインスレッド）がWeb Locks（`acquireWriteLock`、`local-budget-write`）の排他ロックを`ifAvailable`で1回だけ取る。取れなかったページが起動するWorkerには名前（`READ_ONLY_WORKER_NAME`）で伝え、Workerは保存を無視する読み取り専用の`StorageAdapter`で動く（`createReadOnlyStorageAdapter`）。画面の上部に警告（`ReadOnlyBanner`）を出し、保存先の切り替えは拒否する（`ReadOnlyStorageError`）。ブラウザ内・フォルダの両方に適用する。

**実装状況の更新(計画Issue #413、警告の固定)**: `ReadOnlyBanner`と`ExternalChangeBanner`を、固定コンテナ`StickyBanners`(`src/components/layout/`、`position: sticky; top: 0`、`z-index: 19`)にまとめ、スクロールしても画面の上端に残す。高さは`useElementHeight`で測って CSS 変数`--sticky-banner-h`として文書のルートに入れ、`top: 0`だった固定要素(AppShell のタブ・サイドナビ、分析のタブ、仕訳の固定部、割勘のタブ行、取り込みの固定部、履歴の右パネル)と、`--sticky-head-h`を設定する5画面を、その分だけ下にずらした。重なり順はダイアログ・ポップアップ(20以上)より下で、ダイアログが開いている間はダイアログが覆う。幅767px以下では高さを`40vh`までにし、超えた分は警告の中でスクロールする。`ExternalChangeBanner`の確認ダイアログは`createPortal`で`body`直下に出し、固定コンテナの重なりの層に閉じ込められないようにした。判断は`docs/decisions/2026-12-16-02.md`を参照。
- **書き込み途中のクラッシュ**: `createWritable()`はスワップファイルへ書き、`close()`で初めて元のファイルに反映される（Chromiumの仕様）ため、書き込み中にクラッシュしても元のファイルは壊れない。独自の一時ファイル経由の書き込みは追加していない。
- **クラウドAPIとの直接連携はしない**: 「アプリは外部サーバーと通信しない」原則を保つため、PCの同期クライアントが作るローカルフォルダを選ぶ方式のみ（`docs/decisions/2026-11-10-02.md`の2026-11-10の判断）。

**実装状況（Issue #175）**: 同期フォルダでの上書き事故を防ぐ安全装置を入れた。`FileSystemAccessStorageAdapter`が、読み込み時・保存後のファイルの更新日時とサイズを記録し、`save()`の直前に外部で変わっていたら`ExternalChangeError`で書き込まずに止める（自分の保存は記録し直すので誤検知しない。一度も読み込み・保存していないときは検査しない）。`withAutoSave`はこのエラーで保存を止め、`resume()`では解除せず、ページの再読み込みで最新のファイルを読み直すまで止め続ける。`StorageStatus.externalChange`（`getStatus()`のたびに取り直す）で画面に伝わり、`ExternalChangeBanner`が画面の上部に閉じられない警告を出す（今のデータの書き出しと、確認ダイアログ付きのフォルダのファイルの開き直し）。自動マージはしない。フォルダ保存中の保存先欄には、同時に編集できるのは1台だけ・リアルタイム同期ではない旨の注意書きを表示する。`importDatabaseBackup`は、`stop()`の後に保存が失敗したら`resume()`してからエラーを伝える。同期クライアント特有の挙動の調査結果は`docs/guides/knowledge.md`、設計判断は`docs/decisions/2026-11-11-01.md`の計画Issue #175の項を参照。検知から書き込み完了までの短い隙間の競合は残る（注意書きで補う）。

## 5. DBアクセス層とWorker設計

- DBは必ずWeb Worker内で実行し、Reactのメインスレッドはメッセージパッシング（RPC）経由でのみアクセスする。UIをブロックしないことが目的。RPCの実装には`Comlink`を採用する。Worker側（`src/infrastructure/worker/`）で全Repositoryインスタンスを1つのレジストリオブジェクトへ集約して`Comlink.expose()`し、メインスレッド側（`src/infrastructure/rpc/`）は`Comlink.wrap()`した型安全なプロキシとして呼び出す。Worker側の初期化（sql.jsのWASMロード等、非同期）が完了する前にメインスレッドがRPC呼び出しを送ると応答が失われるため、Worker起動完了をメインスレッドが待ち合わせてからRPCクライアントを生成する（Issue #24、詳細は`docs/decisions/2026-08-01-12.md`）。
- ドメインは複式簿記をベースとするため、Repository層は単純な「取引（Transaction）」ではなく、**勘定科目（Account）・仕訳（JournalEntry）・仕訳明細（借方/貸方の各行）**を中心としたインターフェース（例: `AccountRepository`、`JournalEntryRepository`）で設計する。エンティティの詳細な属性・制約（勘定科目の分類、貸借バランスの検証ルール等）は`docs/domain.md`（入口）と`docs/domain/*.md`で別途定義し、本ドキュメントでは扱わない。
- DBアクセス層のテストはこれらのRepositoryインターフェースに対して書く。sql.jsを採用しているため、Vitest上でそのまま統合テストとして記述できる。
- **操作履歴（ロールバック、計画Issue #202）**: Worker内の`createRepositoryRegistry`が、マイグレーション・seed適用後に`OperationHistory`（`src/infrastructure/history/`）で全表（sqlite内部表を除く）にTEMPトリガーを張り、書き込みを打ち消す逆操作SQLをTEMP表（接続のメモリ）へ記録する。Repositoryの各メソッド呼び出し（1回のRPC）を1件として記録し（`recordedByHistory`のProxy）、複数RPCのバッチはメインスレッドの`runInHistoryGroup`（`history.beginGroup`〜`endGroup`）で1件にまとめる。履歴は、計画Issue #296でDBファイル内の履歴表(`operation_history`・`operation_history_state`。記録トリガーの対象外)にも書くようにしたため、`db.export()`でDB本体と一緒に保存・バックアップされ、リロード後も取り消せる(件数100・バイト数5MiBの上限。スキーマ変更・不整合時は破棄して通知。判断は`docs/decisions/2026-11-30-07.md`)。取消用SQLは取消でそのまま実行されるため、履歴の読み込み口(`operationHistoryStore.ts`の`toOperation`)で`undoSqlGrammar`により、記録トリガーが作る3形式(rowid指定の`DELETE`・`UPDATE`・`INSERT`。値は`quote()`のリテラルのみ、表・列はいまのDBにあるものだけ)に限って検査し、違反は履歴全体の破棄の経路に乗せる(バックアップの履歴表への細工対策。計画Issue #334、`docs/decisions/2026-11-30-08.md`)。メインスレッドへは`history`としてRPCに公開され（`HistoryRpcApi`）、操作履歴画面（`/history`）が「選んだ操作以降」の取消を呼ぶ。設計判断は`docs/decisions/2026-11-15-05.md`、監査ログではない旨は`docs/domain/journal.md` 1.5を参照。仕訳・仕訳明細の書き込みは、前後の行のJSONも一時表へ残し、操作の確定時に`buildOperationDetail`が仕訳ごとの変更へ要約して操作の詳細として持つ（計画Issue #295、画面は`src/components/history/`）。新しいテーブルは`rowid`表であること（`WITHOUT ROWID`は履歴の対象外）。
- 起動時に`PRAGMA user_version`を用いたマイグレーションを実行し、スキーマバージョンを管理する(`openMigratedDatabase`、計画Issue #42)。新規DBは`docs/schema/*.sql`(最新)をそのまま流して`user_version`を最新にし、既存DBは差分(`SCHEMA_PLAN.diffs`)を1つのトランザクションで順に流す。既存DBの移行では、①流す前に元のバイト列を保存先ごとのバックアップ(IndexedDBは別キー、フォルダ保存は同じフォルダの別ファイル。直近の1つだけ)へ保存 → ②差分を適用(外部キー検査を止め、最後に`foreign_key_check`、失敗はロールバック) → ③成功したら直ちに保存、の順に行う。失敗、または`user_version`が最新より大きい(新しいアプリで保存された)DBのときは、起動を止めて`worker-init-error`に種類(`reason`)と元のバイト列を載せ、メインスレッドの`DbClientProvider`が起動エラー画面(`StartupErrorScreen`)を出す(元のデータの書き出し、アプリの更新、再読み込み)。書き込みの権利のない(読み取り専用の)タブは、メモリ上でだけ移行し、バックアップも保存もしない。凍結前の運用・凍結手順・差分の書き方は`docs/guides/schema-migration.md`、判断は`docs/decisions/2026-11-15-06.md` 2026-11-15を参照。
- **キーワードルール(計画Issue #219)**: 明細取込の摘要の照合は取引先から分離し、新表`keyword_rules`(`docs/schema/keyword_rules.sql`。キーワードに対して取引先・科目の少なくとも一方を結ぶ)とその集約`src/domain/keyword-rule/`・`KeywordRuleRepository`(実装は`SqlJsKeywordRuleRepository`、RPCレジストリのキーは`keywordRule`)で持つ。取引先の既定の科目(`counterparties.default_account_id`)は廃止し、科目はルールが持つ。旧`counterparty_patterns`は廃止し、旧形式のDB・バックアップは`runMigrations`の中(最新版の分岐。起動時とバックアップ読み込み時の両方が通る)で`convertLegacyCounterpartyPatterns`(`src/infrastructure/db/legacyKeywordRules.ts`)がルールへ変換する。これはスキーマ凍結前だけの暫定措置で、凍結時に削除する(`docs/guides/schema-migration.md`)。判断は`docs/decisions/2026-11-16-06.md` 2026-11-16(計画Issue #219)、設計は`docs/domain/counterparties.md` 1.3・`docs/domain/statement-import.md` 1.5を参照。
- 将来の競合解決（マルチデバイス同期）に備え、主要テーブル（仕訳・勘定科目・予算など）には`updated_at`（更新時刻）カラムを持たせておく。現時点では競合解決ロジックは実装しないが、将来の拡張の余地を残す設計とする。

### 5.1 ドメイン層とインフラ層の分離

各集約（Account・JournalEntry等）は、10章のテスト戦略（ドメインロジックの純粋なユニットテストとDBアクセス層の統合テストを分離する）に対応させる形で、コードも次の2層に分離して配置する。

- **ドメイン層（`src/domain/<集約名>/`）**: sql.js等のインフラ依存を一切持たない、純粋なTypeScriptのみで構成する。
  - `<集約名>.ts`: エンティティ・値オブジェクトの型定義（例: `Account`、`AccountCategory`、`CreateAccountInput`、`UpdateAccountInput`）。
  - `<集約名>Repository.ts`: 永続化操作を宣言するRepositoryインターフェース（ポート）。実装の詳細（SQL文・行⇔オブジェクトのマッピング等）は含まない。
  - 貸借バランス検証のような、DBアクセスを伴わない純粋なドメインロジック（バリデーション関数等）もこの層に置く。
- **インフラ層（`src/infrastructure/db/`）**: ドメイン層のRepositoryインターフェースを`implements`する具象クラスを置く（例: `SqlJsAccountRepository`）。sql.jsを用いたSQL実行、行⇔ドメインオブジェクトのマッピング、DDL側の制約違反例外の伝播はここに閉じ込める。クラス名は使用するDB実装を冠したプレフィックス（`SqlJs`）を付け、ドメイン層のインターフェース名（`AccountRepository`）と衝突しないようにする。

この分離により、ドメインロジックのユニットテストはsql.js（Web Worker/WASM初期化を伴う重いセットアップ）に依存せず高速に実行でき、インフラ層のテストは「Repositoryインターフェースの契約をsql.js実装が満たしているか」に集中できる。Accountドメインでは元々型定義・ドメインルール・SQL実装が単一ファイル（インフラ層）に同居していたが（Issue #5）、後続の仕訳（JournalEntry）ドメインで貸借バランス検証という純粋なドメインロジックが必要になることを機に、Issue #8でこのパターンへリファクタした。**今後追加する集約（JournalEntry等）も、新規実装の時点からこのドメイン層／インフラ層の分離構成に従う。**

## 6. 状態管理・UI設計方針

- DBを唯一の情報源（Single Source of Truth）とし、Reactの状態管理ライブラリでデータを二重に保持しない。
- 読み取りクエリのキャッシュ・再検証にはTanStack Query等のキャッシュ層を用い、フィルタやモーダル開閉などUI固有の一時状態は`useState`や軽量な状態管理（Zustand等）で扱う。

**実装状況（Issue #31）**: 本リポジトリ初の業務UI実装（D1、口座登録ウィザード・クレジットカード登録ウィザード）として、5章のWeb Worker RPCクライアント（`createDbClient`）をReactツリーへ供給する`DbClientProvider`/`useDbClient`（`src/infrastructure/rpc/`）を実装した。`DbClientProvider`はマウント時に1回だけ`createDbClient()`を実行し、完了までは子要素の代わりにローディング表示を出す。`App.tsx`はVite雛形のデモ画面から、`DbClientProvider`でラップした最小限のアプリシェル（`Screen`型と`useState`による画面切り替えのみ、ルーティングライブラリは未導入）に置き換えた。画面はトップ画面・口座登録・クレジットカード登録の3つのみで、URL共有やブラウザの戻る/進むボタン対応等ルーティングライブラリが解決する要件が現時点で存在しないための判断であり、画面数が増えた段階で改めて導入を検討する（詳細は`docs/decisions/2026-08-03-16.md`）。実装中、ComlinkのRemoteオブジェクト（内部的に`function(){}`をターゲットとした`Proxy`であり`typeof`演算子で`"function"`と判定される）をReactの`useState`セッターへ直接渡すと、Reactが引数を「更新関数」とみなし誤って呼び出してしまいアプリがクラッシュする重大な不具合を、Playwrightでの実機操作により発見した（`setState(() => value)`という関数でのラップが必要。既存のE2Eテストのメソッドチェーン呼び出しだけでは再現せず、Remoteオブジェクト自体をReact状態として保持する場合に限り顕在化する）。この罠は今後のUI実装（D2〜D10、Issue #32〜#40）でComlinkのRemoteオブジェクトをReact状態として保持する際に共通して踏みうるため、新規コンポーネント実装時は必ず確認すること。詳細な技術的知見は`docs/guides/knowledge.md`、ミスパターンとしての整理は`docs/guides/patterns.md`を参照。

**実装状況（Issue #118）**: 画面数が19に達し本節冒頭の再評価トリガーに該当したため、`react-router`（v8系、`HashRouter`採用。判断根拠は`docs/decisions/2026-09-12-04.md`参照）を導入し、`Screen`型union + `useState`による分岐を`src/routes/AppRoutes.tsx`の宣言的なルート定義に置き換えた。ホーム画面のボタンを「マスタ管理」「仕訳」「財務諸表」の3カテゴリに整理し、`AccountManagementScreen`と同じ「見出し+ボタン列+戻るボタン」構成のハブ画面（`MasterHubScreen`・`JournalHubScreen`・割勘サブハブの`ExpenseSplittingHubScreen`）を新設した。ウィザードが引き継ぐ複雑な中間データ（下書き・割勘対象仕訳・明細取込レビュー結果）は`navigate()`の`state`経由で引き継ぎ、`location.state`が失われた場合は各ウィザード入口へフォールバックする。仕訳詳細画面（`/journal/entries/:id`）の戻り先管理は、手動の`entryDetailReturnScreen`状態からブラウザ履歴（`navigate(-1)`、`location.key !== 'default'`で履歴の有無を判定）に置き換えた。

**実装状況の更新（Issue #150、UI刷新の土台）**: 上記Issue #118のホーム画面とハブ画面（`MasterHubScreen`・`JournalHubScreen`・`ExpenseSplittingHubScreen`・`RecurringTransactionHubScreen`・`AccountManagementScreen`）は廃止した。代わりに、常設の左サイドナビ（明細取込・仕訳・割勘・精算・マスタ・分析）と領域上部のタブ帯を持つ`AppShell`（`src/components/layout/`、領域とタブの定義は`areas.ts`）を全ルートの外枠とし、現在の領域はパスの接頭辞で判定する。旧URL（`/`・`/master`・`/journal`・`/journal/recurring`・`/journal/splitting`）は各領域の入口へリダイレクトする。確認待ちの定期取引提案の件数は、画面遷移のたびに取り直してサイドナビの「仕訳」にバッジ表示する。デザイントークンは`src/design/tokens.css`に集約し、フォントはIBM Plex Sans JPを`@fontsource`で同梱してwoff2をPWAのprecache対象に加えた（外部フォント配信は使わない）。共通部品として`src/components/common/`に選択ツリー（`tree-select`）・仕訳の絞り込み（`journal-filter`）・仕訳の結果一覧（`journal-result`）・ツリー表（`tree-table`）・グラフ（`chart`、自作SVG）を追加した（この時点では既存画面から未使用。個別の設計判断は`docs/decisions/2026-11-07-06.md`の計画Issue #150の項を参照）。

**実装状況の更新（Issue #153、割勘・精算画面の刷新）**: 割勘関連の旧画面（割勘対象選択の`ExpenseSplittingEntryPickerScreen`・割勘起票の`ExpenseSplittingForm`・割勘履歴の`ExpenseSplittingHistoryScreen`・精算の`SettlementScreen`）と、それらだけが使っていた`JournalEntryFilterForm`・`CounterpartyQuickAddSelect`は廃止した。代わりに、サイドナビの「割勘・精算」領域（`/journal/splitting`）を1つの画面`SplitSettleScreen`（`src/components/settlement/`）にし、「割勘」タブ（`SplitTab`。候補の仕訳の選択・分担の入力・割勘履歴の表）と「精算」タブ（`SettleTab`。精算バッチを先に選んで既存仕訳を紐づける）の2つのタブを画面内に持たせた（領域上部のタブ帯は使わない）。最初に開くタブはURLの`tab=settle`で指定する。旧URL（`/journal/splitting/new`・`/journal/splitting/new/form`・`/journal/splitting/history`・`/journal/splitting/settlement`）は`/journal/splitting`（精算は`?tab=settle`）へリダイレクトする。仕訳一覧の「割勘」操作は`navigate('/journal/splitting', { state: { entryIds } })`で割勘タブへ選択済みの仕訳を渡す。仕訳の絞り込みは共通部品`JournalFilterPanel`（`journal-filter`）に一本化した。割勘の確定処理は`submitExpenseSplit`、精算の確定処理は`submitSettlement`、バッチの集計・精算完了でのクローズの計画は`summarizeSettlementBatch`・`planSettleAndClose`（`src/domain/settlement-batch/`）など、UIから切り出した関数が担う。個別の設計判断は`docs/decisions/2026-11-09-02.md`の計画Issue #153の項（決定1〜18）を参照。

**実装状況の更新（Issue #154、マスタ画面の刷新）**: マスタ領域のタブ帯を勘定科目・取引先・世帯メンバー・プロジェクト・定期取引の5つにし（`/master/accounts`・`/master/counterparties`・`/master/household-members`・`/master/projects`・`/master/recurring`）、各タブを`src/components/master/`の画面部品（`AccountMasterTab`・`CounterpartyMasterTab`・`MemberMasterTab`・`ProjectMasterTab`・`RuleMasterTab`）に置き換えた。一覧と右パネルで画面遷移なしに編集でき、取引先・プロジェクトの共通部分は`GroupedMasterTab`にまとめた。ツリー表（`tree-table`）と選択ツリー（`tree-select`）は、このIssueで初めて画面から使われた。旧画面（科目一覧・科目グループ管理・科目登録フロー・取引先・世帯メンバー・プロジェクト・定期取引ルールの各管理画面）は削除し、旧URL（`/master/accounts/list`・`/master/accounts/new`・`/master/accounts/groups`・`/journal/recurring/rules`）は新しいタブへリダイレクトする。（計画Issue #180で、定期取引タブはマスタ画面から仕訳画面の「定期仕訳」タブへ移した。現在のマスタ領域は4タブで、`/master/recurring`は`/journal/entries?tab=rules`へリダイレクトする。）画面のデータ取得・更新はRepositoryの同期・非同期どちらの戻り値も受け取れる型（`MaybeAsync`）で受け、削除可否は`summarizeMasterUsage`・`listDeletionBlocks`（`src/domain/master/`）で事前に判定して理由を表示する（DBの制約は最終防御線）。

**実装状況の更新(Issue #155、分析画面の刷新)**: 旧の財務諸表画面(`FinancialStatementScreen`)を、サイドナビの「分析」領域(`/reports/analysis`)の1画面`AnalysisScreen`(`src/components/analysis/`)に置き換えた。画面内に「財務諸表」「グラフ分析」「予算」の3つのタブを持ち(領域上部のタブ帯は使わない)、条件(期間・比較・世帯メンバー・プロジェクト・取引先)は3タブで共通にする。旧URL(`/reports`・`/reports/financial-statements`)は`/reports/analysis`へリダイレクトする。グラフは共通部品`Chart`を拡張して使い(系列の固定色・選択範囲の帯・ツールチップへの追加表示等)、グラフの内訳の仕訳行や月次集計などの計算は`src/domain/analysis/`の純粋関数が担う。仕訳画面(`JournalScreen`)は`initialFilter`を受け取り、分析画面から期間と選んだ条件を`navigate()`の`state`で引き継いで開く。予算の集計は`src/domain/budget/summarizeBudgetProgress.ts`。個別の設計判断は`docs/decisions/2026-11-09-03.md`の計画Issue #155の項を参照。

**実装状況の更新(計画Issue #339、分析画面の仕訳の確認と共通ダイアログ)**: 読み物を出すダイアログの土台`ModalDialog`(`src/components/common/modal-dialog/`)を設け、仕訳の詳細`EntryDetailDialog`は割勘・精算の画面配下から`src/components/common/entry-detail/`へ移して、割勘・精算・分析で共用する。分析の財務諸表の科目名・グラフ・内訳・月次の推移の表は、仕訳一覧へ移動せず仕訳行をダイアログに出し、行から仕訳の詳細を重ねて開く。上の「分析画面から期間と選んだ条件を引き継いで開く」はこの経路では廃止し、仕訳一覧への移動は予算タブの科目名(その月と科目だけを渡す)に限る。仕訳の詳細の「この仕訳を編集」(計画Issue #364で改名)は分析画面だけに出し、`/journal/entries/:id`へ移る(割勘・精算の詳細には出さない)、としたが、計画Issue #382で改めた(下の段落)。判断は`docs/decisions/2026-12-07-02.md`を参照。

**実装状況の更新(計画Issue #382、仕訳の編集ダイアログの共通化)**: 割勘タブだけにあった編集ダイアログを`EntryEditDialog`・`EntryEditHost`(`src/components/common/entry-edit/`)に切り出し、分析・予算・割勘履歴・精算・仕訳画面の関連仕訳で共用する。仕訳の詳細の「この仕訳を編集」は、これらの画面で仕訳画面へ移らず、編集ダイアログで編集する(分析・予算は画面にRepositoryを渡したときだけボタンを出す)。上の#339の「分析画面だけに出し、`/journal/entries/:id`へ移る」は置き換えた。判断は`docs/decisions/2026-12-13-02.md`を参照。

**実装状況の更新(計画Issue #339 フェーズD、分析画面の表記と右クリックメニュー)**: 金額の整形は`src/infrastructure/i18n/formatAmount.ts`(`formatAmount`・`withTriangle`。通貨記号なし、マイナスは「△」)に切り出し、分析の`analysisFormat`と共通の`EntryDetailDialog`(全画面に反映)が使う。ほかの画面の表記は変えていない。ツリー表の右クリック(Shift+F10・メニューキー)は、マスタの一覧と同じ共通部品`TreeContextMenu`を使い、費用の内訳と月次の推移の表は共通フック`useTreeContextMenu`(`src/components/analysis/`)、財務諸表はグループのidで動くため`StatementsTab`内に実装した。BSの科目の仕訳行の期間は`resolveBalanceLinePeriod`(`src/domain/analysis/analysisPeriod.ts`)で直近12か月にする。BSの棒グラフと貸借一致の表示は外した。判断は`docs/decisions/2026-12-09-02.md`を参照。

**実装状況の更新(計画Issue #339 フェーズC、予算の領域)**: 予算の画面を分析画面のタブから独立させ、サイドナビの領域「予算」(`/budget`、`BudgetScreen`、`src/components/budget/`)にした。分析画面と同じく、見出し・共通の期間バー・その下の2タブ(予算設定・予実比較。画面内の状態でURLは変えない)を持ち、領域のタブ帯は使わない。分析画面は財務諸表・グラフ分析の2タブになり、`AnalysisScreen`は仕訳一覧への移動(`onOpenJournal`)を持たない。単位と期間の移動は共用部品`PeriodUnitSwitch`・`PeriodNavigator`(`src/components/common/period-navigator/`)に切り出して分析の条件バーと予算画面で使う。文言は`budget`名前空間。判断は`docs/decisions/2026-12-09-03.md`を参照。

**実装状況の更新(計画Issue #403、絞り込みの期間を分析画面と同じ操作にする)**: 仕訳の絞り込み(`JournalFilterPanel`。仕訳一覧・割勘・精算・関連仕訳の追加)と明細取込の絞り込み(`ImportRowFilterPanel`)の期間を、分析画面と同じ操作(単位 月|年・◀▶・今月/今年・期間を指定)の共通部品`PeriodSelector`(`src/components/common/period-selector/`)にし、`PeriodRangeInput`は廃止した。条件の値は`dateFrom`/`dateTo`のままで、画面の状態は値から求める(1か月は月、1年は年、空は指定なし(はじめの状態)、それ以外は「期間を指定」を開く。`periodSelectorModel`)。◀▶・選択欄に上限は無い。単位・期間の移動`PeriodUnitSwitch`・`PeriodNavigator`は`common`名前空間の文言と`period-selector__*`のCSSに移り(分析・予算の操作は変わらない)、「期間を指定」の入力とボタン(`PeriodCustomRange`・`PeriodCustomToggle`)は分析画面の条件バーと絞り込みで共用する。判断は`docs/decisions/2026-12-15-01.md`を参照。 同じ計画Issueで、共通ダイアログ`ModalDialog`を`createPortal`で`body`直下に描画するようにした(右の詳細パネルの`position: sticky`が作る重なりの層に閉じ込められ、固定の絞り込み欄に上部が隠れていたため)。判断は`docs/decisions/2026-12-15-02.md`を参照。

**実装状況の更新(計画Issue #409、分析の比較の既定と仕訳行ダイアログの比較期)**: 分析画面は、開いた直後から比較が「前期」(月は前月、年は前年、期間を指定は前期。`AnalysisScreen`の`comparison`の初期値`previousPeriod`)で、「なし」を選べば外れる。比較が有効なとき、財務諸表(`StatementsTab`)・費用の内訳(`ExpenseBreakdown`)・グラフの月の点の内訳(`PointLinesDialog`、`Chart`の`renderDetailDialog`)の仕訳行ダイアログに、期間名だけの「当期｜比較期」の切替(`PeriodLinesSwitch`)を出す。点の比較月は`comparisonMonthOf`(前年は12か月前、前期は前の月、年の基準は12か月前)。BSの科目の比較期も、比較期の終了日までの直近12か月(`resolveBalanceLinePeriod`)で取る。月次の推移の表・予算の予実比較は対象外。ダイアログの合計は、財務諸表・費用の内訳では表の下の合計行(`AnalysisLineSections`の`totalFooter`、`EntryRowsTable`の`footer`)、点の内訳では区画ごとの小計行(`subtotalFooter`。区画が1つなら合計)に出す。`Chart`の押下状態(`aria-pressed`)は`renderDetail`と`renderDetailDialog`の両方で付く。判断は`docs/decisions/2026-12-16-01.md`を参照。

**実装状況の更新(計画Issue #351、分析画面のダイアログのUI)**: 分析画面のダイアログの仕訳行(`AnalysisLineSections`)を、区画ごとの並び替えできる表(日付・摘要・コメント・金額)にした(ホバー用は従来の行表示)。仕訳の詳細`EntryDetailDialog`(割勘・精算・分析で共用)は、概要・コメント(全文)・借方と貸方の1つの表(仕訳一覧の明細行単位の表と同じ`SIDE_COLUMNS`・`pairLinesBySide`。`projects`プロップが必須)に作り直した。一覧・詳細の列幅は`useJournalLineTableColumns`と`JournalLineTableResizeHandle`を再利用し、別々のlocalStorageのキーで保存する。`ModalDialog`の幅はmediumを880px、wideを1240pxに広げた。判断は`docs/decisions/2026-12-09-04.md`を参照。

**実装状況(計画Issue #341、精算の仕訳の起票ダイアログ)**: 精算タブの「+ 精算の仕訳を起票」を、取引日・相手科目・金額の簡易フォームから、仕訳画面の新規仕訳と同じ入力欄(`JournalEntryEditor`)を持つダイアログ(`SettleEntryDialog`、`src/components/settlement/`)に置き換えた。入力欄の共通部品(`JournalEntryEditor`・`JournalLinesEditor`)に行を固定する指定`lockedLineKeys`を足し、精算バッチの行は科目・精算バッチ・世帯メンバーを固定する(金額は編集できる)。初期値と保存入力の組み立ては純粋関数`settleEntryForm.ts`(`buildSettleEntryInput`など)、保存は`createSettlementEntryFromInput`(旧`createSettlementEntry`は削除)。ダイアログは`ModalDialog`を使わず、選択欄のポップアップより背面になる重なり順(25)の独自の作りにした。判断は`docs/decisions/2026-12-09-06.md`を参照。

**実装状況(計画Issue #356、割勘の仕訳の相殺・起票者)**: 割勘仕訳の行を、`netExpenseSplitLines`(`src/domain/expense-splitting/`)で、科目・プロジェクト・取引先・世帯メンバーごとの純額にまとめ、精算バッチの行はバッチごと・世帯メンバーごとの債権・債務の純額にする。行の組み立ては`buildNettedSplitLines`(`src/components/expense-splitting/`)に切り出し、`submitExpenseSplit`(記録)とプレビュー(`buildSplitPreview`)が共有する。全相殺なら`nothingToRecord`で何も作らず、精算バッチは相殺後の行が使う組だけ作る。割勘タブの2段目に「起票者」(`MemberSelect`)を足した。判断は`docs/decisions/2026-12-10-01.md`を参照。

**実装状況の更新(Issue #169、仕訳画面の改善)**: サイドナビの並びを「仕訳・マスタ・明細取込・割勘・精算・分析」に改め(`areas.ts`の`AreaKey`の並び)、マスタ領域の左上にタイトル「マスタ」を出す。仕訳画面で未保存の変更があるまま移動しようとしたとき(サイドナビ・領域タブ、画面内の切り替え、割勘への移動、関連仕訳を開く操作)に「キャンセル／破棄して移動／保存して移動」のダイアログを出す。`HashRouter`は`useBlocker`を使えないため、`AppShell`のリンクを`GuardedLink`にしてコンテキストのガードを通す。リロード・タブを閉じる操作にはブラウザ標準の確認(`beforeunload`)を出す。ブラウザの戻るボタンは対象外とする。判断は`docs/decisions/2026-11-09-04.md` 2026-11-09(計画Issue #169)を参照。

**実装状況の更新(Issue #214、CSVの一括取込)**: 明細取込を複数CSVの一括取込に拡張し、サイドナビから「明細取込」を外した(並びは「仕訳・マスタ・割勘・精算・分析」、区切って操作履歴・用語集・設定)。入口は仕訳画面の右上の「明細(CSV)から」ボタン(ラベル「仕訳を起票する:」の右に並ぶ3ボタンの1つ。判断は`docs/decisions/2026-12-20-02.md`)で、押すと明細取込画面へ移り、CSV(複数選択可)はその画面の開始状態で選ぶ(Issue #231で、CSVの受け渡し口を廃し、一時保存の一覧へ着けるようにした)。明細取込の画面(`/journal/create/import`)は「仕訳」の領域に属し、開いている間もサイドナビの「仕訳」が強調される。設計は`docs/domain/statement-import.md`の1.5・1.6、判断は`docs/decisions/2026-11-16-04.md` 2026-11-16を参照。

**実装状況の更新(Issue #218、明細取込の取引先の追加の改善)**: 取引先の追加ダイアログに「ほかの行にも適用する」(既定ON)を加え、ONなら、キーワードを摘要に含み取引先が未設定で手で触っていない行にも取引先と相手科目の初期値を画面上だけで反映する。取引先の設定ポップアップで相手科目の初期値を変えると、その取引先を持ち科目を手で選んでいない行(適用済みを含む)の科目が即時に追従する(科目だけで、キーワードは使わない)。追加ダイアログの相手科目の初期値に「+ 科目を新規追加」を加え、科目登録の区分の既定は相手科目・取引先の追加では「費用」とした。誤解を招く注記は削除した。選択ツリー(`TreeSelect`)の「+ 〜を新規追加」(取引先・プロジェクト・科目・グループ)は、スクロールする一覧の末尾から一覧の外の検索欄の直下に固定した(押すと閉じて`onCreate`を呼ぶ挙動は不変)。明細取込の設定パネルは、文字だけの値のラベルを上でそろえて値を入力欄と同じ高さ(36px)にし、取込先が定義に紐づいているときの案内文は削除した(紐づいていないときの案内は残す)。設計は`docs/domain/statement-import.md`の1.5、判断は`docs/decisions/2026-11-16-05.md` 2026-11-16(計画Issue #218)を参照。

**実装状況の更新(計画Issue #219、キーワードルール)**: マスタ領域に「キーワード」タブ(`/master/keywords`、`KeywordMasterTab`、キーワードごとに取引先・科目を結ぶ一覧と一括設定の`KeywordBulkPanel`)を加えた。取引先タブの「既定の科目」欄・列は廃止し、キーワードの各行に科目を選ぶ形にした(取引先の設定ポップアップ・追加ダイアログも同様)。勘定科目タブでは資産・負債の科目のキーワードを編集できる。明細取込は、摘要に一致するキーワードのルールから、包含関係(最長のキーワードが他のすべてを含むときはそのルール、独立して重なったときは解決先が同じ場合のみ。計画Issue #260)で取引先と相手科目を決め(`estimateKeywordRule`、一致しなければ空のまま)、取引先から科目を補う`suggestCounterpartyAccount`は廃止した。キーワード編集のUI部品(`KeywordList`)と検証(`validateKeyword`)は各画面で共通。判断は`docs/decisions/2026-11-16-06.md` 2026-11-16(計画Issue #219)を参照。

**実装状況(計画Issue #322、マスタ画面の見やすさの改善)**: (1)科目マスタの5区分を縦並びからサブタブ(費用・収益・資産・負債・資本、色なしの角丸四角の切り替え帯、初期は資産、タブに科目数・検索中は一致数)に改め、区分の見出し行を廃止した。最上位への移動は右パネルの所属グループで行い、区分をまたぐチェック・移動はできない。(2)`TreeTable`に`defaultOpen`(既定true、マスタはfalse)を足し、マスタのグループは初期で閉じる。開閉は初期との差分をReactのstateだけで持ち(永続化しない)、検索中は`expandAll`、選んだ行の祖先は選びなおした時点で一度だけ開く。グループ行の右クリック(Shift+F10・メニューキー)で`TreeContextMenu`が開き、すべて展開/折りたたむ等を行う(純粋関数`treeOpenModel`)。(3)有効/無効を目のアイコン(`ActiveStateButton`、有効=目・無効=斜線の目)にし、一覧の状態列(`TreeTableNode.active`)から右パネルを開かずに切り替えられる。右パネルは`ActiveToggleButton`。世帯メンバーの表にも適用した。(4)ツリー表の検索欄に「検索を解除」の×を足した。(5)各マスタタブの追加ボタンの表示を「+ 〇〇」にそろえた(aria-labelは従来どおり)。(6)科目マスタの領域タブ・サブタブ・検索の行・表の縦の間隔を8pxにそろえた。ダークモードは対象外。e2eは`e2e/masterHelpers.ts`で区分タブ・グループ閉じに対応した。判断は`docs/decisions/2026-11-29-01.md`。

**実装状況(Issue #177、初回セットアップ・用語集・はじめのチェックリスト)**: (1)起動の流れ: `App.tsx`で`StorageGate`→`DbClientProvider`→`OnboardingGate`(`src/components/onboarding/`)→`AppRoutes`の順に包む。Worker起動時(`db.worker.ts`)は、移行・各種seed(開発モードではサンプルデータの投入も)の後に`seedOnboardingMarker`(`src/infrastructure/db/onboarding.ts`)を呼ぶ。(2)完了の印は`seed_markers`(名前`onboarding_completed`)に持つ(localStorageは使わない。保存先を切り替えても食い違わないため)。スキーマ・マイグレーションの変更は無い。利用者のデータ(仕訳・予算・取引先・プロジェクト・仕訳テンプレート・定期取引、システム管理でない資産・負債の科目、標準でない収益・費用の科目、「自分」1人でない世帯メンバーなど。`hasUserData`)が1つでもあるDBは既存の利用者として完了済みにし、新規DBは未完了のままにする。E2Eは環境変数`VITE_DISABLE_ONBOARDING=true`(`playwright.config.ts`)でゲートを止める。(3)RPC: レジストリに`onboarding`キー(`getStatus`/`complete`/`skip`/`getChecklist`/`dismissChecklist`/`markBackupDone`、`createOnboardingApi.ts`)を足した。操作履歴(ロールバック)には記録しない。(4)確定(`completeOnboarding`)は、最初の世帯メンバーの名前の変更・テンプレート(`src/domain/onboarding/accountTemplates.ts`)に合わせた収益・費用の科目の調整・資産「現金」の追加・完了の印、を行う。`SqlJsAccountRepository.delete`が自前でBEGINするため外側のトランザクションは張らず、各手順を冪等にして完了の印を最後に付ける。(5)ウェルカムは「初期設定へ進む」「既存のデータを開く」の2ボタンのみでスキップの導線は無い(既存のデータを開くときはフォルダを選び、DBがあれば`moveToFolder 'open'`で開く)。確定に失敗したときだけ、初期設定に「設定せずに始める」(`skip`API。何も変えずに完了の印だけを付ける)を出す。確定は、その時点で利用者のデータがあれば何も書き換えず完了の印だけを付け、科目の削除は自動投入の標準科目に限る。(6)フォルダ保存は、「フォルダに保存」を選んだ時点でフォルダを選ぶ(ブラウザは操作の直後にしか選ばせないため)。選んだフォルダにDBファイルがあれば上書きせず、読み込む(`moveToFolder 'open'`)か別のフォルダを選ぶ。空なら確定後に今のデータをコピー(`'copy'`)して再読み込みする。(7)サイドナビに「用語集」(24語・5区分)(`/glossary`、`GlossaryScreen`、`src/components/help/`)を操作履歴と設定の間に足した(`areas.ts`の`AreaKey`に`glossary`)。はじめのチェックリスト(`OnboardingChecklist`)は、初回セットアップを済ませた利用者の仕訳画面(`JournalScreen`のbanner差し込み口)に出す。判断は`docs/decisions/2026-11-16-01.md` 2026-11-16(計画Issue #177)を参照。

**実装状況(Issue #253、仕訳一覧の分割表示)**: 仕訳一覧(`JournalScreen`)は、全件の取得と絞り込み・並べ替えは従来のまま画面側で行い、描画だけを1ページ分ずつに分ける(DB側ページング・仮想スクロールは採らない)。表の上下のページ番号式のページ送り(`ListPager`・`pageRange.ts`。`common/list-paging/`の共通部品。計画Issue #318で、当初の「さらにN件表示」の`ListLoadMore`・`resolveShownCount`から置き換えた)でページを移り、1ページ分の件数は表示方式ごとの定数`JOURNAL_LIST_PAGE_SIZE`(`journalListPaging.ts`)で決める。ページ送りは固定せず、スクロールで流す。一括編集の選択は全ページで保持し(見出しのチェック・仕訳の切り替えが働くのは表示中のページの行だけ)、他のページの行は件数・全解除・確認画面で見えるようにする。ページを移ると列見出しの並び替えは解除する。判断は`docs/decisions/2026-11-30-02.md`。判断の根拠は`docs/decisions/2026-11-22-01.md` 2026-11-22(計画Issue #253)を参照。

**実装状況(Issue #268、割勘画面の履歴タブと150件ずつの表示)**: 割勘・精算画面(`SplitSettleScreen`)のタブを「割勘」「精算」「履歴」の3つにし、割勘タブの最下部にあった「過去の割勘」を、精算の右どなりの履歴タブ(`SplitHistoryTab`)へ移した。履歴タブは未精算/精算済みの切り替え・取り消し(2回押し)・詳細ダイアログの状態を自分で持ち、絞り込みボタンは割勘タブのときだけ出す(位置は右端のまま)。最初に開くタブは`?tab=history`でも指定でき、旧URL`/journal/splitting/history`は`?tab=history`へリダイレクトする。割勘する仕訳の候補と割勘履歴は、仕訳一覧(#253)と同じ共通部品で150件ずつに分けた(件数は`splitListPaging.ts`の`SPLIT_LIST_PAGE_SIZE`)。当初は「さらにN件表示」(`ListLoadMore`)で、チェック済みの仕訳が150件の外にあるときは表示を広げていたが、計画Issue #318でページ番号式の`ListPager`(表の上下、固定せずスクロールで流す)に置き換え、チェックはページをまたいで保つ(合計には別ページのチェック済み仕訳も含める)ようにした。描画だけを絞り、全仕訳の読み込みと候補・履歴の導出は従来どおり全件のまま。判断は`docs/decisions/2026-11-23-02.md` 2026-11-23(計画Issue #268)を参照。

**実装状況(Issue #271、割勘を明細行単位に)**: 割勘タブの候補を仕訳の明細行単位の表にし、費用・収益の行(借方・貸方とも)を選んで起票できるようにした。割勘済みは行単位で持ち、別テーブル`expense_split_source_lines`(スキーマv8、`LATEST_SCHEMA_VERSION` = 8)に(割勘仕訳のid,元の行のid)を記録する。記録がある行の金額・貸借の変更は、`JournalEntryRepository`(`ExpenseSplitSourceLineLockedError`)とDBのトリガーで拒否し、削除は`ON DELETE RESTRICT`で守る。科目の統合は許す。起票の組み立ては`planLineExpenseSplit`・`buildLineExpenseSplittingJournalEntryInput`・`submitExpenseSplit`が担い、仕訳単位の旧関数は削除した。判断は`docs/decisions/2026-11-23-03.md` 2026-11-23(計画Issue #271)を参照。

**実装状況(計画Issue #367、関連仕訳の追加ダイアログ)**: 仕訳詳細の関連仕訳の追加を、詳細パネル内の`absolute`ポップアップ(下が見切れていた)から、`ModalDialog`(wide)の`RelatedEntryPickerDialog`(`src/components/journal-entry/`)に置き換えた。`JournalFilterPanel`と、チェックボックス付き(`checkable`)の`JournalResultList`、一覧の上下の`ListPager`を再利用し、複数の仕訳をまとめて追加する(追加しても閉じない)。絞り込みのインライン展開の統一(2026-11-29-02)の例外。Repositoryのインターフェースは変えない(`JournalEntryLinkGroupRepository`の`Pick`に`addMember`を足した)。判断は`docs/decisions/2026-12-10-07.md`(計画Issue #367)を参照。

**実装状況(計画Issue #355、絞り込み欄の置き場所と出し入れ)**: 割勘・精算タブの絞り込み欄を、タブ直下の固定から、候補の表のカードの先頭(ページ送り(表の上)の直上)に移し、共通の枠`ScrollHideBar`(`src/components/common/sticky/`)に載せた。スクロールした分だけ少しずつ隠れ(下)・出てくる(上)(隠れた量の計算は純粋関数`nextScrollHideState`、`scrollHideModel.ts`。ページの先頭付近・欄の中のフォーカス・開いている選択欄・固定位置に付く前は全部出す)。枠は高さを保ったまま中身を動かして見える部分だけを切り出す(clip-path)ので、表の位置とスクロール位置は変わらない。開閉ボタンのある見出しの行は、分担バーの下に固定して残す。見えている欄の高さは、`ScrollHideBar`が祖先に CSS 変数`--scroll-hide-visible-h`として DOM に直接入れ(再描画しない)、表の見出しの複製の固定位置(割勘・精算は`--sticky-bulk-h`、仕訳一覧は`--sticky-head-h`の`calc`)に足す(`--sticky-head-extra`は割勘では使わなくなった)。スクロールと同じ量で追従させるため、`transition`は付けない。仕訳一覧(`JournalScreen`)も同じ枠にし、関連仕訳(ダイアログ内)と明細取込は対象外。判断は`docs/decisions/2026-12-10-02.md`(計画Issue #355)を参照。

**実装状況(計画Issue #375、絞り込み欄の枠線)**: 絞り込み欄の枠線・角丸・余白・背景は、共通パネル`JournalFilterPanel`の`.journal-filter`だけが持つ。固定の枠`ScrollHideBar`は画面の背景色と下の余白8pxだけを敷き、画面側のCSSは枠線を持たず、パネルの枠を打ち消さない(`filterFrameStyles.test.ts`が守る)。割勘・精算の絞り込み欄は、候補表のカードの中(#355)から、カードの外の直上(見出しの行とカードの間)に移し、仕訳一覧と同じ見た目にした。関連仕訳ダイアログ・明細取込は`.journal-filter`をそのまま使うので、自動でそろう。判断は`docs/decisions/2026-12-14-04.md`(計画Issue #375)を参照。

**実装状況(計画Issue #392、列幅ボタン)**: 「列幅を初期値に戻す」を共通部品`ResetColumnsButton`(`src/components/common/reset-columns-button/`)にし、仕訳一覧・割勘・精算で見た目と表示条件(常に表示し、初期の幅のときは無効)をそろえた。仕訳一覧は表の見出しの左上、割勘・精算は「〜する仕訳を探す」の行の右端(絞り込みボタンの左)に置く。割勘・精算の見出しは1段のままで、カード先頭の別の行は廃止したので、列幅の変更で表の位置は動かない。判断は`docs/decisions/2026-12-14-05.md`(計画Issue #392)を参照。

**実装状況(Issue #301、割勘の分担バー)**: 割勘タブの分担(按分の方法・分担相手・摘要・精算バッチ)を、候補の表の上に固定する2段構成のバー(`.split-settle__bar`)に移し、#271 決定8の並びを「分担・候補の表・プレビュー」に置き換えた。2段目は矢印でたため、たたんだ間は按分の要約と摘要を1行で出す。固定の仕組みは#300の一括編集バーと同じ(`position: sticky`と隙間の背景)だが、高さが変わるため`BulkBarFrame`は流用せず、`useElementHeight`で測った高さを`--sticky-bulk-h`に入れて`FloatingTableHeader`の固定位置に足す。タブの行・絞り込み欄との8pxの隙間は`FILTER_STICKY_GAP`を唯一の値にして`--split-filter-gap`で渡す。判断は`docs/decisions/2026-11-28-05.md` 2026-11-28(計画Issue #301)を参照。

**実装状況(計画Issue #340、精算バッチを「世帯メンバー + 相手」の組にする)**: 精算バッチ(`settlement_batches`)に組(`household_member_id`・`other_household_member_id`・`counterparty_id`)を必須で持たせ、組の整合をDBのCHECKとトリガー(世帯メンバーの変更禁止、バッチを持つ仕訳行の世帯メンバーを組に属する人に限る)でも守る(スキーマv16、既存のバッチと属する割勘・精算の仕訳は移行で削除)。割勘は(立替者, 相手)ごとにバッチを作り(`planSplitBatches`)、案件は割勘タブで必須で選ぶ精算バッチのグループで表す(実機確認で、摘要と同名のグループの自動作成から変更。摘要は任意のメモ)。割勘タブの「精算バッチ」の欄は、組ごとに向き・金額と使うバッチの選択欄(`BatchSelect`、既定は案件内の同じ組の有効なバッチ、なければ新規。新しく作る名前は「案件 | 世帯メンバー × 相手」)を出す形に変わり、「+ 新しいバッチ」はバッチ名・世帯メンバー・相手を入れるダイアログ(`NewSettlementBatchDialog`、相手の選択欄は共通部品`PartnerSelect`)に変わった。割勘仕訳は1回の割勘で1件にし、(立替者, 相手)の組ごとの行を1件の複合仕訳にまとめる(各組の立替金・未払金の行はその組のバッチのタグを持ち、精算はタグごとの残高なので別の相手の残高は混ざらない。取り消しは仕訳1件単位、バッチの削除は別のバッチにまたがるものを不可とした)。金額はバッチに保存せず、世帯外の人の資産・負債はオンバランスしない。精算タブの左の一覧は案件ごとの見出し(開閉・件数・未収金/未払金の合計。`buildCaseGroupRows`)でまとめ、履歴タブは仕訳1件=1行のまま「案件」の列を足した。判断は`docs/decisions/2026-12-03-01.md`を参照。

**実装状況(Issue #263、明細取込の一覧のタブ分けとページ送り)**: 明細取込の一覧は、グループ見出しの開閉をやめ、「新規／重複／取り込まない行」のタブに分けた(従来の「似た取引あり」「問題なし」は「新規」に統合し、似た取引の行は先頭に寄せる)。描画だけをタブごとにページ番号で区切り(importTabs.tsのIMPORT_PAGE_SIZE。ページ送りは計画Issue #318で共通部品`ListPager`・`pageRange.ts`に移し、表の上側にも出す)、行の状態・入力・確定の対象は全件のまま。選択(見出しのチェック・一括設定・範囲選択)は表示中のタブ・ページの行だけが対象。確定では、相手科目が未入力の行を失敗扱いにせず対象から外し、エラーは登録時の例外と「置き換える」の削除対象の未選択だけを該当行の直下に出す。判断と400行での実測は`docs/decisions/2026-11-22-04.md` 2026-11-22(計画Issue #263)を参照。

**実装状況(計画Issue #258、明細取込の一覧の行の絞り込み)**: 明細取込の一覧に、仕訳一覧の絞り込みと同じ作りの独立したパネル(`ImportRowFilterPanel`)を追加し、摘要・期間・金額(符号つき)・相手科目・取引先・プロジェクト・世帯メンバー・精算バッチで行を絞れるようにした。判定はDB・DOMに依存しない純粋関数(`importRowFilter.ts`)。設計は`docs/domain/statement-import.md` 1.6、判断は`docs/decisions/2026-11-22-05.md` 2026-11-22(計画Issue #258)を参照。

## 7. PWA構成

- ビルドはVite、PWA化は`vite-plugin-pwa`（Workbox）を用いる。
- Service Workerのキャッシュ戦略は、アプリ自体の外部通信が存在しないため(利用者がリンクを押して別タブを開く操作はアプリの通信ではなく、Service Workerも介入しない。11章参照)アプリシェル（HTML/CSS/JS/WASMバイナリ/アイコン）のprecacheのみとし、複雑なランタイムキャッシュ戦略は不要とする。
- 更新戦略は「ユーザー確認型（prompt for update）」を採用する。自動更新はDB書き込み中の強制リロードでトランザクションを破壊するリスクがあるため避ける。
- Web App Manifestは標準構成（name/short_name/icons/display: standalone/theme_color等）とする。iOS Safariは`beforeinstallprompt`に対応しないため、「ホーム画面に追加」を促す独自UIを用意する。

**実装状況（Issue #28）**: `vite-plugin-pwa`（`strategies: 'generateSW'`、`registerType: 'prompt'`）を`vite.config.ts`に導入し、アプリシェル（HTML/CSS/JS/WASMバイナリ/アイコン）のprecacheとWeb App Manifestの生成を実装済み。`injectRegister: false`を指定し、SW登録は`src/components/UpdateBanner.tsx`が使う`virtual:pwa-register/react`の`useRegisterSW`フックに一本化した（`injectRegister`の既定`'auto'`のままだとHTMLに自動注入される登録スクリプトと`useRegisterSW`側の登録が二重に走り、`updatefound`イベントの検出が阻害されることを実機検証で確認したため、詳細は`docs/decisions/2026-08-02-13.md`・`docs/guides/knowledge.md`参照）。更新確認UIは画面下部固定・非モーダルのバナー（`UpdateBanner`、`needRefresh`検出時のみ表示、「更新する」を選択するまで自動更新しない）として実装した。iOS向け誘導UIは`isIos`（User-Agent判定）・`isStandaloneDisplayMode`（`navigator.standalone`/`display-mode: standalone`判定、既にホーム画面から起動済みなら誘導不要と判定）の純粋関数（`src/infrastructure/pwa/`）と、`aria-modal="true"`のモーダルダイアログ`IosInstallPrompt`（フォーカストラップ・Escapeクローズ実装済み）として実装した。「今後表示しない」を明示的にチェックして閉じない限り、`localStorage`（`iosInstallPromptDismissal.ts`）に永続化せず再訪問のたびに再表示する。`UpdateBanner`（非モーダル、`z-index: 1000`）と`IosInstallPrompt`（モーダル、`z-index: 1100`）は同時に表示されうるため、DOM順ではなくz-indexの数値でモーダル側が常に前面に来ることを明示している（evaluatorレビュー指摘への対応、詳細は`docs/decisions/2026-08-02-17.md`・`docs/guides/patterns.md`）。アイコン一式は`@vite-pwa/assets-generator`で既存の`public/favicon.svg`を唯一のソースとして機械生成した（`pwa-assets.config.ts`、本番デザイン素材は将来差し替え前提）。

**配信時のキャッシュ（計画Issue #334）**: `sw.js`は`Cache-Control: no-cache`で配信する（`/`・`/index.html`・`/manifest.webmanifest`も同じ）。`sw.js`が古いまま配られると、ブラウザが新しい版を見つけられずPWAの更新（`sw.js`の再取得）が止まるため、これは更新に必須。ハッシュ付きの`/assets/*`は`public, max-age=31536000, immutable`。詳細は11章。

## 8. バックアップ／エクスポート・インポート設計（MVP必須）

保存先選択機能のFirefox/Safari向けフォールバックとして、また全ブラウザ共通のバックアップ手段として、以下をMVPに含める。

- **エクスポート**: DBファイル全体（sql.jsのシリアライズ結果）をBlobとしてダウンロードする機能。
- **インポート**: ユーザーがファイルを選択し、DBを丸ごと置き換える機能。
- シリアライズ/デシリアライズのロジックは`FileSystemAccessStorageAdapter`と共通化し、二重実装を避ける。
- CSV/JSON形式でのトランザクションエクスポートなど、他の表計算ソフトとの相互運用性を高める機能は将来課題とする。

**実装状況（Issue #57）**: 上記の共通化を見据え、DBバイト列⇔ファイルI/O間の変換ロジックを`src/infrastructure/storage/databaseFileCodec.ts`に切り出し済み。`FileSystemAccessStorageAdapter`が使う`FileSystemFileHandle`向けの読み書き（`writeDatabaseToFileHandle`/`readDatabaseFromFileHandle`）と、Blob/File向けの汎用変換（`toDatabaseBlob`/`fromDatabaseFile`）を分離してあり、後者は将来のエクスポート（Blobダウンロード）/インポート（ファイル選択アップロード）機能（#26）からもそのまま再利用できる想定（本体のエクスポート/インポートUIは計画Issue #173で実装済み、下記8章参照）。

**実装状況（Issue #26）**: 上記のエクスポート/インポート機能自体（`src/infrastructure/backup/`）を実装済み。エクスポートは`downloadDatabaseBackup`が`databaseFileCodec.toDatabaseBlob`をそのまま再利用し、一時的な`<a download>`要素をDOMに追加してクリックすることでブラウザ標準のダウンロードを発火させる。インポートは`importDatabaseBackup`が担い、アップロードされたバイト列から使い捨ての一時`Database`を生成した上で、新設した`assertValidDatabaseSchema`（`sqlite_master`を直接確認し、`docs/schema/*.sql`の9ファイルそれぞれの代表テーブルが揃っているかを判定）で検証してから初めて`storageAdapter.save()`へ永続化する。検証が失敗した場合は`InvalidBackupFileError`（ドメインエラーとして`domainErrorRegistry`に登録済み、Comlink越しでも`instanceof`判定できる）を投げ、既存データへは一切書き込まない。`RepositoryRegistry`には`backup: { export(), importDatabase() }`を追加し、`db.worker.ts`から`storageAdapter`を配線した。E2Eテスト（`e2e/backup-export-import.spec.ts`）は、エクスポート、エクスポート→インポートの往復（`toDatabaseBlob`でBlob化→`File`化→`fromDatabaseFile`で読み戻す経路を経由し、シリアライズ/デシリアライズ双方の再利用を検証）、不正ファイル（パース不能なガベージ、および未マイグレーションの空DB／LocalBudgetと無関係なテーブルしか持たないDB）の拒否を検証している。

**設計上の重要な注意点（実装時に発覚）**: `assertValidDatabaseSchema`は必ず`runMigrations`より先に実行する。`runMigrations`は`PRAGMA user_version`が0（未マイグレーション）のDBに対してLocalBudgetの全テーブルを新規作成してしまうため、先に適用すると空のsql.js DBファイルや無関係なテーブルしか持たないファイルでも検証をすり抜けてしまう（実装当初はこの順序を誤り、evaluatorレビューで実機バイパスとして発覚・修正した。詳細は`docs/decisions/2026-08-02-11.md`参照）。また`importDatabaseBackup`は保存直前に`AutoSaveController.flush()`（4.2節参照）を呼び、インポート直前の編集操作に由来する保留中のデバウンス保存が、インポートの保存より後に発火して上書きしてしまう競合を防いでいる（同じく`docs/decisions/2026-08-02-12.md`参照）。本体のエクスポート/インポートUIは計画Issue #173で実装済み（下記「実装状況（Issue #173）」）。`window.location.reload()`は`window`がWeb Worker内に存在しないため、メインスレッド側（設定画面）の責務としている。

**実装状況（Issue #173）**: 設定画面（`/settings`、`src/components/settings/SettingsScreen.tsx`）を新設し、サイドナビの一番下（区切り線の後。`areas.ts`の`settings`に`separated: true`）に「設定」を置いた。画面の内容は、データの保存先（「このブラウザ内」の表示のみ）、バックアップの書き出し・読み込み。
- 書き出し: ファイル名は`backupFileName`（`local-budget-backup-YYYYMMDD-HHmm.sqlite`）。フォルダ保存の`local-budget.sqlite`と取り違えないよう別名にした。
- 読み込み: ファイル名・サイズ・更新日時を示す確認ダイアログ（ここから今のデータを先に書き出せる） → 読み込み中の表示 → 成功したら`importNotice`でsessionStorageにファイル名（お知らせの印）を残して`window.location.reload()` → 再読み込み後に1回だけお知らせを出す（sessionStorageが例外を投げても処理は止めない）。`InvalidBackupFileError`ならデータを変えていないことを示すダイアログを出し、それ以外の失敗は読み込み直しを促す。文言は`settings`名前空間。
- `AutoSaveController`に`stop()`を追加した。`importDatabaseBackup`は検証が成功した後に`flush()` → `stop()` → `save()`の順で処理する。読み込み後の再読み込みで`pagehide`から呼ばれる`flush()`が、古いDBでバックアップを上書きする競合への備えである。`stop()`を外してもChromiumのE2Eでは上書きは再現しなかったため、確認済みの不具合の修正ではなく、起こりうる競合への予防措置である。
- 幅768px以上では、サイドナビを`position: sticky`で画面の高さ（`100vh`/`100dvh`）に固定し、収まらないときはサイドナビ内だけをスクロールする（縦に長い画面で「設定」が見切れていたため）。
- サイドナビの折り畳み(計画Issue #416): 幅768px以上では、サイドナビを幅56px(`--nav-rail-width`)のアイコンレールに折り畳める。各領域に自作SVGのアイコン(`AreaIcon`)を持ち、折り畳み中は領域名を視覚的にだけ隠し、ホバー・フォーカスで画面座標(`position: fixed`)の吹き出しに出す。開閉ボタンは`aria-expanded`を持ち、開閉状態は`navCollapsedSetting`でlocalStorageにだけ保存する(バックアップに含めない。不正値は開いた状態)。768px未満は開閉ボタンを出さず積み表示のまま。右パネル追従の閾値(1240px)は動かさない。判断は`docs/decisions/2026-12-16-05.md`を参照。
- 右に詳細パネルが開く画面（マスタ・仕訳一覧・精算。割勘タブは分担を右に置かず、上の固定バーに置く）では、幅1240px以上で右パネルを`position: sticky`で画面の上端に追従させ、画面より縦に長いときはパネル内だけをスクロールする（計画Issue #194）。指定は`src/components/layout/sticky-side-panel.css`に集約している。
- 画面上部の固定要素(計画Issue #266): タブの行・絞り込み欄・一括編集バー・表の見出しを、スクロールしても画面の上部に固定する。固定する高さは CSS 変数で一元管理する(`--sticky-head-h`=タブの行、`--sticky-head-extra`=絞り込み欄、`--sticky-bulk-h`=一括編集バー)。タブの行の高さは画面側が`useElementHeight`で測って入れ、見出しの複製の固定位置(`FloatingTableHeader.css`の`--floating-header-top`の既定)と検索・追加の行(`StickyToolbar`)は、その変数の和の下に置く。横スクロール用の枠(`overflow-x: auto`)の中の`sticky`はページのスクロールでは効かないため、表の見出しは枠の外に置いた複製(`FloatingTableHeader`、枠・表・複製をまとめる`StickyHeaderTable`)を固定する。一括編集バーは2段構成の固定の高さ(`--bulk-bar-h`=124px、幅900px以下は204px。`--sticky-bulk-h`はこれに表との間隔6pxを足した値。計画Issue #280)で、選んだときだけ出し、出入りで行が動かないよう`useKeepRowsInPlace`がページのスクロールを補正する。右パネルの追従位置(`sticky-side-panel.css`)は、固定ヘッダーの高さ(割勘は絞り込み欄の分も)だけ下がる。絞り込み欄は共通部品`FilterToggleButton`で開閉する。固定の対象と見送りは`docs/decisions/2026-11-23-01.md` 2026-11-23(計画Issue #266)を参照。なお割勘・精算・仕訳一覧の絞り込み欄は、計画Issue #355で固定をやめ、スクロールで出し入れする枠(`ScrollHideBar`)に変えた(下の「実装状況(計画Issue #355)」と`docs/decisions/2026-12-10-02.md`を参照)。 警告(`StickyBanners`)を固定する分は`--sticky-banner-h`で足す(計画Issue #413、4.2節の実装状況を参照)。
- 仕訳の行の操作と編集画面のキー操作(計画Issue #411): 一覧のインライン編集(`JournalLineTable`)の行の操作の帯は、明細行の右クリックのメニュー(共通部品`TreeContextMenu`。`shortcut`・`disabled`を足した)に移した。保存の行(通知・貸借の一致・保存・キャンセル・仕訳を削除)は、横スクロールしても見えている範囲の右端に`position: sticky`で留める。編集画面の保存(Ctrl+Enter)・キャンセル(Esc)・仕訳の削除の確認(Ctrl+Delete。入力欄の外だけ)は、`src/components/common/command-keys/`の`handleEditCommandKey`・`useEditCommandKeys`が共通に処理し、ボタンにはホバーのキーのガイド(`commandTipProps`)を付ける。判断は`docs/decisions/2026-12-16-03.md`を参照。
- マスタ画面の一覧と右の詳細パネルの幅の比は1:1とした（`src/components/master/master.css`の`.master-split__main`・`.master-split > .master-panel`、計画Issue #192の実機確認での要望）。仕訳画面の「定期仕訳」タブは`.master-split--rule`で右パネルを広く取る従来どおりの配分（計画Issue #164）。
- 未保存の編集の警告を、マスタの各タブ（勘定科目・取引先・プロジェクト・世帯メンバー・明細マッピング）と仕訳画面で統一した（計画Issue #190）。共通部品は`src/components/common/unsaved-changes/`に置く。`useUnsavedEditGuard`は編集パネルが「未保存か」と「保存」を渡すと、確認の登録・リロード時の警告（`beforeunload`）・ダイアログを引き受け、`useGuardedAction`は行の選択・新規作成などの画面内の操作を確認に通してから実行する。画面外への移動は、#169で導入した`GuardedLink`とコンテキストのガードを再利用する。明細取込画面(`StatementImportScreen`)にも同じ部品で警告を出す(計画Issue #193。取り込める行が確定も一時保存もされずに残っているとき、編集の有無を問わずサイドナビ・「マッピングを編集」・新しいCSVの選択・リロードで確認する。#193の「初期値のままなら出さない」は計画Issue #293で置き換えた。明細取込のダイアログは「キャンセル」「破棄して移動」「一時保存して移動」の3ボタンで、「保存して移動」は出さない。共通の`UnsavedChangesDialog`は`onSave`を省略可とし、省略時は`extraAction`を主のボタンにする。説明文の`description`は廃止した)。設定画面に「編集内容の保護」（出す/出さない）を置き、値は`localStorage`（`localbudget:unsaved-warning`、`unsavedWarningSetting.ts`）に保存する。既定は「出す」で、DB・バックアップには含めない。判断の詳細は`docs/decisions/2026-11-23-06.md` 2026-11-14（計画Issue #190）を参照。 詳細パネルの「キャンセル」ボタン(変更がある間だけ押せて保存済みの値に戻す)と、Escでの「変更を破棄しますか?」の確認(共通フック`useEscapeDiscard`、`ConfirmDialog`の`focusConfirm`)は、マスタ各タブと仕訳の確定済み・新規入力に足した(計画Issue #237。判断は`docs/decisions/2026-11-23-06.md` 2026-11-23を参照)。
詳細は`docs/decisions/2026-11-10-01.md`の2026-11-10の項を参照。

**旧バックアップの取込(計画Issue #169・#42)**: 凍結前(本番運用の開始前)は、`journal_lines.household_member_id`をNOT NULLにした際のように、DDLを直接修正して開発用DBを作り直す。そのため、NULL許容の旧スキーマのバックアップは、取込時のスキーマ検証(`assertValidDatabaseSchema`)が`InvalidBackupFileError`で拒否する。この検査は、初回の本番デプロイの直前の凍結時に外す(`docs/guides/schema-migration.md`)。凍結後は、本番で公開したバージョン以降のバックアップを必ず読み込める(読み込み時の検証で、使い捨てのDBに差分を流して確かめ、保存するのは元のバイト列。起動時に改めて差分が流れる)。アプリより新しい`user_version`のバックアップは、起動時と同じ理由(消えた列を読んで画面が壊れるおそれ)で、`InvalidBackupFileError`で拒否する。

**取り込むDBのスキーマオブジェクトの検査(計画Issue #334)**: 保存するのは元のバイト列なので、細工したトリガー・ビューが入っていると以後の書き込みで実行される。`assertImportableDatabase`は、使い捨てのDBに差分を流した後(`runMigrations`の後)、最新スキーマで作った基準DBと許可リスト比較する(`assertOnlyKnownSchemaObjects`)。(種別・名前・所属表)が基準に無いオブジェクトは拒否し、トリガー・ビューはSQL全文の一致も必須とする。表とインデックスは名前だけを比べる(旧バックアップは`ALTER TABLE`で表のSQLが最新と一致しないため)。基準にあって取り込むDBに無いものは許す(マイグレーションが補う)。バックアップの読み込みと、フォルダ保存の既存ファイルを開く操作の両方で通る。履歴表の取消用SQLは別に、履歴の読み込み時に文法で検査し、不正なら履歴だけを破棄する(バックアップ全体は拒否しない。上の操作履歴の記述、判断は`docs/decisions/2026-11-30-08.md`)。

**スキーマのバージョン番号(計画Issue #201・#42)**: 仕訳テンプレートの追加(計画Issue #201)では一度`user_version`を2にして差分で追加したが、本番運用の前なので、計画Issue #42でバージョン1に戻し、仕訳テンプレートの表も最新スキーマ(`docs/schema/journal_templates.sql`)の一部として新規DBにそのまま作る形にした(その時点で差分は0件)。その後、計画Issue #223の`accounts.system_role`の追加では、既存DBを起動できなくしないため、`user_version`を2にして差分(`src/infrastructure/db/migrationV2SystemRole.ts`、`accounts`の作り直し)を足した(その後、2026-11-18に、表の形を変えないデータ変換としてv3(キーワードの照合用正規化)・v4(取り込み済みの仕訳の摘要の標準化とキーワードのハイフンの標準化。`migrationV3NormalizeKeywords.ts`・`migrationV4NormalizeDescriptions.ts`)を足した。その後v5(明細取込の一時保存の表)・v6(お気に入りの列)・v7(キーワードのひらがな・小書き文字の正規化、`migrationV7NormalizeKanaKeywords.ts`、計画Issue #236、2026-11-21)を足し、その後v8(#271)・v9(#249)・v10・v11(分離した濁点の正規化、計画Issue #279、2026-11-24)を足し、その後v12(取込済み仕訳の金融機関名、計画Issue #289)・v13(ユーザーによる資本科目の新設を許すため、禁止していたトリガーを取り除く、計画Issue #316、2026-11-28)を足し、その後v14(精算バッチのグループ`settlement_batch_groups`と`settlement_batches`の所属・並び順の列、計画Issue #275、2026-11-30)を足し、現在の`LATEST_SCHEMA_VERSION`は14。ただしこれは当時の記述で、その後も差分が増え、現在は19。v19は仕訳の下書き明細への`settlement_batch_id`の追加、計画Issue #387)。`journal_templates`系のテーブルは`assertValidDatabaseSchema`の必須テーブルには加えていない(凍結後に表を足す差分を書いても、旧バックアップの取込を止めないため)。差分の仕組みと凍結は`docs/guides/schema-migration.md`。

## 9. 既知の制約・将来課題

- **マルチデバイス同期は「バックアップミラー」であり「リアルタイム同期」ではない**: クラウド同期フォルダ方式は複数端末の同時編集を想定しておらず、コンフリクト（競合コピー生成やデータ上書き）のリスクがある。基本は1台をメインで使い、他端末からは参照中心、または手動エクスポート/インポートで最新化する運用を前提とする。計画Issue #175で、フォルダのファイルが外部で更新されていたら上書きせず保存を止める検知を入れたが、これは事故を防ぐ安全装置であり、マージや同時編集は引き続き非対応（4.2節の実装状況（Issue #175）参照）。検知から書き込み完了までの短い隙間の競合は残る。
- 真のマルチデバイス同期（差分マージ・競合解決ロジックを備えたもの）は将来検討課題とする。5章で触れた`updated_at`カラムの付与は、その際の拡張を見据えたものである。
- ブラウザの「閲覧データを削除」操作やプライベートブラウジングの終了時クリアにより、IndexedDB保存分のデータは完全に失われうる。`navigator.storage.persist()`によるストレージ永続化リクエストと`navigator.storage.estimate()`によるクォータ表示をMVPに含める。

  **実装状況（Issue #27）**: `navigator.storage.persist()`を呼び出す`requestStoragePersistence()`（`src/infrastructure/storage/requestStoragePersistence.ts`、`Promise<boolean>`で許可/拒否を返す）と、`navigator.storage.estimate()`を呼び出す`getStorageEstimate()`（同ディレクトリの`getStorageEstimate.ts`、`Promise<{ usage, quota } | null>`。仕様上省略されうる`usage`/`quota`は0にフォールバック）を実装済み。両APIはメインスレッド・Web Worker双方から利用できるグローバルAPIであり、sql.jsのDB状態や`StorageAdapter`の選択に一切依存しないため、既存の`RepositoryRegistry`によるWeb Worker RPCパターンには乗せず、独立したモジュールとして実装した。`navigator.storage`非対応環境では機能検出によりそれぞれ`false`/`null`を返す（`persist()`/`estimate()`自体は呼ばない）。`persist()`の許可/拒否はブラウザのヒューリスティック依存でPlaywrightでの拒否パス再現が困難なため、E2E（`e2e/storage-persistence.spec.ts`、10章参照）では戻り値の型のみを確認し、拒否分岐の検証はVitestのモックテストに委ねた。これらをアプリの起動シーケンスに組み込みUIへ結果を表示する統合部分（`src/App.tsx`）は、UI自体がまだVite雛形のままで統合ポイントが未実装のため、将来のUI実装Issueのスコープとして残る。

- マルチタブでの同時利用時の挙動（特にIndexedDBStorageAdapter使用時の書き込み競合）は個別に検討する。
- 暗号化は現時点で非対応。IndexedDB/ファイルシステムはOSのディスク暗号化に依存するのみで、ブラウザ自体はデータを暗号化しない。共有PCでの利用リスクがあるため、将来的にパスフレーズによるアプリロック機能を検討課題とする。

## 10. テスト戦略

本プロジェクトの開発方針（実装は必ずテストから書く。red→green→refactor、テストファイルにはファイル/関数レベルのドキュメントを必ず書く）を全レイヤーに適用する。

| レイヤー                                                       | テスト内容                                                          | ツール               |
| ---------------------------------------------------------- | -------------------------------------------------------------- | ----------------- |
| ドメインロジック（集計・カテゴリ分類・予算計算等）                                  | 純粋なTypeScript関数としてのユニットテスト（多数）                                 | Vitest            |
| DBアクセス層（Repository実装）                                      | sql.jsがNode上で動作するため、そのまま統合テストとして記述                             | Vitest            |
| UIコンポーネント（DOM描画を伴うもの）                                       | react-i18next等を経由した表示内容の検証                                     | Vitest + `@testing-library/react`。既存の`vitest.config.ts`は`environment: 'node'`のまま変更せず（sql.js関連の既存テストへの影響を避けるため）、DOM描画が必要なテストファイルの先頭に`// @vitest-environment jsdom`を付与しファイル単位でjsdom環境に切り替える（Issue #29） |
| Service Worker / マニフェスト / インストール可能性 / Web Worker起動・RPC / File System Access連携 / Storage永続化・クォータ | 少数だが重要なフロー（入力→リロード→データ確認、オフライン起動、エクスポート/インポート往復（設定画面からの書き出し→変更→読み込み→再読み込み後の復元とお知らせ、読み込めないファイルの拒否は`e2e/settings-backup.spec.ts`）、サイドナビ「設定」の見切れ防止（`e2e/side-nav.spec.ts`）、フォルダ選択保存の往復、設定画面からのフォルダ保存への切り替え・ブラウザ内への復帰・既存ファイルを開く/不正ファイルの拒否・権限が戻ったときの再接続画面・2つ目のタブの読み取り専用・非対応環境の無効化・同期フォルダの注意書きの表示とファイルが外部で更新された後の保存停止・警告・開き直しでの復帰（計画Issue #175。別端末の同期クライアントによる置き換えは、内容はそのままで更新日時だけ進めて再現する）（`e2e/folder-storage.spec.ts`。`showDirectoryPicker`はOPFSのハンドルを返す偽物に差し替え、権限の「確認が必要」への戻りはメインスレッドの`queryPermission`をlocalStorageの印で差し替えて再現する）、Worker起動・RPC疎通・ドメインエラーのinstanceof伝播・Worker初期化失敗時の挙動、ストレージ永続化リクエスト/クォータ取得がWeb Worker/RPC層に依存せず単独で呼び出せることの確認、更新確認バナー/iOS誘導ポップアップの表示分岐・永続化・フォーカス制御・両者の重なり順）のみ | Playwright（実ブラウザ）。Service Workerが本番ビルドでのみ生成されるためのオフライン起動・更新確認バナー等（`*.pwa.spec.ts`）は、ビルド済み`dist/`をpreviewサーバーで配信する専用の`playwright.pwa.config.ts`で実行し、devサーバー対象の既存e2e（`playwright.config.ts`）とは棲み分ける（Issue #28） |

## 11. セキュリティ・プライバシー方針

- サーバーが存在しないためWAF等の防御層はなく、XSSは即座に全データ漏洩に直結する。CSP（`script-src 'self'`、インラインスクリプト禁止、`dangerouslySetInnerHTML`原則禁止）を最初から厳格に設定する。
- クライアントのみで完結するアプリでは、悪意あるnpm依存関係が直接ユーザーの家計データを外部送信できてしまうため、サプライチェーンリスクが相対的に主要な脅威となる。`npm audit`の定期実行、lockfileの固定、依存追加時のレビューを方針とする。
- **利用者操作起点の外部リンクの例外**: 「アプリは外部サーバーと通信しない」原則は、アプリ自身の通信(fetch・XHR・WebSocket・先読み等)を指す。利用者がリンクを押したときだけ、ブラウザが別タブで外部サイトを開くのは、アプリの通信ではないので原則と矛盾しない。この種のリンクは、`target="_blank"`と`rel="noopener noreferrer"`を付け(アプリのURLをRefererに残さない)、自動では開かず、先読みもしない。CSPの`default-src 'self'`はナビゲーションを制限しないため変更は不要。ただし、リンクの検索語や宛先に家計データ(摘要の氏名等)が入るため、押したときだけ送られることが利用者に分かる画面にする。最初の適用は明細取込画面の摘要のウェブ検索(計画Issue #283、`docs/decisions/2026-11-25-01.md`の2026-11-25の判断)。その後、公開前の見直し(計画Issue #334 項目4)で、このリンクは`<button>`に改め、初回だけGoogleへ送る旨の確認ダイアログを出して同意を`localStorage`(`localbudget:web-search-confirmed`。バックアップ対象外)に記録する方式にした(`docs/decisions/2026-12-01-01.md`)。プライバシー・免責・バックアップ・ライセンスは、アプリ内の「このアプリについて」画面(`/about`。入口は設定画面の末尾とウェルカム画面。`areas.ts`の`settings`の`prefixes`に含める)に載せる。
- 暗号化については「9. 既知の制約・将来課題」を参照。MVPでは非対応。

**実装状況（Issue #30）**: `index.html`に`Content-Security-Policy`のmetaタグ（`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; base-uri 'self'`）を追加した。ホスティング先が未定でHTTPヘッダーでのCSP配信ができないため、metaタグを採用している（将来ホスティング先が確定しHTTPヘッダーでの配信に切り替え可能になった場合、`frame-ancestors`等metaタグでは指定できないディレクティブの追加も含めて再検討する）。`script-src`には`'wasm-unsafe-eval'`を含める必要があった。sql.js（SQLite WASM）の`WebAssembly.instantiate`は`script-src 'self'`のみでは`CompileError`でAbortすることを実機検証で確認しており、任意JS文字列の実行を許す`'unsafe-eval'`とは異なりWASM実行のみを許可する`'wasm-unsafe-eval'`であればXSS対策としての厳格さ（任意コード注入の禁止）を損なわずに済む（詳細は`docs/guides/knowledge.md`）。Vite dev serverはCSSモジュールのHMRのため`<style>`タグをJSから動的に注入し、`style-src`未指定によるCSP違反がdev server実行時のみ発生する（本番ビルドでは発生しない）ため、`vite.config.ts`に`command === 'serve'`時のみ`style-src 'self' 'unsafe-inline'`を緩和する`relaxCspForDevServer`プラグインを追加した（詳細は`docs/guides/knowledge.md`・`docs/decisions/2026-08-03-12.md`）。`dangerouslySetInnerHTML`原則禁止は`.oxlintrc.json`に`react/no-danger`・`react/no-danger-with-children`を`error`として追加し、lintで機械的に強制するようにした。動作検証はCSP metaタグの内容検証と、sql.js（WASM）を使ったWorker RPCがCSP制約下でCSP違反を出さずに動作することの両方をPlaywright（実ブラウザ）で行う（`e2e/csp.spec.ts`）。サプライチェーンリスク対策として、GitHub Actionsに`lint-and-typecheck`・`test`・`e2e`・`audit`（`npm audit --audit-level=high`）の4jobからなるCI（`.github/workflows/ci.yml`、push main・pull_requestトリガー）と、依存関係に変更が無い期間も新規脆弱性を検出するための週次スケジュール実行（`.github/workflows/scheduled-audit.yml`、毎週月曜0:00 UTC + `workflow_dispatch`）を追加した。依存関係の管理方針（lockfileの固定・依存追加時のレビュー観点・`npm audit`の自動実行）は`CONTRIBUTING.md`に明文化した。

**実装状況（計画Issue #334 項目2、HTTPヘッダー配信）**: ホスティングはCloudflare Pagesに確定した（GitHub Pagesは任意ヘッダーを付けられず`frame-ancestors`が使えないため候補から外した）。CSPの配信は、上記のmetaのみの方式から、HTTPヘッダーを主・metaを予備（開発サーバー・previewなどヘッダーが無い環境）に改めた（`docs/decisions/2026-11-30-09.md`、2026-08-03-11を一部置き換える）。
- **1つの定数から生成**: CSPは`scripts/security-headers/securityHeaders.mjs`の定数だけが持つ。Viteプラグイン`securityHeadersPlugin`が、`index.html`のmetaの目印`__CSP__`を開発サーバー・ビルドで差し込み、ビルド成果物に`_headers`を出す。metaで効かない`frame-ancestors 'none'`はヘッダーにだけ足し、`form-action 'self'`は両方に入れる。`relaxCspForDevServer`は後に動き、開発時だけ`style-src 'unsafe-inline'`を足すのは従来どおり。
- **付けるヘッダー（全ページ）**: CSP・`X-Content-Type-Options: nosniff`・`X-Frame-Options: DENY`・`Referrer-Policy: no-referrer`・`Strict-Transport-Security: max-age=31536000`・`Cross-Origin-Opener-Policy: same-origin`・`Permissions-Policy`（camera・microphone・geolocation・payment・usb・serial・bluetoothを閉じる）。CORP・COEPは不要な破損リスクがあるので付けない。
- **HSTS**: `max-age`（1年）のみ。`includeSubDomains`・`preload`は、独自ドメイン確定前は取り消しにくいので付けない。
- **キャッシュ方針**: `/assets/*`は`public, max-age=31536000, immutable`。`/`・`/index.html`・`/sw.js`・`/manifest.webmanifest`は`no-cache`（7章。PWAの更新を妨げないため）。
- **本番ビルドのアセット**: `build.assetsInlineLimit: 0`。小さいアセット（日本語フォントのサブセット64件）が`data:`でインライン化されると、`data:`を許さないCSPでブロックされるため、CSPを緩めずファイルとして出す。woff2は`globPatterns`の対象でprecacheされるが、旧形式のwoffは対象外（`docs/guides/knowledge.md`）。
- **検証**: `e2e/csp.spec.ts`（新方式に改訂）と`e2e/security-headers.pwa.spec.ts`（`dist/_headers`・`dist/index.html`の内容と、`/*`のヘッダーを全応答に付けて起動してもCSP違反なくDB（sql.js・Worker）が起動すること）。デプロイ後は`npm run check:headers -- <URL>`（`scripts/check-headers.mjs`）で公開URLの応答ヘッダーを検査する（ネットワークに接続するためCIには含めない）。Cloudflare Pages上の実際の配信は未確認で、デプロイ後に確認する。手順は`docs/guides/deploy-cloudflare-pages.md`。

## 12. 起票方式（外部明細取込・マニュアル起票）

起票（仕訳の入力）は次の2系統を想定する。

- **外部明細取込（メイン）**: 金融機関・カード会社のマイページからダウンロードしたCSVファイルを取り込む。
- **マニュアル起票**: ユーザーが手入力で仕訳を作成する。

### 設計方針

- CSVは金融機関・カード会社ごとに列構成（日付・摘要・金額・残高等の並びや表記）が異なる。この差異を吸収するため、MVPから汎用的なマッピング設定基盤（列対応を宣言的なデータとして登録・選択できる仕組み）を導入する。当初はパーサーを金融機関ごとにハードコードする案も検討したが、Local-first・OSSという前提（[1章](#1-目的とスコープ)）では、対応金融機関を増やす作業がコードを書けるコントリビューターに限られてしまい、裾野が狭くなる。列対応・日付形式・金額の符号規則等を宣言的なデータとして表現できれば、コードを書かずに新しい金融機関へ対応でき、コントリビューションのハードルが下がる。データ駆動のマッピング定義の詳細（フィールド定義・DDL）は`docs/domain/statement-import.md`で定義する。CSVのパース自体（生テキストを行×列に分解する処理）と、行×列データをドメインのレコードへ変換するマッピング処理は分離し、将来CSV以外の表形式（TSV・Excel等）に対応する際もマッピングの仕組みを再利用できるようにしておく。PDF・API連携のような表形式でない入力への対応は本設計のスコープ外とし、将来必要になった時点で別途検討する。
- 複式簿記のドメイン上、CSVの1行（多くは「入出金明細の片側」）はそのままでは仕訳として不完全である。取り込んだCSVレコードは自動的にDBへ直接書き込むのではなく、**「インポートプレビュー／仕訳レビュー画面」を経由してから確定する**フローとする。レビュー画面では、相手勘定科目（例: 普通預金と食費）の推定・確認・修正をユーザーが行えるようにする。なお、取引後残高の基準点に対する帳簿のずれは、確定後に自動調整仕訳として導出して入れる(レビューで差異を確定させる必要はない。計画Issue #205で、「差異を検出してもシステムは自動で調整仕訳を作らない」とした以前の方針を撤回した。理由は`docs/decisions/2026-11-15-03.md`、仕組みは`docs/domain/reconciliation.md` 1.5・1.6を参照)。自動推定ロジック（過去の仕訳履歴からのカテゴリ推測等）の詳細は将来のドメイン設計課題とし、本ドキュメントでは「インポートは即時確定ではなくレビューを挟む」という設計方針のみを定める。
- CSVパース処理はファイルサイズが小さいため、まずはメインスレッドで実行する方針とする。パフォーマンス上の問題が出た場合はWeb Workerへ移す。
- マニュアル起票・外部明細取込いずれの経路でも、最終的にRepository層（5章）の`JournalEntryRepository`を通じて同一のドメインルール（貸借バランス検証等、詳細は`docs/domain/journal.md`）を適用する。入力経路によってドメインの整合性ルールが分岐しないようにする。

**実装状況（Issue #76）**: CSV取込アップロード画面（`StatementImportUploadScreen`）・レビュー一覧画面（`StatementImportReviewScreen`、いずれも`src/components/statement-import/`）を実装した。上記方針の通りCSVパース処理（`readCsv`）はメインスレッド（React UI層）で実行し、Worker越しのRepository呼び出し（対象科目一覧・マッピング定義候補・既存突合レコードの取得）を先に完了させてから同期的にパース・マッピング変換・重複防止判定（`buildStatementImportReview`、`docs/domain/statement-import.md` 1.5〜1.6）まで行う。対象科目のマッピング定義候補は1件のみの場合に限り自動選択し、複数ある場合（楽天カードの確定/速報明細等）はユーザーが`label`で明示的に選ぶ（同1.5手順1）。この「マッピング定義選択→CSVファイル選択」という順序自体はIssue #78でCSV先選択フローに変更されている（候補の絞り込み方式・自動選択/複数選択の考え方は維持、詳細は下記「実装状況（Issue #78）」参照。本パラグラフはIssue #76時点の記述として残す）。相手勘定科目の候補は、マニュアル起票用の`isManualEntryEligibleAccount`（計画Issue #145以降は無効化した科目だけを除外する。それ以前は`is_reconcilable = true`科目も除外していた）とは別の専用の`isStatementImportCounterAccountEligible`を新設して判定する。`docs/domain/reconciliation.md` 1.2の直接記帳制限ホワイトリストは`source_type = 'external_import'`を許可しているため、CSV取込由来の仕訳では口座間振替のように`is_reconcilable = true`科目同士を相手科目として選べる必要があり、マニュアル起票と同じ制約をそのまま流用すると選択できなくなる不具合になる（詳細は`docs/decisions/2026-08-11-07.md`・`docs/guides/patterns.md`参照）。本Issueのスコープは「アップロード〜レビュー一覧表示」までであり、レビュー確定操作（`JournalEntryRepository`への永続化）自体は後続Issueのスコープとして未実装（画面に確定ボタンは無い）。あわせて、`docs/domain/statement-import.md` 2.3節が想定するOSS同梱の組み込みマッピング定義（楽天カード・楽天銀行・PayPayカード）をWorker起動時に投入する仕組み（`seedBuiltInMappingDefinitions`）も本Issueで先行実装した（マッピング定義作成UI自体が未実装で実機検証ができないための前倒し、詳細は`docs/decisions/2026-08-11-09.md`）。

**実装状況（Issue #77）**: 上記レビュー一覧画面に、取引先推定・相手勘定科目サジェストの初期表示（`estimateCounterparty`・`suggestCounterpartyAccount`の結果をレコードの初期値として表示、`docs/domain/statement-import.md` 1.5手順4〜5、`docs/domain/counterparties.md` 1.3〜1.4）、取引先が特定できない同一摘要レコードをまとめて割り当てるインラインバナー（`groupUnresolvedRecordsByDescription`、モーダル不使用、同1.5手順6）、レビュー確定操作（「確定する」ボタン、`buildConfirmedJournalEntryInput`→`JournalEntryRepository.create`、同1.5手順7）を追加し、Issue #76時点で未実装だった永続化を完了させた。確定操作は1件が失敗しても処理を止めない継続処理方式を採り、成功/失敗件数をまとめて表示する。似た取引（旧称: 確定版候補。`docs/domain/statement-import.md` 1.6）は、「置き換える」を選んだ行だけ、選んだ旧仕訳を1件削除してから新規作成する（既定は旧仕訳を残して追加）。相手勘定科目に非PL科目（資産・負債）を選ぶと取引先欄が非表示・値もクリアされる整合性ガード（`resolveEligibleCounterpartyId`、`journal.sql`のDDLトリガー制約への対応）は、初期表示計算・取引先セレクト・相手科目セレクト・一括割当て適用の4経路すべてに共通適用する（一部経路のみへの実装漏れが2度連続して発生した経緯は`docs/decisions/2026-08-12-01.md`・`docs/guides/patterns.md`参照）。取引先セレクトからは`CounterpartyQuickAddSelect`により新規取引先をその場で作成できる（名前のみの最小実装、詳細は`docs/decisions/2026-08-12-03.md`）。プロジェクト・世帯メンバーの確認・修正UIもあわせて実装した。

**実装状況（Issue #78）**: `StatementImportUploadScreen`のCSVアップロードフローを、対象科目選択後にマッピング定義を選んでからCSVファイルを選ぶ順序から、対象科目選択後にCSVファイルを直接選ぶ順序（CSV先選択）に変更した。「取り込む」操作時に、対象科目で使える全マッピング定義候補それぞれへ実際に読み取り→変換（`resolveMappingDefinitionCandidates`という新設の純粋ドメイン関数、`src/domain/statement-import/`）を試行し、エラーなく成功した候補だけに絞り込む（`docs/domain/statement-import.md` 1.4・1.5手順1）。成功した候補が1件のみなら自動的にその定義を使い、複数あれば`label`でユーザーに選ばせ、0件なら一致するフォーマットが見つからない旨を表示する（対象科目に紐づく候補自体が0件の場合もこのエラー表示に自然に合流する）。マッピング定義選択UIは、成功候補が複数ある場合にのみ選択肢として表示される形に変わった（候補が1件以下の場合は表示しない）。evaluatorのレビュー（Attempt 1）で、複数候補から選んで確定する経路にのみ`setSubmitting(true)`の呼び出しが実装されておらず、既存突合レコード取得（`findByAccount`）の完了を待つ間ボタンが有効なままで連打による二重送信が起こりうる不具合が指摘され、Attempt 2で両経路とも分岐前に同期的に`setSubmitting(true)`するよう修正した（詳細は`docs/decisions/2026-08-12-09.md`・`docs/guides/patterns.md`参照）。

**実装状況（Issue #151）**: `StatementImportUploadScreen`・`StatementImportReviewScreen`を、CSVを選ぶと同じ画面に1件1行で並べる`StatementImportScreen`に統合した(取込先は、実パースで決まった定義に紐づく科目を初期値にして変更でき、一致する定義が無いときは画面内のダイアログで定義を作れる)（`/journal/create/import`、旧`/review`はリダイレクト）。取引先推定・相手勘定科目サジェスト・重複防止・確定版候補・残高照合は従来どおり、選んだ行への一括設定（対象外の件数を表示）、行ごとのパターン登録、相手科目・取引先・プロジェクトのその場での新規追加（共通部品`TreeSelect`の`onCreate`）、確定後に続けて次のCSVを取り込む流れを加えた。マッピング定義の編集はマスタの「明細マッピング」タブ（`MappingMasterTab`、`/master/mappings`）で行い、プレビューは取込と同じ変換（`mapRowToImportedRecord`）を使う。

## 13. 国際化（i18n）方針

多言語化を見据え、当初から日本語をベースとしつつ後から言語追加できる構成とする。

- **対応言語**: MVPでは日本語のみを実装するが、将来の英語等追加を前提にi18nライブラリ（React標準的な選択肢として`react-i18next`を想定）を最初から導入し、UI文字列をハードコードしない。
- **文字列リソース**: UIコンポーネントに文字列を直書きせず、言語別のリソースファイル（例: `locales/ja/*.json`）に切り出す。
- **通貨・日付・数値のロケール対応**: `Intl.NumberFormat`/`Intl.DateTimeFormat`等のブラウザ標準APIを用いてロケールごとの表示形式を切り替える。ただし**ドメイン層・DB層では金額を表示用にロケール依存の文字列として扱わず、通貨の最小単位（例: 円なら1円単位）の整数値として保持**し、浮動小数点誤差やロケール依存の丸め処理がドメインロジックに混入しないようにする（表示直前にのみフォーマットを適用）。
- 通貨コードはISO 4217に準拠して保持し、将来の多通貨対応（現時点ではスコープ外）の余地を残す。
- ドメイン層（勘定科目名、取引摘要等）に含まれるユーザー入力データ自体の翻訳は行わない（あくまでUIラベル・システムメッセージのi18nが対象）。

> **本方針のスコープ外: 外部明細CSVのヘッダー言語**
> 本章の多言語化方針はUIラベル・システムメッセージが対象であり、[statement-import.md](./domain/statement-import.md)の`inferMappingDefinitionDraft`が使う列マッピングのキーワード辞書（`src/domain/statement-import/columnKeywordDictionary.ts`）は対象外。この辞書は日本語の金融機関CSVのヘッダー文言（「日付」「摘要」「金額」等）に一致するかどうかを判定する、i18nextを介さない別の仕組みであり、現状は日本語キーワードのみをハードコードしている（`inferMappingDefinitionDraft`もこの辞書を直接importする固定の依存で、ロケール・辞書を切り替える引数は無い）。将来、英語圏など日本語以外の金融機関CSVへの対応を本格的に検討する場合は、(1)辞書をロケールごとに分割し`inferMappingDefinitionDraft`に辞書を引数として渡せるようにする、(2)型ベースのフォールバック（日付・数値パターン）がロケールに依存する表記（例: 月日の順序、桁区切り文字）を考慮できているか見直す、の両方が必要になる。詳細な経緯は`docs/decisions/2026-08-03-07.md`「columnKeywordDictionaryはキーワードの配列ではなく階層(tier)の配列として持ち…」以降のIssue #48関連エントリを参照。

**実装状況（Issue #29）**: `react-i18next`/`i18next`を導入し、`src/infrastructure/i18n/i18n.ts`で日本語（`lng: 'ja'`、`fallbackLng: 'ja'`、`defaultNS: 'common'`）を初期化した。既存の`src/infrastructure/{db,pwa,rpc,storage,worker}`という「横断的関心事はinfrastructure配下に置く」慣習に配置を合わせている。リソースファイルは名前空間ごとに分割する方針とし、本Issueでは`src/locales/ja/common.json`のみを先行して用意した。ドメイン別の名前空間（`account.json`等）は、それぞれのUI実装Issue（D1〜D10、#31〜#40）側が着手時に`resources.ja`へ追加する（使われない名前空間を先回りして作らない、詳細は`docs/decisions/2026-08-03-01.md`）。通貨・日付の表示ヘルパーとして`formatCurrency`/`formatDate`（`src/infrastructure/i18n/`）を実装済み。`formatCurrency`は通貨最小単位の整数値とISO 4217通貨コード（＋任意のロケール、既定`ja-JP`）から表示用文字列を生成し、通貨ごとの小数桁数は`Intl.NumberFormat(...).resolvedOptions().maximumFractionDigits`から取得するため自前の桁数テーブルを持たない（詳細は`docs/decisions/2026-08-03-02.md`）。両ヘルパー共通の既定ロケール`DEFAULT_LOCALE = 'ja-JP'`は`locale.ts`に集約している。これらのヘルパーはいずれも`src/domain/`・`src/infrastructure/db/`配下からは呼び出しておらず、表示直前にのみ使う設計を維持している。完了条件の検証には本リポジトリで初めてDOM描画を伴うテスト（`@testing-library/react`、`src/infrastructure/i18n/i18nSample.test.tsx`）を追加した（テスト手法の詳細は10章参照）。

**実装状況(計画Issue #300、明細取込の一括編集バーを仕訳一覧と同じ作りに)**: 一括編集バーの見た目の骨格を共通部品`BulkBarFrame`・`BulkBarField`(`src/components/common/bulk-bar/`)に切り出し、仕訳一覧の`JournalLineBulkBar`をそれに載せ替えた(挙動は変えない)。明細取込の一括設定も同じ部品の2段構成・6項目(相手科目・プロジェクト・取引先・精算バッチ・世帯メンバー・コメント)にし、項目を「変更しない・外す・この値にする」で持つ純粋関数の`importBulkPickModel.ts`(選べる項目を決める`importBulkRules`、選べなくなった項目を戻す`sanitizeImportBulkPick`、既存の`applyBulkSetting`を順に通す`applyImportBulkPick`)を加えた。項目を選んだだけでは行に反映されず「N行に適用」で確定する。固定領域の高さは`--bulk-bar-h`(124px、幅900px以下は204px)に固定し、画面側CSSの`--sticky-bulk-h`が同じ値から決める(Issue #266の「1行・60px」から変更。取込側は60px→124px)。判断は`docs/decisions/2026-11-28-02.md` 2026-11-28(計画Issue #300)を参照。

**実装状況(計画Issue #302、列見出しでの並び替えの共通化)**: 明細取込の列見出しでの並び替え(Issue #231 フェーズ2)を、画面に依存しない共通モデル`common/table-sort/tableSort.ts`と見出しセル`SortableHeaderCell`に一般化し、明細取込・仕訳一覧の明細行単位の表・割勘の候補表の3画面が同じ操作と見た目で使う。並び替えの値の取り方は、明細取込が`importRowSort.ts`、仕訳一覧と割勘が`journal-entry/journalEntrySort.ts`に持つ(状態は各画面が持ち、表の部品は渡された順に出すだけ)。判断は`docs/decisions/2026-11-28-03.md` 2026-11-28(計画Issue #302)を参照。

**実装状況(計画Issue #387、仕訳の下書きでの精算バッチの保持)**: 下書き明細(`journal_entry_draft_lines`)に`settlement_batch_id`を足し(スキーマv19、`ON DELETE SET NULL`、冪等な差分)、下書きの保存・再開・確定でバッチを保つ。保存時は検証せず、確定時に検証する。クローズ済みのバッチは`SettlementBatchClosedError`、組に属さない世帯メンバーの明細は`SettlementBatchMemberMismatchError`で止め(どちらも`domainErrorRegistry`に登録)、下書きは残して`JournalScreen`に専用の文言を出す。判断は`docs/decisions/2026-12-14-03.md`を参照。

**実装状況(計画Issue #410、割勘の下書き)**: 割勘の入力スナップショット(JSON)を専用の表`expense_split_snapshots`(スキーマv21、`docs/schema/journal.sql`)に持つ。`origin`は`recorded`(割勘仕訳の作成と同じトランザクションで`SqlJsJournalEntryRepository.create`が書く。仕訳の削除で連鎖して消える)・`manual`(割勘タブの「一時保存」)・`cancelled`(履歴タブの取り消しで「下書きに戻す」)で、下書きのRepository(`ExpenseSplitDraftRepository`、実装`SqlJsExpenseSplitDraftRepository`、レジストリのキー`expenseSplitDraft`)は`manual`・`cancelled`を扱い、取り消しでは仕訳を削除する前にスナップショットを下書きへ昇格する。書き込みは操作履歴に残さない(表を`OperationHistory`のトリガーの対象外(`UNTRACKED_TABLES`)にし、Repositoryも`untrackedByHistory`で包む)。画面は、4つ目のタブ「下書き」(`SplitDraftsTab`)・割勘タブの「一時保存」と再開(`SplitTab`の`resumeDraft`。検証と復元は純粋関数`restoreExpenseSplitSnapshot`)・外した行のダイアログ(`DroppedLinesDialog`。共通の`EntryRowsTable`の`actions`に`showLabel`・`width`を足して「理由」の列を出す)・履歴タブの取り消しの確認(共通の`ConfirmDialog`の3択、実行中は`busy`)。判断は`docs/decisions/2026-12-16-06.md`、ドメインは`docs/domain/expense-splitting.md` 1.8を参照。

**実装状況(計画Issue #391、仕訳の詳細ダイアログからの移動)**: 仕訳の詳細`EntryDetailDialog`に任意の`onNavigate`を足し、渡した画面だけ「この仕訳に移動」を出す(ダイアログはルーターに依存しない)。分析・予算・割勘・精算・履歴は`onOpenJournalEntry`を受け、`AppRoutes`が`/journal/entries/:id`への`navigate`を渡す。仕訳画面の関連仕訳ダイアログだけは、同じ画面内で右パネルをその仕訳に切り替える(未保存の変更は`guarded`で先に聞く)。仕訳を指定して開いた(`initialEntryId`あり)訪問は、保存済みの表示方式にかかわらず仕訳単位で開き、`localStorage`の保存値は書き換えない。判断は`docs/decisions/2026-12-14-06.md`を参照。

**実装状況(計画Issue #417、取込の証憑)**: 明細取込の確定で、取込バッチ・原本CSV・取込した明細の3表(スキーマv22、`docs/schema/statement_import.sql`)を仕訳の作成と同じトランザクションで書き、取込後はトリガーで更新・削除を拒む(Repository `StatementImportBatchRepository`、実装`SqlJsStatementImportBatchRepository`、レジストリのキー`statementImportBatch`)。サイドナビに「証憑」領域(`/evidence`・`/evidence/:batchId`、`src/components/evidence/`、閲覧のみ。`areas.ts`の`AreaKey`に`evidence`)を操作履歴の次に足し、仕訳の詳細ダイアログの「取込元」(`EntryImportSourcesContext`)から証憑の詳細へ移れる。別の科目で取込済みの明細と同じCSVの取込済みは`judgeEvidenceLine`などで検知し、「似た取引」は独立したタブにした。判断は`docs/decisions/2026-12-16-07.md`、ドメインは`docs/domain/statement-import.md` 1.10を参照。

**実装状況の更新(計画Issue #421、画面の中のメッセージの共通部品化)**: 画面の中のエラー・注意・案内・成功のメッセージを共通部品`InlineMessage`(`src/components/common/inline-message/`、`variant`はerror/warning/info/success、`display`はblock(枠付きの帯)/inline(文字色だけ)、複合クラスには`inlineMessageClassName`)にまとめ、見た目・色・文字サイズ・余白はトークン経由(`--color-danger-line`を`src/design/tokens.css`に追加)で`InlineMessage.css`だけが持つ。明細取込の`import-error`・`import-notice`と、それを借用していた`KeywordList`・`CounterpartySettingsPopup`・`MappingCreateDialog`に加え、`QuickCreateDialog`の保存失敗の文も置き換えた。画面・タブ切り替え時の「読み込み中」は`LoadingText`(`src/components/common/loading-text/`)にした(各画面・タブ、割勘・精算画面、起動時の`OnboardingGate`・`StorageGate`・`DbClientProvider`)。tsxのclassNameで使うクラスがどのCSSにも未定義でないことは`src/design/undefinedClasses.ts`と`undefinedClasses.test.ts`が検査し、定義の要らない15クラスは理由付きの許容リスト`UNDEFINED_CLASS_ALLOWLIST`に記録する(許容リストにない違反・解消済みの項目・理由が空の項目は失敗)。新しいUIでメッセージ・読み込み中を出すときはこれらの共通部品を使い、画面CSSのクラスを他の画面から借用しない。マスタ・設定など他画面のメッセージ(`master-error`・`master-hint`など)の置き換えは後続Issueで行う。判断は`docs/decisions/2026-12-16-08.md`を参照。
**実装状況の更新(計画Issue #414、デザイン統一の基盤)**: `src/design/tokens.css`に余白のスケール`--space-2/4/6/8/10/12/16/20/24/32`・角丸`--radius-xl`(10px)・`--radius-pill`・文字サイズ`--font-size-2xs`(11px)・`--font-size-lg`(16px)を足した(既存画面の見た目は変えていない)。CSSの色・余白(padding・margin・gap)・角丸・文字サイズの生値と、旧トークン(`index.css`の紫系の変数)・どこにも定義が無い変数の使用は、`src/design/rawValues.ts`と`rawValues.test.ts`が検出する。既存の違反は`src/design/rawValueBaseline.json`にファイル・種類・値・件数・理由(migrate/review/intentional)で記録し、増えても減っても失敗する(再生成は`UPDATE_RAW_VALUE_BASELINE=1`を付けて同テストだけを実行)。新しいUIを書くときは、色・余白・角丸・文字サイズを`tokens.css`のトークンで書き、文言は`docs/decisions/2026-12-16-09.md`の用語集に従う。画面の置き換え(生値のトークン化と文言の統一)は、領域ごとの後続Issueで行う。判断は`docs/decisions/2026-12-16-09.md`を参照。
**実装状況の更新(計画Issue #427、共通部品と全体の枠のデザイン統一)**: `src/components/common/`・`src/components/layout/`の色・余白・角丸・文字サイズの生値をトークンに置き換え、許容リスト(`rawValueBaseline.json`)の該当項目を、理由つきの意図的な例外27件(`INTENTIONAL_EXCEPTIONS`)だけにした。トークンに`--color-on-accent`・`--color-overlay`・`--color-star`・`--shadow-thumb`/`-tooltip`/`-segment`/`-header`を足した。ボタンは、ダイアログが高さ36px・左右16px、一括操作・ページ送り・列幅の初期化が高さ30px・左右12px・13pxの2種類にそろった。スケール外の14pxは12px(間隔)か16px(左右の余白)、18pxは16pxに寄せた。後続の領域別Issue(#428〜#434)はこの寄せ方に従う。`rawValues.test.ts`は、適用済みの領域(`appliedDirs`)の許容リストに値の判断待ち(review)が残らないことも検査する。判断は`docs/decisions/2026-12-18-02.md`を参照。

**実装状況の更新(計画Issue #428、旧テーマの撤去と更新・インストール案内のトークン化)**: `src/index.css` から旧テーマ(紫系の変数・暗いテーマ・hero 用の h1・code の装飾)を撤去し、土台をトークン参照にした(アプリは明るい配色のみ、`color-scheme: light`)。更新バナーはサイドナビと同配色(`--color-nav-*`)と「小」ボタン、iOS の案内は標準のダイアログ仕様・`--color-overlay`・`--radius-lg` に載せ替え、本文は 14px にした。許容リストの 3 ファイル分を解消し、`appliedDirs` に加えた。後続の領域別Issue(#429〜#434)は自領域のディレクトリを `appliedDirs` に加える。判断は`docs/decisions/2026-12-19-01.md`を参照。

**実装状況の更新(計画Issue #429、仕訳の領域のデザイン統一)**: 仕訳の領域(`src/components/journal-entry/`・`journal-template/`)の CSS をトークンに置き換えた(migrate 128件・review 32件を解消)。ボタンの左右14pxは標準16px・明細表の小ボタン12px、危険色の代替値は外し、`#fbeaea` は `--color-danger-soft`、暗幕は `--color-overlay` にした。位置合わせなど15件は理由つきで `INTENTIONAL_EXCEPTIONS` に加え、`appliedDirs` に加えた。判断は`docs/decisions/2026-12-19-02.md`を参照。

**実装状況の更新(計画Issue #430、明細取込・証憑のデザイン統一)**: 明細取込(`src/components/statement-import/`)と証憑(`evidence/`)の CSS をトークンに置き換えた(migrate 128件・review 29件を解消)。ボタンの左右14pxは16px、大きいボタンの28pxは32px、空状態の上下28pxは24px、パネルの間隔14pxは12pxにし、警告・アクセントの淡色と暗幕はトークンにした。位置合わせなど11件は理由つきで `INTENTIONAL_EXCEPTIONS` に加え、`appliedDirs` に加えた。追加ボタンの文言5件は「新規追加」から「追加」にした。判断は`docs/decisions/2026-12-19-03.md`を参照。

**実装状況の更新(計画Issue #439、絞り込みの選択欄で無効な項目も出す)**: 共通部品`TreeSelect`に`showInactive`を足し、絞り込み系の選択欄(仕訳・割勘・精算・関連仕訳の絞り込み、分析の条件バー、明細取込の絞り込み)だけが、無効な科目・取引先・プロジェクト・世帯メンバーも検索に出す。無効の行は薄い文字と「(無効)」で示し、クローズ済みの精算バッチは既存の「Close」の印に統一した。入力の選択欄は従来どおり、無効な項目を(選択中のものを除いて)出さない。判断は`docs/decisions/2026-12-19-04.md`を参照。

**実装状況の更新(計画Issue #431、割勘・精算のデザイン統一)**: 割勘・精算(`src/components/settlement/`)の CSS をトークンに置き換えた(migrate 129件・review 41件を解消)。ボタンの左右14pxは16px、要素・列の間隔14pxは12px、サイドの枠・起票ダイアログの18pxは16px、合計欄の列の間隔28pxは24pxにし、暗幕・丸いバッジもトークンにした。未定義だった `--color-surface-muted` 系は既存トークン(`--color-field-subtle`・`--color-bg`・`--color-surface`)に置き換え、グループ行の灰色が緑がかった色味に変わった。位置合わせなど11件は理由つきで `INTENTIONAL_EXCEPTIONS` に加え、`appliedDirs` に加えた。判断は`docs/decisions/2026-12-19-05.md`を参照。

**実装状況の更新(計画Issue #432、マスタ・設定のデザイン統一)**: `master.css`・`RuleAmountSchedulePanel.css`・`SettingsScreen.css` をトークンに置き換えた(migrate 33件)。ボタンの左右14pxは16px、設定の縦間隔18pxは16px、注意書きの上下14pxは12px、再接続カードの余白28pxは24px・間隔14pxは12pxにし、進捗バーの角丸は `--radius-pill`、danger-soft のフォールバック色は削除した。位置合わせ・行の高さの微調整・再接続見出しの20pxは理由つきの例外にし、`master.json` の「グループを新規追加」は「グループを追加」にした。判断は`docs/decisions/2026-12-19-06.md`を参照。

**実装状況の更新(計画Issue #433、分析・予算・履歴のデザイン統一)**: `AnalysisScreen.css`・`PeriodLinesSwitch.css`・`BudgetScreen.css`・`HistoryScreen.css` をトークンに置き換えた(migrate 29件)。指標カード・予算の保存ボタン・履歴の左右14pxは16px、履歴の間隔14pxは12px、空表示の上下28pxは24px、履歴バッジの文字は `--font-size-2xs`、グループ行の背景は `--color-accent-soft`、入れ子行は `--color-field-subtle`、切替ボタンの影は `--shadow-segment` にし、財務諸表のサブタブのボタンは標準ボタンにそろえた。グラフ・メーター・合計行の系列色、24pxの数値、位置合わせや高さの微調整は理由つきの例外にし、コメントの「新規追加」は「追加」にした。`common.json` の「勘定科目」(お気に入りの見出し)は範囲外で未対応。判断は`docs/decisions/2026-12-19-07.md`を参照。(この「未対応」は誤りで、2026-12-20-01 で訂正した。)

**実装状況の更新(計画Issue #434、オンボーディング・ヘルプ・about のデザイン統一)**: `onboarding.css`・`OnboardingChecklist.css`・`GlossaryScreen.css`・`AboutContent.css` をトークンに置き換え、`appliedDirs` に3領域を追加した。カードの横36pxは32px、間隔22pxは24px、ボタン・パネルの左右14・18pxは16px、プレビューの上下14pxは12px、画面・about の間隔18pxは16px、用語集タブの高さ36pxは `--control-height`、リストのインデント18pxは16pxにした。淡い緑の縁取り `#bcd6cf` と用語表の行の高さ7pxは理由つきの例外にした。これで領域別の適用(#427〜#434)がすべて完了し、アプリ全体の許容リスト89件がすべて intentional になった。文言の変更なし。「勘定科目」は、用語集がヘルプの用語定義とサイドナビ・オンボーディングの見出しに限って認めているため、未対応の項目ではない(#433 の記述の訂正)。判断は`docs/decisions/2026-12-20-01.md`を参照。
