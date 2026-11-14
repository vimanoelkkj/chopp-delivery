import { expect, type Locator, type Page, test } from '@playwright/test'

/**
 * O FAB do carrinho é fixo no canto inferior direito. Nenhum controle alcançável pode ter o ponto
 * central interceptado por ele: antes, o "Próximo Barril" (44 px) ficava sob o FAB (56 px) e o toque
 * abria o carrinho em vez de avançar o carrossel.
 */
const catalog = {
  revision: 'fab-overlap',
  categories: [
    {
      id: 'chopes',
      name: 'Chopes',
      items: [
        ['a', 'Chope Pilsen', 51000],
        ['b', 'Chope Weiss', 18950],
        ['c', 'Chope IPA', 7990],
      ].map(([id, name, priceCents]) => ({
        id,
        name,
        description: 'Fixture',
        visible: true,
        variants: [{ code: '30', label: 'Barril de 30 L', volumeMl: 30000, priceCents }],
      })),
    },
  ],
}

const mobile = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
]
const themes = ['light', 'dark']

async function open(page: Page, size: { width: number; height: number }, theme: string) {
  await page.setViewportSize(size)
  await page.addInitScript((t) => localStorage.setItem('chopp.storefront.theme', t), theme)
  await page.route('**/api/catalog', (route) => route.fulfill({ json: catalog }))
  await page.goto('/')
  await page.locator('#topo').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await expect(page.getByRole('button', { name: 'Próximo Barril' })).toBeVisible()
}

/** Adiciona o primeiro barril pela interface: o FAB só existe com itens no pedido. */
async function withFab(page: Page) {
  await page
    .getByRole('button', { name: /^Adicionar ao pedido/ })
    .first()
    .click()
  const fab = page.getByTestId('cart-fab')
  await expect(fab).toBeVisible()
  return fab
}

/** Rola até o centro do controle ficar na altura do centro do FAB. */
async function alignWithFab(page: Page, fab: Locator, control: Locator) {
  await control.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  for (let i = 0; i < 12; i++) {
    const f = await fab.boundingBox()
    const c = await control.boundingBox()
    if (!f || !c) throw new Error('sem caixa')
    const delta = c.y + c.height / 2 - (f.y + f.height / 2)
    if (Math.abs(delta) < 2) break
    await page.evaluate((d) => window.scrollBy({ top: d, behavior: 'instant' }), delta)
  }
  const c = await control.boundingBox()
  if (!c) throw new Error('sem caixa')
  return { x: c.x + c.width / 2, y: c.y + c.height / 2 }
}

const hitIsFab = (page: Page, p: { x: number; y: number }) =>
  page.evaluate(({ x, y }) => {
    const fab = document.querySelector('[data-testid="cart-fab"]') as Element
    const hit = document.elementFromPoint(x, y)
    return Boolean(hit && fab.contains(hit))
  }, p)

const carouselIndex = (page: Page) => page.locator('[class*="statusIndex"]').first().innerText()

for (const size of mobile)
  for (const theme of themes)
    test.describe(`FAB x controles ${size.width}px ${theme}`, () => {
      test('"Próximo Barril" e "Barril Anterior" recebem o toque na altura do FAB', async ({
        page,
      }) => {
        await open(page, size, theme)
        const fab = await withFab(page)
        for (const name of ['Próximo Barril', 'Barril Anterior']) {
          const control = page.getByRole('button', { name, exact: true })
          const point = await alignWithFab(page, fab, control)
          expect(await hitIsFab(page, point), `${name}: o FAB interceptaria o toque`).toBe(false)
          const before = await carouselIndex(page)
          await page.mouse.click(point.x, point.y)
          await expect.poll(() => carouselIndex(page), { message: name }).not.toBe(before)
          await expect(page.getByTestId('cart-panel')).toHaveCount(0)
        }
      })

      test('varredura: nenhum controle alcançável tem o centro sob o FAB', async ({ page }) => {
        test.setTimeout(120_000)
        await open(page, size, theme)
        await withFab(page)
        const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)
        const blocked: string[] = []
        for (let y = 0; y <= max; y += 40) {
          await page.evaluate((v) => window.scrollTo({ top: v, behavior: 'instant' }), y)
          const found = await page.evaluate(() => {
            const fab = document.querySelector('[data-testid="cart-fab"]') as HTMLElement
            const fr = fab.getBoundingClientRect()
            const out: string[] = []
            const selector = 'a[href], button, input, select, textarea, summary, [role="button"]'
            for (const c of document.querySelectorAll(selector)) {
              if (fab.contains(c) || c.closest('header') || c.closest('[inert]')) continue
              const r = c.getBoundingClientRect()
              if (!r.width || !r.height) continue
              const cx = r.left + r.width / 2
              const cy = r.top + r.height / 2
              if (cx < fr.left || cx > fr.right || cy < fr.top || cy > fr.bottom) continue
              const over = document.elementFromPoint(cx, cy)
              if (!over || !fab.contains(over)) continue
              // alcançável sem o FAB? (ignora cards vizinhos do carrossel, que não recebem toque)
              fab.style.visibility = 'hidden'
              const under = document.elementFromPoint(cx, cy)
              fab.style.visibility = ''
              if (under && c.contains(under))
                out.push(
                  (c.getAttribute('aria-label') ?? c.textContent ?? c.tagName).trim().slice(0, 40),
                )
            }
            return out
          })
          blocked.push(...found.map((f) => `${f} @${y}`))
        }
        expect(blocked).toEqual([])
      })

      test('depois de rolagem lenta e rápida o toque continua funcionando', async ({ page }) => {
        test.setTimeout(120_000)
        await open(page, size, theme)
        const fab = await withFab(page)
        await page.mouse.move(size.width / 2, size.height / 2)
        for (const [step, gap, times] of [
          [40, 40, 25],
          [320, 8, 18],
        ] as const) {
          for (let i = 0; i < times; i++) {
            await page.mouse.wheel(0, i % 2 === 0 ? step : -step)
            await page.waitForTimeout(gap)
          }
        }
        const control = page.getByRole('button', { name: 'Próximo Barril', exact: true })
        const point = await alignWithFab(page, fab, control)
        expect(await hitIsFab(page, point)).toBe(false)
        const before = await carouselIndex(page)
        await page.mouse.click(point.x, point.y)
        await expect.poll(() => carouselIndex(page)).not.toBe(before)
      })

      test('fim da página: o FAB não cobre texto e não há overflow nem deslocamento', async ({
        page,
      }) => {
        await open(page, size, theme)
        await withFab(page)
        await page.evaluate(() => window.scrollTo({ top: 99999, behavior: 'instant' }))
        await page.waitForTimeout(400)
        const end = await page.evaluate(() => {
          const fab = document.querySelector('[data-testid="cart-fab"]') as HTMLElement
          const fr = fab.getBoundingClientRect()
          const hits: string[] = []
          const walker = document.createTreeWalker(
            document.querySelector('#topo') as Element,
            NodeFilter.SHOW_TEXT,
          )
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!n.textContent?.trim() || fab.contains(n)) continue
            const range = document.createRange()
            range.selectNodeContents(n)
            for (const rc of range.getClientRects()) {
              const ix = Math.min(rc.right, fr.right) - Math.max(rc.left, fr.left)
              const iy = Math.min(rc.bottom, fr.bottom) - Math.max(rc.top, fr.top)
              if (rc.width > 2 && ix > 2 && iy > 2)
                hits.push((n.textContent ?? '').trim().slice(0, 30))
            }
          }
          return {
            hits,
            overflow: document.documentElement.scrollWidth - innerWidth,
            height: document.documentElement.scrollHeight,
            carousel: Math.round(
              (document.querySelector('#barris') as Element).getBoundingClientRect().top + scrollY,
            ),
          }
        })
        expect(end.hits).toEqual([])
        expect(end.overflow).toBeLessThanOrEqual(0)
        // O FAB é fixo: escondê-lo não pode mudar a altura do documento nem a posição do carrossel.
        await page.getByTestId('cart-fab').evaluate((el) => {
          ;(el as HTMLElement).style.display = 'none'
        })
        const without = await page.evaluate(() => ({
          height: document.documentElement.scrollHeight,
          carousel: Math.round(
            (document.querySelector('#barris') as Element).getBoundingClientRect().top + scrollY,
          ),
        }))
        expect(without.height).toBe(end.height)
        expect(without.carousel).toBe(end.carousel)
      })
    })

test.describe('teclado, movimento reduzido e desktop', () => {
  test('teclado: nenhum foco fica sob o FAB (320 x 640)', async ({ page }) => {
    test.setTimeout(150_000)
    await open(page, mobile[0], 'light')
    await withFab(page)
    await page.evaluate(() => {
      ;(document.activeElement as HTMLElement | null)?.blur()
      window.scrollTo({ top: 0, behavior: 'instant' })
    })
    const covered: string[] = []
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab')
      await page.evaluate(
        () =>
          new Promise<void>((done) => {
            let last = -1
            let same = 0
            const timer = setInterval(() => {
              same = scrollY === last ? same + 1 : 0
              last = scrollY
              if (same >= 3) {
                clearInterval(timer)
                done()
              }
            }, 60)
          }),
      )
      const stop = await page.evaluate(() => {
        const fab = document.querySelector('[data-testid="cart-fab"]') as HTMLElement
        const a = document.activeElement as HTMLElement | null
        if (!a || a === document.body || fab.contains(a)) return null
        const r = a.getBoundingClientRect()
        const over = document.elementFromPoint(
          r.left + r.width / 2,
          Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1),
        )
        return over && fab.contains(over)
          ? (a.getAttribute('aria-label') ?? a.textContent ?? '').trim().slice(0, 30)
          : null
      })
      if (stop) covered.push(stop)
    }
    expect(covered).toEqual([])
  })

  test('movimento reduzido: o FAB não anima e o toque na seta funciona', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, mobile[0], 'dark')
    const fab = await withFab(page)
    await expect(fab).toHaveCSS('transition-duration', '0s')
    const control = page.getByRole('button', { name: 'Próximo Barril', exact: true })
    const point = await alignWithFab(page, fab, control)
    const before = await carouselIndex(page)
    await page.mouse.click(point.x, point.y)
    await expect.poll(() => carouselIndex(page)).not.toBe(before)
  })

  for (const width of [768, 1440])
    test(`desktop ${width}px: setas continuam nas extremidades da linha de controles`, async ({
      page,
    }) => {
      await open(page, { width, height: 900 }, 'light')
      const controls = page.locator('[class*="_controls_"]').first()
      const box = await controls.boundingBox()
      const next = await page
        .getByRole('button', { name: 'Próximo Barril', exact: true })
        .boundingBox()
      const prev = await page
        .getByRole('button', { name: 'Barril Anterior', exact: true })
        .boundingBox()
      if (!box || !next || !prev) throw new Error('sem caixa')
      expect(box.x + box.width - (next.x + next.width)).toBeLessThanOrEqual(4)
      expect(prev.x - box.x).toBeLessThanOrEqual(4)
    })
})
