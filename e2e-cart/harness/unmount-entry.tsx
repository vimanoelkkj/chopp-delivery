import { createRoot } from 'react-dom/client'
import { CartContext } from '@/features/cart/CartContext'
import { CartPanel } from '@/features/cart/CartPanel'

/** Monta o painel real fora do CartProvider para desmontá-lo sem passar pelo botão Fechar. */
Reflect.set(window, 'mountTestCart', () => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  root.render(
    <CartContext
      value={{
        lines: [],
        unitCount: 0,
        totalCents: 0,
        panelOpen: true,
        add() {},
        setQuantity() {},
        remove() {},
        replace() {},
        clear() {},
        openPanel() {},
        closePanel() {},
      }}
    >
      <CartPanel />
    </CartContext>,
  )
  Reflect.set(window, 'disposeTestCart', () => {
    root.unmount()
    host.remove()
  })
})
