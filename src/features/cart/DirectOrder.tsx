import { type ReactNode, useContext, useEffect, useId, useRef, useState } from 'react'
import { CommercialPreviewContext } from '@/features/contact/CommercialPreviewContext'
import { contact } from '@/features/contact/config'
import { describeOrderPrice } from '@/features/contact/messages'
import { WhatsAppNumberContext } from '@/features/contact/WhatsAppNumberContext'
import { formatCents } from '@/shared/lib/quantity'
import { buildWhatsAppUrl } from '@/shared/lib/whatsapp'
import { Button } from '@/shared/ui/Button'
import { fetchExpandedCatalog } from '../catalog/expanded-api'
import { type CartLine, cartSignature } from './cart'
import { buildCartMessage } from './message'
import { reconcileCart } from './reconcile'

type Check =
  | {
      status: 'checking' | 'error' | 'unavailable' | 'missing-number'
      signature: string
    }
  | {
      status: 'ready' | 'popup-blocked' | 'opened'
      signature: string
      line: CartLine
      changed: boolean
    }

/** Reutiliza a reconciliação do carrinho, inclusive na confirmação final, sem expor links antigos. */
export function DirectOrder({
  line,
  quantity,
  message,
  children,
  className,
}: {
  line?: Omit<CartLine, 'quantity'>
  quantity: number
  message: string
  children: ReactNode
  className?: string
}) {
  const preview = useContext(CommercialPreviewContext)
  const number = useContext(WhatsAppNumberContext) ?? contact.whatsappNumber
  const requested = line ? { ...line, quantity } : null
  const signature = `${cartSignature(requested ? [requested] : [])}:${message}:${number}:${preview}`
  const [check, setCheck] = useState<Check | null>(null)
  const request = useRef(0)
  const latestSignature = useRef(signature)
  latestSignature.current = signature
  const pendingWindow = useRef<Window | null>(null)
  const noticeId = useId()
  useEffect(
    () => () => {
      request.current++
      pendingWindow.current?.close()
    },
    [],
  )
  const checkedMessage = (fresh: CartLine) => {
    if (!line || fresh.unitPriceCents === line.unitPriceCents) return message
    const oldPrice = [false, true].map((cents) =>
      describeOrderPrice(line.unitPriceCents / 100, quantity, cents),
    )
    const index = oldPrice.findIndex((text) => message.includes(text))
    return index < 0
      ? buildCartMessage([fresh])
      : message.replace(
          oldPrice[index],
          describeOrderPrice(fresh.unitPriceCents / 100, quantity, index === 1),
        )
  }

  const verify = async (confirmed?: CartLine) => {
    if (preview) return
    const id = ++request.current
    if (!requested) {
      setCheck({ status: 'unavailable', signature })
      return
    }
    // Reserva a aba durante o gesto do cliente; só navega após nova consulta bem-sucedida.
    // Em caso de mudança, erro ou desmontagem, a aba vazia é fechada.
    let popup: Window | null = null
    if (confirmed) {
      if (!buildWhatsAppUrl(number, message)) {
        setCheck({ status: 'missing-number', signature })
        return
      }
      try {
        popup = window.open('about:blank', '_blank')
        if (!popup || popup.closed) throw new Error('Popup unavailable')
        popup.opener = null
        const referrer = popup.document.createElement('meta')
        referrer.name = 'referrer'
        referrer.content = 'no-referrer'
        popup.document.head.appendChild(referrer)
        pendingWindow.current = popup
      } catch {
        popup?.close()
        setCheck({
          status: 'popup-blocked',
          signature,
          line: confirmed,
          changed: confirmed.unitPriceCents !== requested.unitPriceCents,
        })
        return
      }
    }
    setCheck({ status: 'checking', signature })
    try {
      const catalog = await fetchExpandedCatalog(AbortSignal.timeout(10_000))
      const result = reconcileCart([confirmed ?? requested], catalog.expanded)
      if (id !== request.current || latestSignature.current !== signature) return
      if (confirmed && result.clean && result.lines[0] && popup && !popup.closed) {
        const url = buildWhatsAppUrl(number, checkedMessage(result.lines[0]))
        if (url) {
          try {
            popup.location.replace(url)
          } catch {
            setCheck({ status: 'popup-blocked', signature, line: result.lines[0], changed: false })
            return
          }
          popup = null
          pendingWindow.current = null
          setCheck({ status: 'opened', signature, line: result.lines[0], changed: false })
          return
        }
      }
      setCheck(
        result.lines[0]
          ? {
              status: confirmed && result.clean && popup?.closed ? 'popup-blocked' : 'ready',
              signature,
              line: result.lines[0],
              changed: !result.clean,
            }
          : { status: 'unavailable', signature },
      )
    } catch {
      if (id === request.current && latestSignature.current === signature)
        setCheck({ status: 'error', signature })
    } finally {
      popup?.close()
      if (pendingWindow.current === popup) pendingWindow.current = null
    }
  }
  const current = check?.signature === signature ? check : null
  const ready = current && 'line' in current ? current : null
  return (
    <div>
      <Button
        variant="outline"
        fullWidth
        className={className}
        onClick={() => void verify()}
        disabled={preview || current?.status === 'checking'}
        aria-describedby={noticeId}
      >
        {children}
      </Button>
      <div id={noticeId} role="status">
        {current?.status === 'checking' && 'Conferindo preço e disponibilidade…'}
        {current?.status === 'error' &&
          'Não foi possível conferir o pedido. Tente novamente antes de enviar.'}
        {current?.status === 'unavailable' &&
          'Este produto ou volume não está disponível. O pedido não pode ser enviado.'}
        {current?.status === 'missing-number' &&
          'O número do WhatsApp ainda não foi configurado. O pedido não pode ser enviado.'}
        {current?.status === 'popup-blocked' &&
          'Não foi possível abrir o WhatsApp. Permita a abertura de novas abas e tente novamente.'}
        {current?.status === 'opened' &&
          'Se o WhatsApp não abriu, tente novamente. O pedido será conferido de novo.'}
        {(current?.status === 'error' || current?.status === 'unavailable') && (
          <Button variant="outline" onClick={() => void verify()}>
            Conferir pedido novamente
          </Button>
        )}
        {ready && (
          <>
            <p>
              {ready.changed
                ? 'O preço mudou. Confira e confirme os novos valores:'
                : 'Confira seu pedido:'}
            </p>
            <p>
              {ready.line.name} — {ready.line.label}. Quantidade: {quantity}. Preço unitário:{' '}
              {formatCents(ready.line.unitPriceCents, true)}. Total:{' '}
              {formatCents(ready.line.unitPriceCents * quantity, true)}.
            </p>
            <Button disabled={preview} onClick={() => void verify(ready.line)}>
              {ready.status === 'popup-blocked' || ready.status === 'opened'
                ? 'Tentar abrir WhatsApp novamente'
                : ready.changed
                  ? 'Confirmar novos valores e abrir WhatsApp'
                  : 'Confirmar pedido e abrir WhatsApp'}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                request.current++
                setCheck(null)
              }}
            >
              Cancelar pedido direto
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
