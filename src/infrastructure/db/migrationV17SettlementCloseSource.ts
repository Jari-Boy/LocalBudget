import type { Database } from 'sql.js'
import type { MigrationStep } from './migrations'

const OLD_CHECK_TAIL = `'auto_balance_adjustment'
    )),`

const NEW_CHECK_TAIL = `'auto_balance_adjustment',
      -- 精算で自動で作る仕訳(精算完了のクローズの、相殺・振替・差額の調整。計画Issue #362)。利用者が手で起票した精算の仕訳(manual)と
      -- 区別する。バッチに記録して、再オープンで削除する
      'settlement_close'
    )),`

/**
 * journal_entries の定義の文字列(sqlite_master.sql)で、source_type のCHECKの末尾に settlement_close を足す。
 * 一致する箇所が無いとき(すでに足してある、または想定と違う定義)は、何も変えずに、前者は終わり後者は失敗にする。
 */
function addSettlementCloseToSourceTypeCheck(db: Database): void {
  const found = db.exec("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'journal_entries'")
  const sql = found[0]?.values[0]?.[0]
  if (typeof sql !== 'string') throw new Error('journal_entries の定義が見つからない')
  if (sql.includes("'settlement_close'")) return
  if (!sql.includes(OLD_CHECK_TAIL)) throw new Error('journal_entries の source_type のCHECKが想定と違う')
  db.run("UPDATE sqlite_master SET sql = ? WHERE type = 'table' AND name = 'journal_entries'", [sql.replace(OLD_CHECK_TAIL, NEW_CHECK_TAIL)])
}

/**
 * スキーマ v16 → v17 の差分(仕訳の出どころに、精算で自動で作る仕訳 settlement_close を足す、計画Issue #362)。
 * journal_entries の source_type のCHECKに値を1つ足すだけ(制約をゆるめる変更で、表の形・データは変わらない)なので、
 * 表を作り直さず、SQLiteの手順(https://www.sqlite.org/lang_altertable.html の「Making Other Kinds Of Table Schema Changes」。
 * 制約をゆるめる変更は writable_schema で定義の文字列を書き換えてよい)に従う。journal_entries を参照する表・インデックス・トリガーが
 * 多く、作り直すと取りこぼしやすいため。書き換えたあとは schema_version を上げて、SQLiteに定義を読み直させる。
 *
 * この差分は凍結されたバージョンの記録なので、後から最新のDDL(docs/schema/*.sql)が変わっても書き換えない。
 */
export const MIGRATION_V17_SETTLEMENT_CLOSE_SOURCE: readonly MigrationStep[] = [
  (db) => {
    db.run('PRAGMA writable_schema = ON')
    try {
      addSettlementCloseToSourceTypeCheck(db)
      const version = db.exec('PRAGMA schema_version')[0].values[0][0] as number
      db.run(`PRAGMA schema_version = ${version + 1}`)
    } finally {
      // 失敗しても書き換え可能のまま残さない
      db.run('PRAGMA writable_schema = OFF')
    }
  },
]
