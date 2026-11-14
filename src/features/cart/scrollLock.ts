/** Trava a viewport sem fixar o body (preserva também o header sticky e a posição no iOS). */
export function lockCartScroll(scroller: HTMLElement): () => void {
  const html = document.documentElement
  const body = document.body
  const x = window.scrollX
  const y = window.scrollY
  const width = html.getBoundingClientRect().width
  const padding = Number.parseFloat(getComputedStyle(html).paddingRight) || 0
  const remember = (style: CSSStyleDeclaration, properties: string[]) => {
    const saved = properties.map((name) => [
      name,
      style.getPropertyValue(name),
      style.getPropertyPriority(name),
    ])
    return () => {
      for (const [name, value, priority] of saved) {
        if (value) style.setProperty(name, value, priority)
        else style.removeProperty(name)
      }
    }
  }
  const restoreHtml = remember(html.style, [
    'overflow-x',
    'overflow-y',
    'padding-right',
    'overflow-anchor',
    '--cart-scrollbar-gap',
  ])
  const restoreBody = remember(body.style, ['overflow-x', 'overflow-y'])
  // Padding preserva também as unidades vw; introduzir scrollbar-gutter aqui as recalcula.
  html.style.overflowAnchor = 'none'
  html.style.overflow = 'hidden'
  // clip não cria outro scroll container para o header sticky.
  body.style.overflow = 'clip'
  const gap = Math.max(0, html.getBoundingClientRect().width - width)
  if (gap) html.style.paddingRight = `${padding + gap}px`
  html.style.setProperty('--cart-scrollbar-gap', `${gap}px`)
  window.scrollTo({ left: x, top: y, behavior: 'instant' })

  // Safari/iOS: impede pan no fundo e rubber-banding nas extremidades da lista,
  // sem bloquear o scroll interno nem o gesto de zoom com dois dedos.
  let point: { x: number; y: number } | null = null
  const start = (event: TouchEvent) => {
    point =
      event.touches.length === 1
        ? { x: event.touches[0].clientX, y: event.touches[0].clientY }
        : null
  }
  const move = (event: TouchEvent) => {
    if (!point || event.touches.length !== 1) return
    const touch = event.touches[0]
    const dx = point.x - touch.clientX
    const dy = point.y - touch.clientY
    point = { x: touch.clientX, y: touch.clientY }
    const inside = scroller.contains(event.target as Node)
    const canScroll =
      dy > 0
        ? scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1
        : dy < 0 && scroller.scrollTop > 0
    if ((!inside || Math.abs(dx) > Math.abs(dy) || !canScroll) && event.cancelable)
      event.preventDefault()
  }
  document.addEventListener('touchstart', start, { capture: true, passive: true })
  document.addEventListener('touchmove', move, { capture: true, passive: false })
  let released = false
  return () => {
    if (released) return
    released = true
    document.removeEventListener('touchstart', start, true)
    document.removeEventListener('touchmove', move, true)
    restoreHtml()
    restoreBody()
    const restoreBehavior = remember(html.style, ['scroll-behavior'])
    html.style.setProperty('scroll-behavior', 'auto', 'important')
    window.scrollTo(x, y)
    restoreBehavior()
  }
}
