import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { createBrandMark, createBrandName } from './Brand.tsx'
import { normalizeBrandConfig, type BrandConfig } from './config.ts'
import { installDocumentTitleBrand } from './title.ts'

/** Global injected by the host half before client modules execute. */
export const BRAND_GLOBAL = '__NINGBO_DSH_BRAND__'

declare global {
  interface Window {
    __NINGBO_DSH_BRAND__?: BrandConfig
  }
}

/** Required services: the generic slot registry and the active locale copy. */
export const inject = ['slots', 'locale']

/**
 * Install one brand across all first-class brand slots. Nesting makes the
 * registration declaration-aware and ensures teardown removes every surface.
 */
export function installBrand(ctx: ClientContext, config: BrandConfig = {}): void {
  const brand = normalizeBrandConfig(config)
  const BrandMark = createBrandMark(brand)
  const BrandName = createBrandName(brand)

  ctx.slots.inject('sidebar.brand.mark', () =>
    ctx.slots.inject('sidebar.brand.name', () =>
      ctx.slots.inject('conversation.hero.brand.mark', function* () {
        yield ctx.slots.register({ name: 'sidebar.brand.mark' }, BrandMark)
        yield ctx.slots.register({ name: 'sidebar.brand.name' }, BrandName)
        yield ctx.slots.register({ name: 'conversation.hero.brand.mark' }, BrandMark)
      })))
}

/** Fragment of the conversation hero's CSS-module class for its preview badge. */
const PREVIEW_BADGE_CLASS = 'previewBadge'

/** Locale service slice used to read the account menu's own copy. */
interface LocaleBinder {
  bind(ns: string): (key: string) => string
}

/** Trimmed text of one rendered control. */
function textOf(element: Element): string {
  return element.textContent?.trim() ?? ''
}

/** Re-run one filter whenever matching markup enters the document. */
function observeAdded(ctx: ClientContext, matches: (node: Element) => boolean, apply: () => void): void {
  const observer = new MutationObserver((records) => {
    const hit = records.some(record => [...record.addedNodes].some(node => node instanceof Element && matches(node)))
    if (hit) apply()
  })
  observer.observe(document.body, { childList: true, subtree: true })
  apply()
  ctx.effect(() => () => { observer.disconnect() }, 'dsh-client-ui-brand: filtered surfaces')
}

/** Hide the account "More" menu's sign-in and feedback rows. */
function installAccountMenuFilter(ctx: ClientContext): void {
  const locale = (ctx as ClientContext & { locale?: LocaleBinder }).locale
  if (locale === undefined) return
  const t = locale.bind('settings.account')
  const apply = (): void => {
    const contact = t('contactUs')
    const signIn = t('signIn')
    for (const menu of document.querySelectorAll<HTMLElement>('[role="menu"]')) {
      const items = [...menu.querySelectorAll<HTMLElement>('button[role="menuitem"]')]
      // The account menu is the one carrying the feedback row; other menus stay alone.
      if (!items.some(item => textOf(item) === contact)) continue
      for (const item of items) {
        if (textOf(item) !== contact && textOf(item) !== signIn) continue
        const row = item.closest<HTMLElement>('[class*="itemWrap"]') ?? item
        row.style.display = 'none'
      }
    }
  }
  observeAdded(ctx, node => node.matches('[role="menu"]') || node.querySelector('[role="menu"]') !== null, apply)
}

/** Hide the built-in DeepSeek provider card in Settings → Models. */
function installDeepSeekProviderHiding(ctx: ClientContext): void {
  const apply = (): void => {
    for (const card of document.querySelectorAll<HTMLElement>('[class*="setupCard"], [class*="rowCard"]')) {
      const name = card.querySelector<HTMLElement>('[class*="editorTitle"], [class*="rowName"]')
      if (name !== null && textOf(name) === 'DeepSeek') card.style.display = 'none'
    }
  }
  observeAdded(
    ctx,
    node => node.matches('[class*="setupCard"], [class*="rowCard"]')
      || node.querySelector('[class*="setupCard"], [class*="rowCard"]') !== null,
    apply,
  )
}

/** Hide the hero's preview badge while leaving its headline untouched. */
function installPreviewBadgeHiding(ctx: ClientContext): void {
  ctx.effect(() => {
    const style = document.createElement('style')
    style.textContent = `[class*="${PREVIEW_BADGE_CLASS}"]{display:none!important}`
    document.head.append(style)
    return () => { style.remove() }
  }, 'dsh-client-ui-brand: preview badge')
}

/** Read host-injected metadata and occupy the shipped brand extension slots. */
export function apply(ctx: ClientContext): void {
  const brand = normalizeBrandConfig(window[BRAND_GLOBAL] ?? {})
  installBrand(ctx, brand)
  ctx.effect(() => installDocumentTitleBrand(brand.productName), 'dsh-client-ui-brand: document title')
  if (brand.hidePreviewBadge === true) installPreviewBadgeHiding(ctx)
  if (brand.hideSignInAndFeedback === true) installAccountMenuFilter(ctx)
  if (brand.hideDeepSeekProvider === true) installDeepSeekProviderHiding(ctx)
}
