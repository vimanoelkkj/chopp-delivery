import { expect, type Locator, type Page, test } from '@playwright/test'

const KEY = 'chopp.storefront.theme'
const trigger = (page: Page) => page.getByRole('button', { name: /^Tema da página:/ })
const option = (page: Page, name: string) => page.getByRole('menuitemradio', { name, exact: true })

/** Clique por coordenadas: o `click()` do Playwright rola sozinho e mascararia o defeito. */
async function rawClick(page: Page, target: Locator) {
  const box = await target.boundingBox()
  if (!box) throw new Error('alvo sem caixa')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

const metrics = (page: Page) =>
  page.evaluate(() => ({
    y: Math.round(scrollY),
    x: Math.round(scrollX),
    height: document.documentElement.scrollHeight,
    width: document.documentElement.scrollWidth,
    focus: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
  }))

async function openAt(page: Page, width: number, top: number, theme?: string) {
  await page.setViewportSize({ width, height: 800 })
  if (theme) await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, theme])
  await page.goto('/')
  await page.locator('#topo').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), top)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThanOrEqual(Math.min(top, 1))
  await page.waitForTimeout(150)
}

for (const width of [320, 390, 768, 1440])
  for (const top of [0, 700, 2500, 99999]) {
    test(`trocar tema não rola a página — mouse ${width}px y=${top}`, async ({ page }) => {
      await openAt(page, width, top)
      const before = await metrics(page)
      await rawClick(page, trigger(page))
      await expect(trigger(page)).toHaveAttribute('aria-expanded', 'true')
      expect((await metrics(page)).y).toBe(before.y)
      await rawClick(page, option(page, 'Escuro'))
      await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false')
      await expect(page.locator('#topo')).toHaveAttribute('data-color-mode', 'dark')
      await page.waitForTimeout(250)
      const after = await metrics(page)
      expect(after).toMatchObject({ y: before.y, x: before.x, height: before.height })
      expect(after.width).toBeLessThanOrEqual(width)
      // foco devolvido ao botão (acessibilidade) e preferência persistida
      expect(after.focus).toBe('Tema da página: Escuro')
      expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe('dark')
      await page.reload()
      await expect(page.locator('#topo')).toHaveAttribute('data-color-mode', 'dark')
    })

    test(`trocar tema não rola a página — teclado ${width}px y=${top}`, async ({ page }) => {
      await openAt(page, width, top)
      const before = await metrics(page)
      await trigger(page).evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
      await page.keyboard.press('Enter')
      await expect(option(page, 'Claro')).toBeFocused()
      expect((await metrics(page)).y).toBe(before.y)
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      await expect(page.locator('#topo')).toHaveAttribute('data-color-mode', 'dark')
      await page.waitForTimeout(250)
      const after = await metrics(page)
      expect(after).toMatchObject({ y: before.y, height: before.height })
      expect(after.focus).toBe('Tema da página: Escuro')

      // Escape fecha, devolve o foco e também não rola.
      await page.keyboard.press('Enter')
      await expect(trigger(page)).toHaveAttribute('aria-expanded', 'true')
      await page.keyboard.press('Escape')
      await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false')
      await expect(trigger(page)).toBeFocused()
      expect((await metrics(page)).y).toBe(before.y)
    })
  }

/** Cor composta de camadas CSS (aceita color-mix/rgba) sobre o fundo da página, via canvas. */
const composite = (page: Page, layers: string[]) =>
  page.evaluate((colors) => {
    const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext(
      '2d',
    ) as CanvasRenderingContext2D
    for (const color of colors) {
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
    }
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    return [r, g, b]
  }, layers)

const luminance = ([r, g, b]: number[]) => {
  const f = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
const ratio = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const read = (node: Locator, props: string[]) =>
  node.evaluate(
    (el, keys) =>
      Object.fromEntries(keys.map((k) => [k, getComputedStyle(el).getPropertyValue(k)])),
    props,
  )

for (const mode of ['light', 'dark', 'system'] as const)
  test(`seletor refinado — ${mode}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: mode === 'system' ? 'dark' : 'light' })
    await openAt(page, 390, 0, mode)
    await rawClick(page, trigger(page))
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    const items = await Promise.all(
      ['Claro', 'Escuro', 'Sistema'].map((n) => option(page, n).boundingBox()),
    )

    // gap vertical de ~4 px e alvos de toque de 44 px
    for (const [i, box] of items.entries()) {
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
      if (i > 0) {
        const prev = items[i - 1]
        expect((box?.y ?? 0) - ((prev?.y ?? 0) + (prev?.height ?? 0))).toBeCloseTo(4, 0)
      }
    }
    expect((await trigger(page).boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(44)
    expect((await trigger(page).boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44)

    // hover, ativa e foco distintos entre si
    const checked = page.getByRole('menuitemradio', { checked: true })
    const idle = page.getByRole('menuitemradio', { checked: false }).last()
    const idleBg = (await read(idle, ['background-color']))['background-color']
    const box = await idle.boundingBox()
    await page.mouse.move((box?.x ?? 0) + 20, (box?.y ?? 0) + 20)
    await page.waitForTimeout(250)
    const hover = await read(idle, ['background-color', 'color'])
    const active = await read(checked, ['background-color', 'box-shadow', 'font-weight', 'color'])
    expect(hover['background-color']).not.toBe(idleBg)
    expect(active['background-color']).not.toBe(hover['background-color'])
    expect(active['box-shadow']).not.toBe('none') // barra de acento
    expect(Number(active['font-weight'])).toBeGreaterThanOrEqual(600)

    // hover não pode ser claro demais: texto segue legível sobre o fundo composto
    const menuBg = (await read(menu, ['background-color']))['background-color']
    const under = await composite(page, [menuBg, hover['background-color']])
    expect(ratio(under, await composite(page, [hover.color]))).toBeGreaterThanOrEqual(4.5)
    // no tema claro o hover não pode clarear o menu (antes usava um verde quase branco)
    if (mode === 'light') {
      expect(luminance(under)).toBeLessThanOrEqual(luminance(await composite(page, [menuBg])))
    }

    // foco por teclado: anel visível e interno
    await page.keyboard.press('ArrowDown')
    const focused = page.locator(':focus')
    const ring = await read(focused, ['outline-style', 'outline-width', 'outline-offset'])
    expect(ring['outline-style']).toBe('solid')
    expect(Number.parseFloat(ring['outline-width'])).toBeGreaterThanOrEqual(2)
    expect(Number.parseFloat(ring['outline-offset'])).toBeLessThan(0)
  })

test('movimento reduzido remove as transições do seletor', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openAt(page, 390, 0)
  expect((await read(trigger(page), ['transition-duration']))['transition-duration']).toBe('0s')
  await rawClick(page, trigger(page))
  expect((await read(option(page, 'Claro'), ['transition-duration']))['transition-duration']).toBe(
    '0s',
  )
})
