/**
 * デプロイ後の応答ヘッダー検査(checkDeployedHeaders.mjs)のテスト(計画Issue #334 項目2、evaluator指摘)。
 *
 * 検証対象: 公開URLの /・/index.html・/sw.js・/manifest.webmanifest・/assets/配下・存在しないパス(SPAの
 * フォールバック)を取得して定義どおりか調べる処理の、パスの組み立て・/assets/配下の探索・SPAフォールバックの
 * 取り違えの検知(sw.jsの場所にindex.htmlが返る)・取得の失敗の扱い・HTTPSの確認・結果の判定。
 * 外部依存: なし。fetchは引数で差し替えた偽の実装を使い、ネットワークには接続しない。
 */
import { describe, expect, it } from 'vitest'
import { SECURITY_HEADERS } from './securityHeaders.mjs'
import { checkDeployedHeaders } from './checkDeployedHeaders.mjs'

const ASSET = '/assets/index-abc123.js'

/** 偽の応答。headers は大文字小文字を区別せず引ける */
function reply({ status = 200, headers = {}, body = '' } = {}) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]))
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => lower[name.toLowerCase()] ?? null },
    text: async () => body,
  }
}

const HTML = `<html><script type="module" src="${ASSET}"></script></html>`

/** 全て期待どおりに応答するサイト。overrides でパスごとに差し替える */
function site(overrides = {}) {
  const routes = {
    '/': reply({ headers: { ...SECURITY_HEADERS, 'cache-control': 'no-cache', 'content-type': 'text/html' }, body: HTML }),
    '/index.html': reply({ headers: { ...SECURITY_HEADERS, 'cache-control': 'no-cache', 'content-type': 'text/html' }, body: HTML }),
    '/sw.js': reply({ headers: { ...SECURITY_HEADERS, 'cache-control': 'no-cache', 'content-type': 'text/javascript' } }),
    '/manifest.webmanifest': reply({
      headers: { ...SECURITY_HEADERS, 'cache-control': 'no-cache', 'content-type': 'application/manifest+json' },
    }),
    [ASSET]: reply({
      headers: { ...SECURITY_HEADERS, 'cache-control': 'public, max-age=31536000, immutable', 'content-type': 'text/javascript' },
    }),
    // 存在しないパスは、SPAのフォールバックとしてindex.htmlが200で返る
    fallback: reply({ headers: { ...SECURITY_HEADERS, 'cache-control': 'public, max-age=0, must-revalidate', 'content-type': 'text/html' }, body: HTML }),
    ...overrides,
  }
  return async (url) => {
    const path = new URL(url).pathname
    const hit = routes[path] ?? routes.fallback
    if (hit instanceof Error) throw hit
    return hit
  }
}

const run = (fetchImpl, base = 'https://example.pages.dev') => checkDeployedHeaders(base, { fetchImpl })

describe('checkDeployedHeaders', () => {
  it('全てが期待どおりなら ok で、各パスをOKとして出す(存在しないパスのSPAフォールバックも検査する)', async () => {
    const result = await run(site())
    expect(result.ok).toBe(true)
    const text = result.lines.join('\n')
    for (const path of ['/', '/index.html', '/sw.js', '/manifest.webmanifest', ASSET]) {
      expect(text).toContain(`OK   ${path}`)
    }
    expect(text).toMatch(/OK {3}\/__no-such-page__/)
  })

  it('/assets/配下のスクリプトがHTMLから見つからなければ、黙って飛ばさずNGにする', async () => {
    const result = await run(site({ '/': reply({ headers: { ...SECURITY_HEADERS, 'cache-control': 'no-cache', 'content-type': 'text/html' }, body: '<html></html>' }) }))
    expect(result.ok).toBe(false)
    expect(result.lines.join('\n')).toMatch(/NG {3}\/assets\//)
  })

  it('/sw.js の場所にSPAのフォールバック(text/html)が返っていたらNGにする', async () => {
    const asHtml = reply({ headers: { ...SECURITY_HEADERS, 'cache-control': 'no-cache', 'content-type': 'text/html; charset=utf-8' }, body: HTML })
    const result = await run(site({ '/sw.js': asHtml }))
    expect(result.ok).toBe(false)
    expect(result.lines.join('\n')).toContain('NG   /sw.js')
  })

  it('/manifest.webmanifest がHTMLで返っていてもNGにする', async () => {
    const asHtml = reply({ headers: { ...SECURITY_HEADERS, 'cache-control': 'no-cache', 'content-type': 'text/html' }, body: HTML })
    const result = await run(site({ '/manifest.webmanifest': asHtml }))
    expect(result.ok).toBe(false)
  })

  it('存在しないパスのSPAフォールバックにセキュリティヘッダーが無ければNGにする', async () => {
    const result = await run(site({ fallback: reply({ headers: { 'content-type': 'text/html' }, body: HTML }) }))
    expect(result.ok).toBe(false)
    expect(result.lines.join('\n')).toContain('NG   /__no-such-page__')
  })

  it('取得に失敗(接続エラー)したパスはNGにし、スタックトレースで落ちずに他のパスも検査を続ける', async () => {
    const result = await run(site({ '/sw.js': new Error('connect ECONNREFUSED') }))
    expect(result.ok).toBe(false)
    const text = result.lines.join('\n')
    expect(text).toContain('NG   /sw.js')
    expect(text).toContain('ECONNREFUSED')
    expect(text).toContain('OK   /index.html')
  })

  it('HTTPで取得できないパス(404など)はNGにする', async () => {
    const result = await run(site({ '/manifest.webmanifest': reply({ status: 404 }) }))
    expect(result.ok).toBe(false)
    expect(result.lines.join('\n')).toContain('404')
  })

  it('公開URLがHTTPSでなければNGにする(HSTSはHTTPSの応答でだけ有効)', async () => {
    const result = await run(site(), 'http://example.pages.dev')
    expect(result.ok).toBe(false)
    expect(result.lines.join('\n')).toContain('HTTPS')
  })

  it('localhostはHTTPでもよい(wranglerなどでのローカル確認用)', async () => {
    const result = await run(site(), 'http://localhost:8788')
    expect(result.ok).toBe(true)
  })

  it('URLとして解釈できない引数は、例外で知らせる(呼び出し側が使い方を出す)', async () => {
    await expect(run(site(), 'not a url')).rejects.toThrow(/URL/)
  })
})
