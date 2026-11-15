import { type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { CommercialPreviewContext } from '@/features/contact/CommercialPreviewContext'
import { Button } from '@/shared/ui/Button'
import { useCart } from './CartContext'
import type { CartLine } from './cart'
import { DirectOrder } from './DirectOrder'
import styles from './OrderActions.module.css'

type OrderActionsProps = {
  /** Item + variante + preço em centavos (a quantidade vem do seletor). */
  line?: Omit<CartLine, 'quantity'>
  quantity: number
  /** Contexto do pedido direto, preservado na reconferência. */
  directMessage: string
  /** Texto acessível que identifica o produto (ex.: "Brahma, Barril de 30 L"). */
  subject: string
  /** Rótulo do botão de pedido direto quando não há carrinho (ex.: "Pedir"). */
  legacyLabel: ReactNode
  className?: string
}

/**
 * "Adicionar ao pedido" (principal) e "Pedir só este pelo WhatsApp" (secundário).
 * Fora de um CartProvider, só existe o pedido direto.
 */
export function OrderActions({
  line,
  quantity,
  directMessage,
  subject,
  legacyLabel,
  className,
}: OrderActionsProps) {
  const cart = useCart()
  const preview = useContext(CommercialPreviewContext)
  const [added, setAdded] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  if (!cart || !line)
    return (
      <DirectOrder line={line} quantity={quantity} message={directMessage} className={className}>
        {legacyLabel}
      </DirectOrder>
    )

  const add = () => {
    cart.add({ ...line, quantity })
    setAdded(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setAdded(false), 2500)
  }

  return (
    <div className={[styles.actions, className].filter(Boolean).join(' ')}>
      <Button variant="gold" className={styles.add} disabled={preview} onClick={add}>
        <svg
          className={styles.glyph}
          viewBox="0 0 24 24"
          width="16"
          height="16"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L20 8H6.2M9 20.5h.01M17 20.5h.01"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span>
          Adicionar ao pedido
          <span className="visually-hidden">{` ${subject}`}</span>
        </span>
      </Button>
      <DirectOrder
        line={line}
        quantity={quantity}
        message={directMessage}
        className={styles.direct}
      >
        <span>
          Pedir só este pelo{' '}
          <span className={styles.external}>
            WhatsApp
            <svg
              className={styles.glyph}
              viewBox="0 0 24 24"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M15 3h6v6M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" />
            </svg>
          </span>
          <span className="visually-hidden">{` ${subject}`}</span>
        </span>
      </DirectOrder>
      <span className={styles.added} role="status">
        {added ? 'Adicionado ao pedido.' : ''}
      </span>
    </div>
  )
}
