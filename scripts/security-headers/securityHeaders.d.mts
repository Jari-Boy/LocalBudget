/** securityHeaders.mjs の型宣言(vite.config.ts が tsc -b で型検査されるため) */
export const CSP_PLACEHOLDER: string
export const SECURITY_HEADERS: Readonly<Record<string, string>>
export function buildMetaCsp(): string
export function buildHeaderCsp(): string
export function renderHeadersFile(): string
export function checkResponseHeaders(path: string, get: (name: string) => string | null): string[]
export function securityHeadersPlugin(): {
  name: string
  transformIndexHtml(html: string): string
  generateBundle(this: { emitFile(file: { type: 'asset'; fileName: string; source: string }): unknown }): void
}
