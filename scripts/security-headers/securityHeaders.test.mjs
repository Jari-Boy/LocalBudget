/**
 * セキュリティヘッダーの定義(securityHeaders.mjs)のテスト(計画Issue #334 項目2)。
 *
 * 検証対象: CSP を1つの定数から作る(meta用とHTTPヘッダー用で、metaに載せられる共通のディレクティブが
 * 一致し、frame-ancestors などヘッダー専用のものだけがヘッダーに足される)こと、Cloudflare Pages の
 * `_headers` ファイルの中身(全ページのセキュリティヘッダー・キャッシュの指定)、index.html の meta の
 * 差し込みと `_headers` を成果物へ出すVite プラグイン、デプロイ後の応答ヘッダーを検査する関数。
 * 外部依存: なし。ネットワーク・ファイルシステム・Viteには触れず、純粋関数とプラグインのフックをそのまま呼ぶ。
 */
import { describe, expect, it } from 'vitest'
import {
  CSP_PLACEHOLDER,
  SECURITY_HEADERS,
  buildHeaderCsp,
  buildMetaCsp,
  checkResponseHeaders,
  renderHeadersFile,
  securityHeadersPlugin,
} from './securityHeaders.mjs'

/** `a b; c d` を { a: 'b', c: 'd' } にする */
function parseCsp(csp) {
  return Object.fromEntries(
    csp
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [name, ...values] = part.split(/\s+/)
        return [name, values.join(' ')]
      }),
  )
}

/** 応答ヘッダーを、大文字小文字を区別せず引く関数にする(Headers#get と同じ使い方) */
function getter(headers) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]))
  return (name) => lower[name.toLowerCase()] ?? null
}

describe('CSP の生成', () => {
  it('metaのCSPには、metaで効かないヘッダー専用のframe-ancestorsを含めない', () => {
    expect(parseCsp(buildMetaCsp())).not.toHaveProperty('frame-ancestors')
  })

  it('ヘッダーのCSPは、metaのCSPの全ディレクティブを同じ値で含む', () => {
    const meta = parseCsp(buildMetaCsp())
    const header = parseCsp(buildHeaderCsp())
    for (const [name, value] of Object.entries(meta)) {
      expect(header[name]).toBe(value)
    }
  })

  it("ヘッダーのCSPには frame-ancestors 'none' と form-action 'self' がある(クリックジャッキング・フォーム送信の対策)", () => {
    const header = parseCsp(buildHeaderCsp())
    expect(header['frame-ancestors']).toBe("'none'")
    expect(header['form-action']).toBe("'self'")
  })

  it("script-srcは 'self' と 'wasm-unsafe-eval' だけで、unsafe-inline・unsafe-eval を含まない", () => {
    for (const csp of [buildMetaCsp(), buildHeaderCsp()]) {
      expect(parseCsp(csp)['script-src']).toBe("'self' 'wasm-unsafe-eval'")
      expect(csp).not.toContain('unsafe-inline')
      expect(csp).not.toMatch(/'unsafe-eval'/)
    }
  })

  it("default-src 'self'・object-src 'none'・base-uri 'self' を維持する(計画Issue #30)", () => {
    const meta = parseCsp(buildMetaCsp())
    expect(meta['default-src']).toBe("'self'")
    expect(meta['object-src']).toBe("'none'")
    expect(meta['base-uri']).toBe("'self'")
  })
})

describe('SECURITY_HEADERS', () => {
  it('MIMEの推測の禁止・iframeでの表示の禁止・リファラの非送信を指定する', () => {
    expect(SECURITY_HEADERS['X-Content-Type-Options']).toBe('nosniff')
    expect(SECURITY_HEADERS['X-Frame-Options']).toBe('DENY')
    expect(SECURITY_HEADERS['Referrer-Policy']).toBe('no-referrer')
  })

  it('HSTSは1年で、独自ドメイン確定前に取り消しにくくなるincludeSubDomains・preloadを付けない', () => {
    expect(SECURITY_HEADERS['Strict-Transport-Security']).toBe('max-age=31536000')
  })

  it('COOPをsame-originにし、使わない機能(カメラ・マイク・位置情報)の権限を閉じる', () => {
    expect(SECURITY_HEADERS['Cross-Origin-Opener-Policy']).toBe('same-origin')
    const policy = SECURITY_HEADERS['Permissions-Policy']
    for (const feature of ['camera', 'microphone', 'geolocation']) {
      expect(policy).toContain(`${feature}=()`)
    }
  })

  it('CSPヘッダーの値はbuildHeaderCspと一致する', () => {
    expect(SECURITY_HEADERS['Content-Security-Policy']).toBe(buildHeaderCsp())
  })
})

describe('renderHeadersFile', () => {
  const text = renderHeadersFile()

  it('全ページ(/*)に、全てのセキュリティヘッダーを字下げ2つで並べる', () => {
    const block = text.split(/\n(?=\S)/).find((b) => b.startsWith('/*'))
    expect(block).toBeDefined()
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(block).toContain(`\n  ${name}: ${value}`)
    }
  })

  it('ハッシュ付きの /assets/* は1年のimmutableにする', () => {
    expect(text).toMatch(/\/assets\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/)
  })

  it('PWAの更新に必要な sw.js・index.html・/・manifest はキャッシュしない(no-cache)', () => {
    for (const path of ['/', '/index.html', '/sw.js', '/manifest.webmanifest']) {
      expect(text).toContain(`\n${path}\n  Cache-Control: no-cache`)
    }
  })

  it('/assets/* 以外にimmutableを付けない', () => {
    const immutableBlocks = text.split(/\n(?=\S)/).filter((b) => b.includes('immutable'))
    expect(immutableBlocks).toHaveLength(1)
    expect(immutableBlocks[0].startsWith('/assets/*')).toBe(true)
  })
})

describe('securityHeadersPlugin', () => {
  const plugin = securityHeadersPlugin()

  it('index.htmlのmetaのプレースホルダを、metaのCSPに差し替える', () => {
    const html = `<head><meta http-equiv="Content-Security-Policy" content="${CSP_PLACEHOLDER}" /><title>x</title></head>`
    const out = plugin.transformIndexHtml(html)
    expect(out).toContain(`content="${buildMetaCsp()}"`)
    expect(out).not.toContain(CSP_PLACEHOLDER)
    expect(out).toContain('<title>x</title>')
  })

  it('metaが無いHTMLは、そのまま返す', () => {
    expect(plugin.transformIndexHtml('<head></head>')).toBe('<head></head>')
  })

  it('ビルド成果物に _headers を出力する', () => {
    const emitted = []
    plugin.generateBundle.call({ emitFile: (file) => emitted.push(file) })
    expect(emitted).toEqual([{ type: 'asset', fileName: '_headers', source: renderHeadersFile() }])
  })
})

describe('checkResponseHeaders(デプロイ後の応答の検査)', () => {
  const good = { ...SECURITY_HEADERS, 'cache-control': 'no-cache' }

  it('全ての期待どおりなら問題なし', () => {
    expect(checkResponseHeaders('/', getter(good))).toEqual([])
  })

  it('ヘッダー名の大文字小文字は区別しない', () => {
    const lowered = Object.fromEntries(Object.entries(good).map(([k, v]) => [k.toLowerCase(), v]))
    expect(checkResponseHeaders('/', getter(lowered))).toEqual([])
  })

  it('足りないヘッダーを報告する', () => {
    const { 'X-Frame-Options': _removed, ...rest } = good
    expect(checkResponseHeaders('/', getter(rest)).join('\n')).toContain('X-Frame-Options')
  })

  it("CSPに frame-ancestors 'none' が無ければ報告する", () => {
    const weakened = { ...good, 'Content-Security-Policy': buildMetaCsp() }
    expect(checkResponseHeaders('/', getter(weakened)).join('\n')).toContain('frame-ancestors')
  })

  it('CSPはディレクティブの並びが違っても、同じ内容なら問題なし', () => {
    const reordered = buildHeaderCsp().split('; ').reverse().join('; ')
    expect(checkResponseHeaders('/', getter({ ...good, 'Content-Security-Policy': reordered }))).toEqual([])
  })

  it('HSTSのmax-ageが1年より短ければ報告する', () => {
    const short = { ...good, 'Strict-Transport-Security': 'max-age=60' }
    expect(checkResponseHeaders('/', getter(short)).join('\n')).toContain('Strict-Transport-Security')
  })

  it('/sw.js と / は no-cache(または max-age=0)でなければ報告する', () => {
    const cached = { ...SECURITY_HEADERS, 'cache-control': 'public, max-age=31536000' }
    expect(checkResponseHeaders('/sw.js', getter(cached)).join('\n')).toContain('Cache-Control')
  })

  it('Cloudflareの既定(max-age=0, must-revalidate)は、更新を妨げないので許す', () => {
    const cf = { ...SECURITY_HEADERS, 'cache-control': 'public, max-age=0, must-revalidate' }
    expect(checkResponseHeaders('/sw.js', getter(cf))).toEqual([])
  })

  it('/assets/ 配下は immutable でなければ報告する', () => {
    const notImmutable = { ...SECURITY_HEADERS, 'cache-control': 'no-cache' }
    expect(checkResponseHeaders('/assets/app-abc.js', getter(notImmutable)).join('\n')).toContain('Cache-Control')
    const ok = { ...SECURITY_HEADERS, 'cache-control': 'public, max-age=31536000, immutable' }
    expect(checkResponseHeaders('/assets/app-abc.js', getter(ok))).toEqual([])
  })
})
