import { mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { BRAND_MANIFEST_ROUTE, FAVICON_LOGO_ROUTE, HIDE_ONBOARDING_SCRIPT, LOCAL_LOGO_ROUTE, SQUARE_LOGO_ROUTE, apply, prepareBrand, renderBrandIndex, renderSquareLogo, type Config } from '../src/index.ts'
import { brandDocumentTitle } from '../src/client/title.ts'

describe('brand host configuration', () => {
  it('wraps product marks in a square SVG canvas without distortion', () => {
    expect(renderSquareLogo('https://cdn.example.test/a&b.png')).toContain(
      'href="https://cdn.example.test/a&amp;b.png" width="1" height="1" preserveAspectRatio="xMidYMid meet"',
    )
  })

  it('keeps the configured product name after runtime session-title updates', () => {
    expect(brandDocumentTitle('DSH Local Build', '千梦')).toBe('千梦')
    expect(brandDocumentTitle('Implement branding — DSH Local Build', '千梦'))
      .toBe('Implement branding — 千梦')
  })

  it('defaults to Brand New Agent without exposing a logo path', async () => {
    await expect(prepareBrand({})).resolves.toEqual({
      boot: { productName: 'Brand New Agent', logoAlt: 'Brand New Agent' },
    })
  })

  it('wraps a HTTPS logo URL in the square browser icon', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('logo', {
      headers: { 'content-type': 'image/svg+xml; charset=utf-8' },
    }))
    vi.stubGlobal('fetch', fetchMock)
    try {
      const result = await prepareBrand({
        productName: 'Acme Agent',
        logoUrl: 'https://cdn.example.test/logo.svg',
      })
      expect(result.boot).toEqual({
        productName: 'Acme Agent',
        logoAlt: 'Acme Agent',
        logoHref: 'https://cdn.example.test/logo.svg',
        faviconHref: FAVICON_LOGO_ROUTE,
      })
      expect(result.manifest?.icons).toEqual([
        { src: SQUARE_LOGO_ROUTE, purpose: 'any', type: 'image/svg+xml' },
      ])
      expect(result.squareLogoSource).toBe('data:image/svg+xml;base64,bG9nbw==')
      expect(fetchMock).toHaveBeenCalledWith('https://cdn.example.test/logo.svg')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('rejects conflicting logo sources and insecure remote URLs', async () => {
    await expect(prepareBrand({ logoUrl: 'https://example.test/logo.svg', logoPath: '/tmp/logo.svg' }))
      .rejects.toThrow('only one of logoUrl or logoPath')
    await expect(prepareBrand({ logoUrl: 'http://example.test/logo.svg' }))
      .rejects.toThrow('only permits https')
  })

  it('maps a local image to a fixed route without leaking its pathname', async () => {
    const root = await mkdtemp(join(tmpdir(), 'brand-logo-'))
    const image = join(root, 'logo.svg')
    await writeFile(image, '<svg xmlns="http://www.w3.org/2000/svg"/>')

    const result = await prepareBrand({ productName: 'Local Agent', logoPath: image })
    expect(result.boot).toEqual({
      productName: 'Local Agent',
      logoAlt: 'Local Agent',
      logoHref: expect.stringMatching(/^data:image\/svg\+xml;base64,/),
      faviconHref: FAVICON_LOGO_ROUTE,
    })
    expect(result.boot.logoHref).not.toContain(root)
    expect(result.localLogo?.canonicalPath).toContain('logo.svg')
    expect(result.localLogo?.contentType).toBe('image/svg+xml')
    expect(result.manifest?.icons).toEqual([
      { src: SQUARE_LOGO_ROUTE, purpose: 'any', type: 'image/svg+xml' },
    ])
    expect(result.squareLogoSource).toMatch(/^data:image\/svg\+xml;base64,/)
  })

  it('rejects a symlink and unsupported local extension', async () => {
    const root = await mkdtemp(join(tmpdir(), 'brand-logo-'))
    const source = join(root, 'source.svg')
    const linked = join(root, 'linked.svg')
    const text = join(root, 'logo.txt')
    await writeFile(source, '<svg/>')
    await writeFile(text, 'not an image')
    await symlink(source, linked)

    await expect(prepareBrand({ logoPath: linked })).rejects.toThrow('must not be a symbolic link')
    await expect(prepareBrand({ logoPath: text })).rejects.toThrow('must use gif')
  })

  it('replaces title, favicon, and manifest links', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('logo', {
      headers: { 'content-type': 'image/png' },
    })))
    try {
      const prepared = await prepareBrand({
        productName: 'Acme <Agent>',
        logoUrl: 'https://cdn.example.test/logo.png',
      })
      const document = renderBrandIndex(`<!doctype html><head>
        <link rel="manifest" href="/manifest.webmanifest">
        <link rel="icon" type="image/svg+xml" href="/favicon-dark.svg" media="(prefers-color-scheme: dark)">
        <link rel="icon" type="image/svg+xml" href="/favicon.svg">
        <title>DSH Local Build</title>
      </head><body></body>`, prepared.boot, prepared.manifest)

      expect(document).toContain('<title>Acme &lt;Agent&gt;</title>')
      expect(document).toContain(`<link rel="icon" href="${FAVICON_LOGO_ROUTE}" type="image/svg+xml">`)
      expect(document).toContain(`<link rel="manifest" href="${BRAND_MANIFEST_ROUTE}">`)
      expect(document).not.toContain('/favicon.svg')
      expect(document).not.toContain('/favicon-dark.svg')
      expect(document).not.toContain('href="/manifest.webmanifest"')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('leaves the shell favicon and manifest intact without a configured logo', async () => {
    const prepared = await prepareBrand({ productName: 'Acme Agent' })
    const document = renderBrandIndex(
      '<head><link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/favicon.svg"><title>DSH</title></head>',
      prepared.boot,
      prepared.manifest,
    )

    expect(document).toContain('<title>Acme Agent</title>')
    expect(document).toContain('/favicon.svg')
    expect(document).toContain('/manifest.webmanifest')
  })

  it('hides the hero preview badge when configured', async () => {
    const result = await prepareBrand({ productName: 'Acme Agent', hidePreviewBadge: true })
    expect(result.boot).toEqual({
      productName: 'Acme Agent',
      logoAlt: 'Acme Agent',
      hidePreviewBadge: true,
    })
  })

  it('carries the account-menu and DeepSeek hiding flags', async () => {
    const result = await prepareBrand({ hideSignInAndFeedback: true, hideDeepSeekProvider: true })
    expect(result.boot).toEqual({
      productName: 'Brand New Agent',
      logoAlt: 'Brand New Agent',
      hideSignInAndFeedback: true,
      hideDeepSeekProvider: true,
    })
  })

  it('hides the automatic first-run credential dialog when configured', async () => {
    const rows = await injectedRows({ hideOnboarding: true })
    expect(rows).toContainEqual({ kind: 'script', placement: 'body', text: HIDE_ONBOARDING_SCRIPT })
  })

  it('leaves first-run onboarding untouched by default', async () => {
    const rows = await injectedRows({})
    expect(rows.some(row => row.kind === 'script')).toBe(false)
  })
})

/** Collect the index rows a Web Shell would receive for one brand configuration. */
async function injectedRows(config: Config): Promise<Array<{ kind: string }>> {
  let listener: ((table: Array<{ kind: string }>) => void) | undefined
  const ctx = {
    on(event: string, callback: (table: Array<{ kind: string }>) => void) {
      if (event === 'webserver/index-inject') listener = callback
    },
    effect(setup: () => () => void) {
      setup()
    },
    webServer: {
      tapIndex: () => () => {},
      register: () => () => {},
    },
  }
  await apply(ctx as never, config)
  const table: Array<{ kind: string }> = []
  listener?.(table)
  return table
}
