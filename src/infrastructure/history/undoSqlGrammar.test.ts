/**
 * undoSqlGrammar(取消用SQLの文法検証)のテスト(計画Issue #334)。
 * 操作履歴の取消用SQLは、取消のときにそのまま実行される。バックアップ(.sqlite)の履歴表は
 * ファイルの作者が自由に書けるため、記録トリガー(OperationHistory)が生成する3つの形
 * (DELETE / UPDATE / INSERT、どれもrowid指定の1行)だけを許し、それ以外(複数文・サブクエリ・
 * 知らない表や列・DDL)は拒否することを確かめる。
 * 外部依存: なし(純粋関数のテスト)。
 */
import { describe, expect, it } from 'vitest'
import { isValidUndoRecord, type KnownTableColumns } from './undoSqlGrammar'

const tables: KnownTableColumns = new Map([
  ['accounts', new Set(['id', 'name', 'memo'])],
  ['journal_lines', new Set(['id', 'amount'])],
])

function check(table: string, op: 'insert' | 'update' | 'delete', sql: string): boolean {
  return isValidUndoRecord({ table, op, sql }, tables)
}

describe('isValidUndoRecord: 記録トリガーが作る正規の形', () => {
  it('rowid指定のDELETE(insertの取消)を受け入れる', () => {
    expect(check('accounts', 'insert', 'DELETE FROM "accounts" WHERE rowid=12')).toBe(true)
  })

  it('全列をquote()した値で戻すUPDATE(updateの取消)を受け入れる', () => {
    const sql = `UPDATE "accounts" SET "id"=3,"name"='食費',"memo"=NULL WHERE rowid=3`
    expect(check('accounts', 'update', sql)).toBe(true)
  })

  it('rowidと全列を指定するINSERT(deleteの取消)を受け入れる', () => {
    const sql = `INSERT INTO "accounts"(rowid,"id","name","memo") VALUES(3,3,'食費',NULL)`
    expect(check('accounts', 'delete', sql)).toBe(true)
  })

  it('quote()が作る値(整数・小数・指数・文字列・BLOB・NULL)をすべて受け入れる', () => {
    const sql = `INSERT INTO "journal_lines"(rowid,"id","amount") VALUES(1,-5,1.5e+20)`
    expect(check('journal_lines', 'delete', sql)).toBe(true)
    const withText = `INSERT INTO "accounts"(rowid,"id","name","memo") VALUES(1,1,'a''b;c',X'00FF')`
    expect(check('accounts', 'delete', withText)).toBe(true)
  })

  it('文字列の中のセミコロンや改行は、文の区切りと見なさない', () => {
    const sql = `UPDATE "accounts" SET "id"=1,"name"='x;DROP TABLE accounts;--
y',"memo"=NULL WHERE rowid=1`
    expect(check('accounts', 'update', sql)).toBe(true)
  })
})

describe('isValidUndoRecord: 細工された取消用SQLを拒否する', () => {
  it('末尾に別の文を足した複数文を拒否する', () => {
    expect(check('accounts', 'insert', 'DELETE FROM "accounts" WHERE rowid=1; DELETE FROM "journal_lines"')).toBe(false)
  })

  it('WHEREがrowid指定でない(全行に効く)ものを拒否する', () => {
    expect(check('accounts', 'insert', 'DELETE FROM "accounts"')).toBe(false)
    expect(check('accounts', 'insert', 'DELETE FROM "accounts" WHERE 1=1')).toBe(false)
    expect(check('accounts', 'insert', 'DELETE FROM "accounts" WHERE rowid=1 OR 1=1')).toBe(false)
  })

  it('値の位置にサブクエリや式を置いたものを拒否する', () => {
    const sql = `UPDATE "accounts" SET "id"=1,"name"=(SELECT name FROM accounts),"memo"=NULL WHERE rowid=1`
    expect(check('accounts', 'update', sql)).toBe(false)
  })

  it('文字列リテラルを閉じて別のSQLを続けるもの(クォートの破れ)を拒否する', () => {
    const sql = `UPDATE "accounts" SET "id"=1,"name"='x' , "memo"=NULL WHERE rowid=1; DROP TABLE accounts;--`
    expect(check('accounts', 'update', sql)).toBe(false)
  })

  it('知らない表(履歴表・内部表・存在しない表)への操作を拒否する', () => {
    expect(check('operation_history', 'insert', 'DELETE FROM "operation_history" WHERE rowid=1')).toBe(false)
    expect(check('sqlite_master', 'insert', 'DELETE FROM "sqlite_master" WHERE rowid=1')).toBe(false)
    expect(check('ghost', 'insert', 'DELETE FROM "ghost" WHERE rowid=1')).toBe(false)
  })

  it('記録の表名(table)とSQLの表名が食い違うものを拒否する', () => {
    expect(check('accounts', 'insert', 'DELETE FROM "journal_lines" WHERE rowid=1')).toBe(false)
  })

  it('記録の種類(op)とSQLの形が食い違うものを拒否する', () => {
    expect(check('accounts', 'update', 'DELETE FROM "accounts" WHERE rowid=1')).toBe(false)
  })

  it('その表に無い列を指すものを拒否する', () => {
    const sql = `INSERT INTO "accounts"(rowid,"id","evil") VALUES(1,1,2)`
    expect(check('accounts', 'delete', sql)).toBe(false)
  })

  it('INSERTの列の数と値の数が合わないものを拒否する', () => {
    expect(check('accounts', 'delete', `INSERT INTO "accounts"(rowid,"id","name") VALUES(1,1)`)).toBe(false)
  })

  it('DDLや、DELETE・UPDATE・INSERT以外の文を拒否する', () => {
    expect(check('accounts', 'insert', 'DROP TABLE "accounts"')).toBe(false)
    expect(check('accounts', 'insert', 'PRAGMA writable_schema=1')).toBe(false)
    expect(check('accounts', 'insert', `ATTACH DATABASE 'x' AS y`)).toBe(false)
  })

  it('空・文字列でないSQLを拒否する', () => {
    expect(check('accounts', 'insert', '')).toBe(false)
    expect(isValidUndoRecord({ table: 'accounts', op: 'insert', sql: 1 as never }, tables)).toBe(false)
  })

  it('行コメントでの打ち切りを拒否する', () => {
    expect(check('accounts', 'insert', 'DELETE FROM "accounts" WHERE rowid=1 --')).toBe(false)
  })
})
