/**
 * セキュリティヘッダー(計画Issue #334 項目2)のビルド成果物のテスト。
 * `npm run build` が作る dist/ に、Cloudflare Pages が読む `_headers` が出ていて、中身が
 * scripts/security-headers/securityHeaders.mjs の定義どおりであること、dist/index.html のmetaに
 * 定数から作ったCSPが差し込まれ(目印が残らず)、本番のCSPが `unsafe-inline` で緩んでいないことを確かめる。
 * `vite preview` は `_headers` を配信しないので、成果物のファイルを直接読むほか、`/*` の指定を
 * 全ての応答へ付けて(page.route)実ブラウザでアプリを起動し、CSP(ヘッダー)・COOP・Permissions-Policy の
 * もとでもCSP違反なくDB(sql.js・Worker)が起動することを確かめる。Cloudflare Pagesの配信そのものは、
 * デプロイ後に scripts/check-headers.mjs で確かめる。
 * ビルド済み成果物を使うため、playwright.pwa.config.ts(build + preview)経由で実行する。
 * 外部依存: ビルド成果物 dist/(ネットワークアクセスなし)。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test, expect } from '@playwright/test'
import { CSP_PLACEHOLDER, buildMetaCsp, renderHeadersFile } from '../scripts/security-headers/securityHeaders.mjs'

const dist = (file: string): string => readFileSync(fileURLToPath(new URL(`../dist/${file}`, import.meta.url)), 'utf-8')

/** dist/_headers の `/*` ブロックのヘッダーを { 名前: 値 } にする */
function allPagesHeaders(): Record<string, string> {
  const block = dist('_headers')
    .split(/\n(?=\S)/)
    .find((b) => b.startsWith('/*'))
  expect(block).toBeDefined()
  return Object.fromEntries(
    (block ?? '')
      .split('\n')
      .slice(1)
      .map((line) => line.trim().split(/:\s(.*)/s))
      .filter(([name]) => name)
      .map(([name, value]) => [name, value]),
  )
}

test.describe('ビルド成果物のセキュリティヘッダー', () => {
  test('dist/_headers が、定義どおりの内容で出力されている', () => {
    expect(dist('_headers')).toBe(renderHeadersFile())
  })

  test('dist/index.html のmetaに、定数から作ったCSPが入り、目印が残っていない(本番はunsafe-inlineで緩めない)', () => {
    const html = dist('index.html')
    const content = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/)?.[1]

    expect(content).toBe(buildMetaCsp())
    expect(html).not.toContain(CSP_PLACEHOLDER)
    expect(content).not.toContain('unsafe-inline')
  })

  test('dist/_headers のCSPに、metaでは効かない frame-ancestors \'none\' がある', () => {
    expect(dist('_headers')).toContain("frame-ancestors 'none'")
  })

  test('_headers の全ページ向けヘッダーを付けても、CSP違反なくアプリとDB(sql.js・Worker)が起動する', async ({ browser, baseURL }) => {
    const headers = allPagesHeaders()
    // Service Workerは応答をキャッシュから返して、ここで付けたヘッダーを素通りするので、使わない
    const context = await browser.newContext({ serviceWorkers: 'block' })
    await context.route(`${baseURL}/**`, async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, headers: { ...response.headers(), ...headers } })
    })
    const page = await context.newPage()
    const violations: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error' && /Content Security Policy|Refused to|Permissions policy/i.test(msg.text())) {
        violations.push(msg.text())
      }
    })

    const response = await page.goto('/')

    expect(response?.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
    // DB(Worker + sql.js WASM)が起動して初めて、初回のウェルカム画面が出る(起動に失敗すると起動エラー画面になる)
    await expect(page.getByRole('button', { name: '初期設定へ進む' })).toBeVisible({ timeout: 30_000 })
    expect(violations).toEqual([])
    // 処理中のルートが終了後にエラーにならないよう、先に外してから閉じる
    await context.unrouteAll({ behavior: 'ignoreErrors' })
    await context.close()
  })
})
