/**
 * デプロイ後の応答ヘッダーの検査(計画Issue #334 項目2)。`npm run check:headers -- <URL>` で実行する。
 * 公開URLを取得し、scripts/security-headers/securityHeaders.mjs の定義(CSP・HSTS・キャッシュなど)どおりかを調べる
 * (検査の本体は security-headers/checkDeployedHeaders.mjs)。問題があれば一覧を出して終了コード1で終わる。
 * URLが不正なときは使い方を出して終了コード2。ネットワークに接続するので、CI(PR)には含めない。
 */
import { checkDeployedHeaders } from './security-headers/checkDeployedHeaders.mjs'

const usage = '使い方: npm run check:headers -- https://example.pages.dev'
const baseUrl = process.argv[2]
if (!baseUrl) {
  console.error(usage)
  process.exit(2)
}

try {
  const { ok, lines } = await checkDeployedHeaders(baseUrl)
  console.log(lines.join('\n'))
  console.log(ok ? '\n全て期待どおりです' : '\n問題があります')
  process.exit(ok ? 0 : 1)
} catch (error) {
  console.error(`${error instanceof Error ? error.message : String(error)}\n${usage}`)
  process.exit(2)
}
