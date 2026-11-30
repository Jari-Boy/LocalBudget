/**
 * CSP(Content Security Policy)設定(計画Issue #30・#334)のテスト。
 * docs/architecture.md 11章の方針(script-src 'self'・インラインスクリプト禁止)が、
 * scripts/security-headers/securityHeaders.mjs の定数から、index.htmlのmetaとして実際に有効化されており、
 * かつsql.js(SQLite WASM)を使ったWorker RPC層(Issue #24)がそのCSP制約下でもCSP違反を出さずに
 * 動作することを検証する。CSPの中身(定数)の検証は、vite.config.tsのrelaxCspForDevServerが
 * dev server実行時だけstyle-src 'unsafe-inline'を足すため、実ブラウザ経由では緩和後の値しか見えず本番の
 * 厳格さを検証できない。そこで、定数そのものと、ビルド前のindex.htmlのソースを直接読んで確かめる。
 * HTTPヘッダー(_headers)の中身はscripts/security-headers/securityHeaders.test.mjsと
 * security-headers.pwa.spec.ts(ビルド成果物)で検証する。
 * 外部依存: Playwright(実ブラウザ、ネットワークアクセスなし、Vite dev serverはlocalhost)。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test, expect } from '@playwright/test'
import { CSP_PLACEHOLDER, buildMetaCsp } from '../scripts/security-headers/securityHeaders.mjs'

test.describe('CSP設定', () => {
  test('index.html(ビルド前ソース)のmetaは、CSPの値を直接持たず、定数から差し込む目印を持つ', () => {
    const indexHtmlPath = fileURLToPath(new URL('../index.html', import.meta.url))
    const html = readFileSync(indexHtmlPath, 'utf-8')
    const match = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/)

    expect(match?.[1]).toBe(CSP_PLACEHOLDER)
  })

  test("metaに差し込まれるCSPは、script-src 'self' を含み、unsafe-inline・unsafe-evalを含まない", () => {
    const content = buildMetaCsp()
    expect(content).toContain("script-src 'self'")
    // 'wasm-unsafe-eval'はsql.js(WASM)実行に必須(下記テストで実機検証)。
    // 任意JS文字列を実行できる'unsafe-eval'とは別物であり、それが含まれないことを確認する。
    expect(content).toContain("'wasm-unsafe-eval'")
    expect(content).not.toContain('unsafe-inline')
    expect(content).not.toContain("'unsafe-eval'")
  })

  test('開発サーバーが配信するHTMLのmetaに、定数から作ったCSPが入っている(目印のまま残らない)', async ({ page }) => {
    await page.goto('/')
    const content = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')

    expect(content).toContain(buildMetaCsp())
    expect(content).not.toContain(CSP_PLACEHOLDER)
  })

  test('CSP設定下でsql.js(WASM)を使ったWorker RPCが違反を出さずに動作する', async ({ page }) => {
    const cspViolations: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error' && /Content Security Policy|Refused to/.test(msg.text())) {
        cspViolations.push(msg.text())
      }
    })

    await page.goto('/')

    const accountName = await page.evaluate(async () => {
      const { createDbClient } = await import('/src/infrastructure/rpc/createDbClient.ts')
      const client = await createDbClient()
      const account = await client.account.create({
        category: 'expense',
        name: 'CSP検証科目',
        isReconcilable: null,
      })
      return (await client.account.findById(account.id))?.name
    })

    expect(accountName).toBe('CSP検証科目')
    expect(cspViolations).toEqual([])
  })
})
