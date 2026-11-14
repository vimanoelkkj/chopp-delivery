import { expect, test } from '@playwright/test'

const catalog = {
  revision: 'motion',
  categories: [
    {
      id: 'chopes',
      name: 'Chopes',
      items: [
        {
          id: 'dronken',
          name: 'Dronken',
          description: 'Double Double',
          visible: true,
          variants: [{ code: '30', label: 'Barril de 30 L', volumeMl: 30000, priceCents: 51000 }],
        },
      ],
    },
  ],
}

for (const width of [320, 390, 768, 1440])
  for (const theme of ['light', 'dark']) {
    for (const reduced of [false, true]) {
      test(`movimento do carrinho ${width}px ${theme}, reduced=${reduced}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 })
        await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' })
        await page.addInitScript(
          (mode) => localStorage.setItem('chopp.storefront.theme', mode),
          theme,
        )
        await page.route('**/api/catalog', (route) => route.fulfill({ json: catalog }))
        await page.goto('/')
        await page.evaluate(() => document.fonts.ready.then(() => {}))
        await page
          .locator('#chopes')
          .getByRole('button', { name: /Adicionar ao pedido/ })
          .click()
        const fab = page.getByTestId('cart-fab')
        const panel = page.getByRole('dialog', { name: 'Meu pedido' })
        await fab.focus()
        const scroll = await page.evaluate(() => scrollY)
        await fab.press('Enter')
        await expect(panel).toBeVisible()
        await expect(fab).toHaveCSS('opacity', '0')
        await expect(fab).toHaveAttribute('aria-expanded', 'true')
        expect(await panel.evaluate((d) => d.matches(':modal'))).toBe(true)
        await fab.evaluate((node) => node.focus())
        expect(await panel.evaluate((d) => d.contains(document.activeElement))).toBe(true)
        const motion = await panel.evaluate((d) =>
          d.getAnimations().map((a) => ({
            duration: a.effect?.getTiming().duration,
            from: (a.effect as KeyframeEffect).getKeyframes()[0].transform,
            radius: (a.effect as KeyframeEffect).getKeyframes()[0].borderRadius,
            opacity: (a.effect as KeyframeEffect).getKeyframes()[0].opacity,
          })),
        )
        if (reduced) expect(motion).toEqual([])
        else {
          expect(motion[0].duration).toBe(280)
          expect(motion[0].from).toContain(width >= 768 ? 'scale(' : 'translateY(100%)')
          if (width >= 768) {
            expect(motion[0].radius).toBe('50%')
            expect(Number(motion[0].opacity)).toBe(1)
          }
          await panel.evaluate(async (d) => {
            await Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished))
          })
        }
        expect(await page.evaluate(() => scrollY)).toBe(scroll)
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        )
        await page.keyboard.press('Escape')
        await expect(panel).toHaveCount(0)
        await expect(fab).toBeFocused()
        await expect(fab).toHaveCSS('opacity', '1')
        await expect(fab).toHaveAttribute('aria-expanded', 'false')

        // Interrompe a entrada com Escape, três vezes, sem perder foco ou travar o diálogo.
        for (let i = 0; i < 3; i++) {
          await fab.press('Enter')
          await page.keyboard.press('Escape')
          await expect(panel).toHaveCount(0)
          await expect(fab).toBeFocused()
        }
        await expect(fab).toHaveText('1')

        if (!reduced) {
          await fab.press('Enter')
          const closing = await panel.evaluate(async (d) => {
            const a = d.getAnimations()[0]
            a.pause()
            a.currentTime = 100
            d.dispatchEvent(new Event('cancel', { cancelable: true }))
            await a.ready
            return {
              modal: d.matches(':modal'),
              open: (d as HTMLDialogElement).open,
              rate: a.playbackRate,
            }
          })
          expect(closing).toEqual({ modal: true, open: true, rate: -1 })
          // Alterar a preferência durante a saída também deve liberar o modal e devolver foco.
          await page.emulateMedia({ reducedMotion: 'reduce' })
          await expect(panel).toHaveCount(0)
          await expect(fab).toBeFocused()
        }
      })
    }
  }
