import { expect, type Locator, type Page, test } from '@playwright/test'

/** Mede caixas de elementos do painel ao trocar quantidades: nada pode andar na horizontal. */
const catalog = {
  revision: 'stability',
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

const line = (id: string, name: string, unitPriceCents: number, quantity = 1) => ({
  itemId: id,
  variantCode: '30',
  name,
  label: 'Barril de 30 L',
  unitPriceCents,
  quantity,
})

async function open(page: Page, width: number, theme: string, count: number) {
  const lines = [
    line('a', 'Chope Pilsen', 51000),
    line('b', 'Chope Weiss', 18950),
    line('c', 'Chope IPA', 7990),
  ].slice(0, count)
  await page.setViewportSize({ width, height: 900 })
  await page.addInitScript(
    ({ lines, theme }) => {
      localStorage.setItem('chopp.storefront.theme', theme)
      localStorage.setItem('chopp-delivery:cart:v1', JSON.stringify({ v: 1, lines }))
    },
    { lines, theme },
  )
  await page.route('**/api/catalog', (route) => route.fulfill({ json: catalog }))
  await page.goto('/')
  await page.getByTestId('cart-fab').click()
  const panel = page.getByTestId('cart-panel')
  await expect(panel.getByRole('listitem').first()).toBeVisible()
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY)
        .map((a) => a.finished.catch(() => {})),
    )
  })
  return panel
}

/** Bordas esquerda/direita (x) e largura, em px, dos elementos que não podem se mover. */
async function snapshot(panel: Locator) {
  return panel.evaluate((root) => {
    const box = (el: Element | null) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { left: r.left, right: r.right, width: r.width }
    }
    const rows = [...root.querySelectorAll('li')].filter((li) => li.querySelector('button'))
    return {
      dialog: box(root),
      rows: rows.map((li) => ({
        remove: box(li.querySelector('button[aria-label^="Remover"]')),
        minus: box(li.querySelector('button[aria-label^="Diminuir"]')),
        plus: box(li.querySelector('button[aria-label^="Aumentar"]')),
        stepper: box(li.querySelector('fieldset')),
        subtotal: box(li.querySelector('span[class*="subtotal"]')),
      })),
      total: box(root.querySelector('[data-testid="cart-total"]')),
    }
  })
}

const near = (a: number, b: number) => Math.abs(a - b) <= 0.5

for (const width of [320, 390, 768, 1440])
  for (const theme of ['light', 'dark'])
    for (const count of [1, 3])
      test(`quantidades não deslocam elementos — ${width}px ${theme} ${count} produto(s)`, async ({
        page,
      }) => {
        const panel = await open(page, width, theme, count)
        const first = panel.getByRole('listitem').first()
        const initial = await snapshot(panel)

        for (const quantity of [2, 9, 10, 99, 1]) {
          // Ajusta pelo botão "+" / "−" até o alvo, sempre medindo a cada passo.
          const current = Number(
            (await first.locator('output').first().innerText()).replace(/\D/g, ''),
          )
          const button = first.getByRole('button', {
            name: quantity > current ? /Aumentar/ : /Diminuir/,
          })
          for (let n = current; n !== quantity; n += quantity > current ? 1 : -1) {
            await button.click()
            const now = await snapshot(panel)
            // Bordas fixas: lixeira, borda direita do subtotal, stepper, caixa do painel.
            expect(now.dialog?.width, `painel @${n}`).toBeCloseTo(initial.dialog?.width ?? 0, 0)
            for (const [i, row] of now.rows.entries()) {
              const base = initial.rows[i]
              expect(near(row.remove?.left ?? 0, base.remove?.left ?? 0), `lixeira @${n}`).toBe(
                true,
              )
              expect(
                near(row.subtotal?.right ?? 0, base.subtotal?.right ?? 0),
                `subtotal @${n}`,
              ).toBe(true)
              expect(near(row.minus?.left ?? 0, base.minus?.left ?? 0), `menos @${n}`).toBe(true)
              expect(near(row.stepper?.left ?? 0, base.stepper?.left ?? 0), `stepper @${n}`).toBe(
                true,
              )
              expect(
                near(row.stepper?.width ?? 0, base.stepper?.width ?? 0),
                `larg stepper @${n}`,
              ).toBe(true)
            }
            expect(near(now.total?.right ?? 0, initial.total?.right ?? 0), `total @${n}`).toBe(true)
          }
        }
        // Sem rolagem horizontal em nenhum nível.
        const overflow = await panel.evaluate((root) => {
          const body = root.querySelector('[aria-label="Produtos do pedido"]') as HTMLElement
          return {
            body: body.scrollWidth - body.clientWidth,
            doc: document.documentElement.scrollWidth - innerWidth,
          }
        })
        expect(overflow.body).toBeLessThanOrEqual(0)
        expect(overflow.doc).toBeLessThanOrEqual(0)
      })
