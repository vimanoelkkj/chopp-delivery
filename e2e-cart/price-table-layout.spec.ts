import { expect, test } from '@playwright/test'
import { products } from '../src/features/catalog/products'

// Fixture histórica dos oito chopes; nenhuma alteração no catálogo ou no backend.
const catalog = {
  revision: 'layout',
  categories: [
    {
      id: 'chopes',
      name: 'Chopes',
      items: products.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        visible: true,
        variants: ([30, 50] as const).map((size) => ({
          code: String(size),
          label: `Barril de ${size} L`,
          volumeMl: size * 1000,
          priceCents: p.prices[size] === null ? null : Math.round(p.prices[size] * 100),
        })),
      })),
    },
  ],
}

for (const width of [320, 390, 768, 1440])
  for (const theme of ['light', 'dark']) {
    test(`tabela alinhada, oito chopes, ${width}px ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.addInitScript(
        (mode) => localStorage.setItem('chopp.storefront.theme', mode),
        theme,
      )
      await page.route('**/api/catalog', (route) => route.fulfill({ json: catalog }))
      await page.goto('/')
      const table = page.locator('#chopes table')
      await expect(table.getByRole('row')).toHaveCount(9)
      await page.evaluate(() => document.fonts.ready)
      const rows = table.locator('tbody tr')
      for (let index = 0; index < products.length; index++) {
        const row = rows.nth(index)
        await expect(row.getByRole('rowheader')).toContainText(products[index].name)
        for (const size of [30, 50] as const) {
          const cell = row.locator(`td[data-label="${size} L"]`)
          if (products[index].prices[size] === null) {
            await expect(cell).toContainText('Indisponível')
            await expect(cell.locator('button, a, fieldset')).toHaveCount(0)
          } else {
            const primary = cell.getByRole('button', { name: /Adicionar ao pedido/ })
            const direct = cell.getByRole('link', { name: /Pedir só este pelo WhatsApp/ })
            await expect(primary).toBeVisible()
            await expect(direct).toHaveAttribute('href', /^https:\/\/wa\.me\//)
            await expect(direct).toHaveAttribute('target', '_blank')
            await expect(direct).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
            const cluster = direct.locator('svg').locator('..')
            await expect(cluster).toHaveCSS('white-space', 'nowrap')
            const { icon, word } = await cluster.evaluate((node) => {
              const svg = node.querySelector('svg')
              if (!svg) throw new Error('Ícone externo ausente')
              return {
                icon: svg.getBoundingClientRect().toJSON(),
                word: node.getBoundingClientRect().toJSON(),
              }
            })
            expect(icon.y).toBeGreaterThanOrEqual(word.y)
            expect(icon.y + icon.height).toBeLessThanOrEqual(word.y + word.height + 2)
            const button = await primary.boundingBox()
            expect(button?.height).toBeGreaterThanOrEqual(44)
            expect((await direct.boundingBox())?.height).toBeGreaterThanOrEqual(44)
            const quantity = await cell.getByRole('group').boundingBox()
            expect(quantity?.y).toBeLessThan(button?.y ?? 0)
          }
        }
      }
      const aligned = () =>
        table.evaluate((node) =>
          [...node.querySelectorAll('tbody tr')].every((row) => {
            const cells = [...row.querySelectorAll('td > div')]
            if (cells.length !== 2) return true
            return [...cells[0].children].every(
              (group, index) =>
                Math.abs(
                  group.getBoundingClientRect().top -
                    cells[1].children[index].getBoundingClientRect().top,
                ) < 1,
            )
          }),
        )
      if (width >= 768) expect(await aligned()).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      if (process.env.PRICE_TABLE_SHOTS) {
        await page.evaluate(() => document.fonts.ready)
        await table.screenshot({
          path: `${process.env.PRICE_TABLE_SHOTS}/after-${theme}-${width}.png`,
          style: 'header { visibility: hidden !important; }',
        })
      }
      if (width >= 768) {
        // Uma observação maior em apenas uma coluna deve expandir a faixa compartilhada.
        await table
          .locator('[class*="lowest"]')
          .first()
          .evaluate((node) => {
            node.textContent =
              'Menor valor — observação de teste mais longa para conferir a expansão natural do conteúdo sem alturas fixas.'
          })
        expect(await aligned()).toBe(true)
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        )
      }
    })
  }
