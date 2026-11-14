import { fileURLToPath } from 'node:url'
import { expect, type Page, test } from '@playwright/test'
import { build } from 'vite'

/** Compila `harness/unmount-entry.tsx` com a config do projeto (alias `@`, CSS modules), sem gravar. */
async function harnessBundle() {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const result = await build({
    root,
    mode: 'e2e',
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
    configFile: `${root}vite.config.ts`,
    build: {
      write: false,
      minify: false,
      cssCodeSplit: false,
      lib: {
        entry: `${root}e2e-cart/harness/unmount-entry.tsx`,
        formats: ['iife'],
        name: 'CartHarness',
      },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) =>
    'output' in r ? r.output : [],
  )
  const js = outputs.find((o) => o.type === 'chunk')
  const css = outputs.find((o) => o.type === 'asset' && o.fileName.endsWith('.css'))
  if (js?.type !== 'chunk') throw new Error('harness sem saída JS')
  return {
    js: js.code,
    css: css && css.type === 'asset' ? String(css.source) : '',
  }
}

const items = Array.from({ length: 40 }, (_, index) => ({
  id: `scroll-${index}`,
  name: `Chope ${index}`,
  description: 'Fixture de rolagem',
  visible: true,
  variants: [{ code: '30', label: 'Barril de 30 L', volumeMl: 30000, priceCents: 51000 }],
}))
const lines = items.map((item) => ({
  itemId: item.id,
  variantCode: '30',
  name: item.name,
  label: 'Barril de 30 L',
  unitPriceCents: 51000,
  quantity: 1,
}))
const styles = (page: Page) =>
  page.evaluate(() => ({
    html: [
      'overflow-x',
      'overflow-y',
      'padding-right',
      'overflow-anchor',
      'scrollbar-gutter',
      'scroll-behavior',
      '--cart-scrollbar-gap',
    ].map((key) => [
      key,
      document.documentElement.style.getPropertyValue(key),
      document.documentElement.style.getPropertyPriority(key),
    ]),
    body: ['overflow-x', 'overflow-y'].map((key) => [
      key,
      document.body.style.getPropertyValue(key),
      document.body.style.getPropertyPriority(key),
    ]),
  }))
const waitMotion = (page: Page) =>
  page.getByTestId('cart-panel').evaluate(async (node) => {
    await Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished))
  })

async function prepare(page: Page, theme = 'light') {
  await page.addInitScript(
    ({ lines, theme }) => {
      localStorage.setItem('chopp.storefront.theme', theme)
      localStorage.setItem('chopp-delivery:cart:v1', JSON.stringify({ v: 1, lines }))
    },
    { lines, theme },
  )
  await page.route('**/api/catalog', (route) =>
    route.fulfill({
      json: {
        revision: 'scroll',
        categories: [{ id: 'chopes', name: 'Chopes', items }],
      },
    }),
  )
  await page.goto('/')
  await expect(page.locator('#chopes table tbody tr')).toHaveCount(40)
  await page.evaluate(async () => {
    await document.fonts.ready
    document.documentElement.style.setProperty('padding-right', '3px')
    document.body.style.setProperty('overflow-x', 'clip', 'important')
    window.scrollTo({ top: 800, left: 0, behavior: 'instant' })
  })
  await page.evaluate(async () => {
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    )
  })
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(800)
}

for (const width of [320, 390, 768, 1440])
  for (const theme of ['light', 'dark']) {
    test(`scroll isolado e lista longa ${width}px ${theme}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 })
      await prepare(page, theme)
      const original = await styles(page)
      const geometry = () =>
        page.locator('#chopes table').evaluate((node) => {
          const rect = node.getBoundingClientRect()
          return { x: rect.x, y: rect.y, width: rect.width }
        })
      const before = await geometry()
      const fab = page.getByTestId('cart-fab')
      await fab.click()
      await waitMotion(page)
      const panel = page.getByTestId('cart-panel')
      const region = panel.getByRole('region', { name: 'Produtos do pedido' })
      await expect(region.getByRole('listitem')).toHaveCount(40)
      expect(await geometry()).toEqual(before)
      expect(await page.evaluate(() => scrollY)).toBe(800)
      await expect(page.locator('html')).toHaveCSS('overflow-y', 'hidden')

      if (!info.project.use.isMobile) {
        await page.mouse.move(2, 2)
        await page.mouse.wheel(180, 600)
        await page.waitForTimeout(100)
        expect(await page.evaluate(() => ({ x: scrollX, y: scrollY }))).toEqual({ x: 0, y: 800 })
        await region.hover()
        await page.mouse.wheel(0, 500)
        await expect.poll(() => region.evaluate((node) => node.scrollTop)).toBeGreaterThan(0)
      }

      await region.evaluate((node) => {
        node.scrollTop = 0
      })
      await region.focus()
      await page.keyboard.press('PageDown')
      await expect.poll(() => region.evaluate((node) => node.scrollTop)).toBeGreaterThan(0)
      expect(await page.evaluate(() => scrollY)).toBe(800)
      const touch = await region.evaluate((node) => {
        const gesture = (target: Element, from: number, to: number) => {
          for (const [type, y] of [
            ['touchstart', from],
            ['touchmove', to],
          ] as const) {
            const event = new Event(type, { bubbles: true, cancelable: true })
            Object.defineProperty(event, 'touches', { value: [{ clientX: 100, clientY: y }] })
            target.dispatchEvent(event)
            if (type === 'touchmove') return event.defaultPrevented
          }
        }
        node.scrollTop = 0
        const top = gesture(node, 100, 150)
        node.scrollTop = 100
        const middle = gesture(node, 150, 100)
        node.scrollTop = node.scrollHeight
        const bottom = gesture(node, 150, 100)
        const outside = gesture(
          node.closest('dialog')?.querySelector('header') as Element,
          100,
          150,
        )
        return { top, middle, bottom, outside }
      })
      expect(touch).toEqual({ top: true, middle: false, bottom: true, outside: true })
      expect(await page.evaluate(() => scrollY)).toBe(800)

      await page.setViewportSize({ width, height: 320 })
      const header = await panel.locator('header').boundingBox()
      const body = await region.boundingBox()
      const send = panel.getByRole('link', { name: /Enviar pedido pelo WhatsApp/i })
      await expect(send).toBeVisible()
      const action = await send.boundingBox()
      expect(header?.y).toBeGreaterThanOrEqual(0)
      expect(body?.height).toBeGreaterThan(0)
      expect((header?.y ?? 0) + (header?.height ?? 0)).toBeLessThanOrEqual((body?.y ?? 0) + 1)
      expect((action?.y ?? 0) + (action?.height ?? 0)).toBeLessThanOrEqual(320)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      await page.keyboard.press('Escape')
      await expect(panel).toHaveCount(0)
      await expect(fab).toBeFocused()
      expect(await styles(page)).toEqual(original)
      expect(await page.evaluate(() => ({ x: scrollX, y: scrollY }))).toEqual({ x: 0, y: 800 })
      await page.setViewportSize({ width, height: 900 })
      await page.evaluate(() => window.scrollTo({ top: 800, behavior: 'instant' }))
      for (let i = 0; i < 3; i++) {
        await fab.press('Enter')
        if (i === 2) await panel.getByRole('button', { name: 'Fechar', exact: true }).click()
        else await page.keyboard.press('Escape')
        await expect(panel).toHaveCount(0)
        expect(await styles(page)).toEqual(original)
        expect(await page.evaluate(() => scrollY)).toBe(800)
      }
      if (!info.project.use.isMobile) {
        await page.mouse.move(2, 2)
        await page.mouse.wheel(0, 500)
        await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(800)
      }
    })
  }

test('desmontagem inesperada restaura estilos e posição sem fechar pelo botão', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 })
  await prepare(page)
  const original = await styles(page)
  // O build servido pelo Wrangler não expõe módulos do Vite dev: compila o harness em memória.
  const output = await harnessBundle()
  await page.addScriptTag({ content: output.js })
  if (output.css) await page.addStyleTag({ content: output.css })
  await page.evaluate(() => Reflect.get(window, 'mountTestCart')())
  await expect(page.getByTestId('cart-panel')).toBeVisible()
  await page.evaluate(() => Reflect.get(window, 'disposeTestCart')())
  await expect(page.getByTestId('cart-panel')).toHaveCount(0)
  expect(await styles(page)).toEqual(original)
  expect(await page.evaluate(() => scrollY)).toBe(800)
})
