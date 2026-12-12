import React, {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'

import ResizeHandles from '../ResizeHandles/ResizeHandles'
import { corners, InitialAnimationValue } from '../../utils/constants'
import type { Corner } from '../../utils/constants'
import type { GridItem, GridStackProps } from '../../types/types'
import { collisionModeType, dragModeType, overlayAnchorType } from '../../types/useGrid.types'
import { compactUp, normalizeLayout, resolveCollision } from '../../utils/collision'
import styles from './GridStack.module.css'

// ─── Constants ───────────────────────────────────────────────────────────────

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

const EMPTY_PROPS: Record<string, any> = Object.freeze({}) as Record<string, any>
/** Pointer travel (px) before a press becomes a drag, so clicks inside widgets keep working. */
const ACTIVATION_DISTANCE = 4
const AUTO_SCROLL_EDGE = 56
const AUTO_SCROLL_MAX_SPEED = 18
/** Push feedback (roll / hit) is skipped beyond this many moved items per frame. */
const MAX_PUSH_EFFECTS = 24
const NO_DRAG_SELECTOR = 'input, textarea, select, option, [contenteditable="true"], [data-gs-no-drag]'
const MIN_GRID_HEIGHT = 200

// ─── Types ───────────────────────────────────────────────────────────────────

type Metrics = {
  width: number
  colWidth: number
  rowHeight: number
  marginX: number
  marginY: number
  padX: number
  padY: number
}

type Interaction = {
  type: 'drag' | 'resize'
  id: string
  pointerId: number
  started: boolean
  startX: number
  startY: number
  clientX: number
  clientY: number
  grabX: number
  grabY: number
  corner: Corner
  orig: GridItem
  el: HTMLElement | null
  /** Committed layout when the interaction started: every preview is resolved from it. */
  base: GridItem[]
  preview: GridItem[]
  targetKey: string
  overTrash: boolean
  scrollParent: HTMLElement | null
}

// ─── Pure helpers ────────────────────────────────────────────────────────────

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min))

const toNumber = (value: unknown, fallback = 0) => {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

const itemId = (item: Partial<GridItem>) => String(item.i ?? item.id ?? '')

const signature = (layout: ReadonlyArray<GridItem>) =>
  layout
    .map((n) => `${n.i}:${n.x},${n.y},${n.w},${n.h}${n.static ? 's' : ''}`)
    .sort()
    .join('|')

const slotLeft = (m: Metrics, x: number) => Math.round(m.padX + x * (m.colWidth + m.marginX))
const slotTop = (m: Metrics, y: number) => Math.round(m.padY + y * (m.rowHeight + m.marginY))
const slotWidth = (m: Metrics, w: number) => Math.round(m.colWidth * w + m.marginX * Math.max(0, w - 1))
const slotHeight = (m: Metrics, h: number) => Math.round(m.rowHeight * h + m.marginY * Math.max(0, h - 1))

const translate = (x: number, y: number) => `translate3d(${x}px, ${y}px, 0)`

const computeMetrics = (
  width: number,
  cols: number,
  rowHeight: number,
  marginX: number,
  marginY: number,
  padX: number,
  padY: number,
): Metrics => {
  const usable = Math.max(1, width - padX * 2 - marginX * Math.max(0, cols - 1))
  return {
    width,
    colWidth: Math.max(8, usable / Math.max(1, cols)),
    rowHeight,
    marginX,
    marginY,
    padX,
    padY,
  }
}

const prefersReducedMotion = () => {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  } catch {
    return false
  }
}

const isScrollable = (el: HTMLElement) => {
  const style = getComputedStyle(el)
  return /(auto|scroll|overlay)/.test(style.overflowY) && el.scrollHeight > el.clientHeight
}

const findScrollParent = (el: HTMLElement | null): HTMLElement | null => {
  let node = el?.parentElement ?? null
  while (node && node !== document.body) {
    if (isScrollable(node)) return node
    node = node.parentElement
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement
}

const pointInRect = (x: number, y: number, rect: DOMRect | null | undefined) =>
  !!rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom

// ─── Memoized pieces ─────────────────────────────────────────────────────────

/** Widget content: only re-renders when its component or props change. */
const MemoizedContent = memo(function MemoizedContent({
  ItemComp,
  componentProps,
  fallback,
}: {
  ItemComp: React.ComponentType<any> | null
  componentProps: Record<string, any>
  fallback: string
}) {
  if (!ItemComp) return <div className={styles.fallback}>{fallback}</div>
  return <ItemComp {...componentProps} />
})

interface GridItemNodeProps {
  nodeId: string
  left: number
  top: number
  width: number
  height: number
  transition: string
  className: string
  radio: number
  isStatic: boolean
  isResizable: boolean
  ItemComp: React.ComponentType<any> | null
  componentProps: Record<string, any>
  title: string
  showTitle: boolean
  renderTitle?: (title: string, id: string) => React.ReactNode
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void
  onResizePointerDown: (e: React.PointerEvent, corner: Corner) => void
  registerRef: (el: HTMLDivElement | null) => void
}

/**
 * One grid cell. All props are primitives or stable references, so the default
 * shallow comparison skips every item whose box did not change.
 */
const GridItemNode = memo(function GridItemNode({
  nodeId,
  left,
  top,
  width,
  height,
  transition,
  className,
  radio,
  isStatic,
  isResizable,
  ItemComp,
  componentProps,
  title,
  showTitle,
<<<<<<< HEAD
=======
  renderTitle,
>>>>>>> 4c68004 (feat: update GridStack to version 1.3.1 and add title rendering options)
  onPointerDown,
  onResizePointerDown,
  registerRef,
}: GridItemNodeProps) {
  return (
    <div
      ref={registerRef}
      className={className}
      data-grid-id={nodeId}
      onPointerDown={onPointerDown}
      style={{
        transform: translate(left, top),
        width,
        height,
        transition,
        borderRadius: radio,
      }}
    >
      {showTitle && (
        // Floats on the top edge: it never takes height from the widget.
<<<<<<< HEAD
        <span className={styles.title} title={title}>{title}</span>
=======
        <span className={styles.title} title={title}>
          {renderTitle ? renderTitle(title, nodeId) : title}
        </span>
>>>>>>> 4c68004 (feat: update GridStack to version 1.3.1 and add title rendering options)
      )}
      <div className={styles.gridItemInner} style={{ borderRadius: radio }}>
        <div className={styles.content}>
          <MemoizedContent ItemComp={ItemComp} componentProps={componentProps} fallback={title} />
        </div>
        {isResizable && !isStatic && (
          <ResizeHandles corners={corners as Corner[]} onPointerDown={onResizePointerDown} radio={radio} />
        )}
      </div>
    </div>
  )
})

// ─── Component ───────────────────────────────────────────────────────────────

/**
 * GridStack: interactive grid layout with drag, resize, collision handling and
 * an optional remove zone.
 *
 * Interaction model: the dragged element follows the pointer through direct
 * style writes (one per animation frame, no React render). React only renders
 * when the target cell changes, and only the items whose box changed.
 */
export default function GridStack(props: Readonly<GridStackProps>) {
  const {
    items = [],
    cols = 12,
    rowHeight = 30,
    margin = [20, 20],
    containerPadding = [0, 0],
    isDraggable = true,
    isResizable = true,
    preventCollision = true,
    onLayoutChange,
    componentMap = {},
    dragMode = dragModeType.overlay,
    collisionMode = collisionModeType.push,
    animation = InitialAnimationValue,
    allowOverlapDuringDrag = false,
    animateOnDrop = true,
    overlayAnchor = overlayAnchorType.grab,
    showGrid = false,
    enableRollOnPush = false,
    rollAngleMax = 20,
    rollDuration = 320,
    rollStagger = 30,
    enableHitOnPush = false,
    hitMultiplier = 1.06,
    hitDuration = 160,
    hitThresholdPx = 6,
    sticky = false,
    radio = 15,
    dragOverlayOffset,
    removable = false,
    onRemove,
    removeZoneLabel = 'Drop here to remove',
    removeZoneRef,
    onDragStart,
    onDragStop,
    showTitles = false,
<<<<<<< HEAD
=======
    renderTitle,
>>>>>>> 4c68004 (feat: update GridStack to version 1.3.1 and add title rendering options)
  } = props

  const marginX = toNumber(margin?.[0], 0)
  const marginY = toNumber(margin?.[1], 0)
  const padX = toNumber(containerPadding?.[0], 0)
  const padY = toNumber(containerPadding?.[1], 0)
  const safeRowHeight = toNumber(rowHeight, 30)
  const offsetX = toNumber(dragOverlayOffset?.x, 0)
  const offsetY = toNumber(dragOverlayOffset?.y, 0)

  const reducedMotion = useMemo(prefersReducedMotion, [])
  const duration = reducedMotion ? 0 : Math.max(0, toNumber(animation?.duration, InitialAnimationValue.duration))
  const easing = animation?.easing || InitialAnimationValue.easing
  const allowOverlap =
    allowOverlapDuringDrag || !preventCollision || collisionMode === collisionModeType.none

  // ── Layout state ──────────────────────────────────────────────────────────

  const normalizedItems = useMemo(
    () => normalizeLayout(items as GridItem[], cols, { sticky }),
    [items, cols, sticky],
  )

  const [layout, setLayout] = useState<GridItem[]>(normalizedItems)
  const [preview, setPreview] = useState<GridItem[] | null>(null)
  const [active, setActive] = useState<{ id: string; type: 'drag' | 'resize' } | null>(null)
  const [settlingId, setSettlingId] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [overTrash, setOverTrash] = useState(false)
  const [containerWidth, setContainerWidth] = useState(0)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const trashRef = useRef<HTMLDivElement | null>(null)
  const layoutRef = useRef(layout)
  const elementsRef = useRef(new Map<string, HTMLDivElement>())
  const refCallbacksRef = useRef(new Map<string, (el: HTMLDivElement | null) => void>())
  const interactionRef = useRef<Interaction | null>(null)
  const rafRef = useRef(0)
  const settleTimerRef = useRef(0)
  const listenersRef = useRef<(() => void) | null>(null)

  layoutRef.current = layout

  // `renderTitle` is read through a ref so an inline function does not
  // invalidate the memoized items on every parent render.
  const renderTitleRef = useRef(renderTitle)
  renderTitleRef.current = renderTitle
  const stableRenderTitle = useCallback(
    (title: string, id: string) => renderTitleRef.current?.(title, id),
    [],
  )
  const hasRenderTitle = !!renderTitle

  const metrics = useMemo(
    () => computeMetrics(containerWidth, cols, safeRowHeight, marginX, marginY, padX, padY),
    [containerWidth, cols, safeRowHeight, marginX, marginY, padX, padY],
  )
  const metricsRef = useRef(metrics)
  metricsRef.current = metrics

  // Latest props for the window listeners (they are bound once per interaction).
  const latest = useRef({
    cols, collisionMode, allowOverlap, sticky, removable, onRemove, onLayoutChange, onDragStart,
    onDragStop, removeZoneRef, items, duration, easing, animateOnDrop, offsetX, offsetY,
    enableRollOnPush, rollAngleMax, rollDuration, rollStagger, enableHitOnPush, hitMultiplier,
    hitDuration, hitThresholdPx, overlayAnchor,
  })
  latest.current = {
    cols, collisionMode, allowOverlap, sticky, removable, onRemove, onLayoutChange, onDragStart,
    onDragStop, removeZoneRef, items, duration, easing, animateOnDrop, offsetX, offsetY,
    enableRollOnPush, rollAngleMax, rollDuration, rollStagger, enableHitOnPush, hitMultiplier,
    hitDuration, hitThresholdPx, overlayAnchor,
  }

  // ── External items → internal layout ─────────────────────────────────────

  useIsoLayoutEffect(() => {
    if (signature(normalizedItems) === signature(layoutRef.current)) return
    // The parent replaced the items while an interaction was running: the
    // interaction's base is stale, so drop it instead of committing it.
    if (interactionRef.current) {
      listenersRef.current?.()
      interactionRef.current = null
      setActive(null)
      setPreview(null)
      setOverTrash(false)
    }
    layoutRef.current = normalizedItems
    setLayout(normalizedItems)
  }, [normalizedItems])

  // ── Container measurement ────────────────────────────────────────────────

  useIsoLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    setContainerWidth(el.clientWidth)

    let frame = 0
    const observer = new ResizeObserver((entries) => {
      const width = Math.round(entries[0]?.contentRect.width ?? el.clientWidth)
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setContainerWidth(width))
    })
    observer.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [])

  // Keep the background grid aligned with the cell math.
  useIsoLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    el.style.setProperty('--gs-cell-w', `${metrics.colWidth + metrics.marginX}px`)
    el.style.setProperty('--gs-cell-h', `${metrics.rowHeight + metrics.marginY}px`)
    el.style.setProperty('--gs-offset-x', `${metrics.padX}px`)
    el.style.setProperty('--gs-offset-y', `${metrics.padY}px`)
  }, [metrics])

  // ── Commit helpers ───────────────────────────────────────────────────────

  const commitLayout = useCallback((next: GridItem[]) => {
    if (signature(next) === signature(layoutRef.current)) return false
    layoutRef.current = next
    setLayout(next)
    latest.current.onLayoutChange?.(next)
    return true
  }, [])

  const itemData = useCallback((id: string): GridItem => {
    const found = (latest.current.items as GridItem[]).find((it) => itemId(it) === id)
    const node = layoutRef.current.find((n) => n.i === id)
    return { ...(found ?? {}), ...(node ?? {}), i: id } as GridItem
  }, [])

  // ── Push feedback (roll / hit) via the Web Animations API ────────────────

  const playPushEffects = useCallback((before: GridItem[], after: GridItem[], movingId: string) => {
    const p = latest.current
    if ((!p.enableRollOnPush && !p.enableHitOnPush) || p.duration === 0) return
    const m = metricsRef.current
    const prev = new Map(before.map((n) => [n.i, n]))
    let count = 0
    for (const node of after) {
      if (node.i === movingId || count >= MAX_PUSH_EFFECTS) continue
      const old = prev.get(node.i)
      if (!old) continue
      const dy = (node.y - old.y) * (m.rowHeight + m.marginY)
      const dx = (node.x - old.x) * (m.colWidth + m.marginX)
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue
      const inner = elementsRef.current.get(node.i)?.firstElementChild as HTMLElement | null
      if (!inner?.animate) continue
      const delay = count * p.rollStagger
      count += 1

      if (p.enableRollOnPush) {
        const angle = clamp((dy !== 0 ? Math.sign(dy) : Math.sign(dx)) * p.rollAngleMax * 0.5, -p.rollAngleMax, p.rollAngleMax)
        const axis = Math.abs(dy) >= Math.abs(dx) ? 'rotateX' : 'rotateY'
        inner.animate(
          [
            { transform: 'perspective(800px) rotateX(0deg)' },
            { transform: `perspective(800px) ${axis}(${angle}deg)` },
            { transform: 'perspective(800px) rotateX(0deg)' },
          ],
          { duration: p.rollDuration, delay, easing: 'cubic-bezier(.2,.9,.25,1)' },
        )
      }
      if (p.enableHitOnPush && Math.hypot(dx, dy) >= p.hitThresholdPx) {
        inner.animate(
          [{ scale: '1' }, { scale: String(p.hitMultiplier) }, { scale: '1' }],
          { duration: p.hitDuration, delay, easing: 'ease-out', composite: 'add' },
        )
      }
    }
  }, [])

  // ── Interaction core ─────────────────────────────────────────────────────

  const applyCandidate = useCallback((it: Interaction, candidate: GridItem) => {
    const key = `${candidate.x},${candidate.y},${candidate.w},${candidate.h}`
    if (key === it.targetKey) return
    it.targetKey = key
    const p = latest.current
    const result = resolveCollision(it.base, candidate, {
      cols: p.cols,
      collisionMode: p.collisionMode,
      allowOverlap: p.allowOverlap,
      sticky: p.sticky,
    })
    // Rejected (e.g. a static item is in the way): keep the last valid preview.
    if (!result.success) return
    const before = it.preview
    it.preview = result.layout
    setPreview(result.layout)
    playPushEffects(before, result.layout, it.id)
  }, [playPushEffects])

  const isOverRemoveZone = useCallback((x: number, y: number) => {
    const p = latest.current
    if (!p.removable) return false
    const external = p.removeZoneRef?.current ?? null
    return (
      pointInRect(x, y, trashRef.current?.getBoundingClientRect()) ||
      pointInRect(x, y, external?.getBoundingClientRect())
    )
  }, [])

  const autoScroll = useCallback((it: Interaction) => {
    const parent = it.scrollParent
    if (!parent || it.overTrash) return false
    const isRoot = parent === document.scrollingElement || parent === document.documentElement
    const top = isRoot ? 0 : parent.getBoundingClientRect().top
    const bottom = isRoot ? window.innerHeight : parent.getBoundingClientRect().bottom
    let speed = 0
    if (it.clientY < top + AUTO_SCROLL_EDGE) speed = -((top + AUTO_SCROLL_EDGE - it.clientY) / AUTO_SCROLL_EDGE)
    else if (it.clientY > bottom - AUTO_SCROLL_EDGE) speed = (it.clientY - (bottom - AUTO_SCROLL_EDGE)) / AUTO_SCROLL_EDGE
    if (speed === 0) return false
    const before = parent.scrollTop
    parent.scrollTop = before + clamp(speed, -1, 1) * AUTO_SCROLL_MAX_SPEED
    return parent.scrollTop !== before
  }, [])

  const tick = useCallback(() => {
    rafRef.current = 0
    const it = interactionRef.current
    const container = containerRef.current
    if (!it?.started || !container) return
    const m = metricsRef.current
    const p = latest.current
    const rect = container.getBoundingClientRect()

    if (it.type === 'drag') {
      const left = it.clientX - rect.left - it.grabX + p.offsetX
      const top = it.clientY - rect.top - it.grabY + p.offsetY
      if (it.el) it.el.style.transform = translate(left, top)

      const overZone = isOverRemoveZone(it.clientX, it.clientY)
      if (overZone !== it.overTrash) {
        it.overTrash = overZone
        setOverTrash(overZone)
        const external = p.removeZoneRef?.current
        if (external) external.toggleAttribute('data-gs-over', overZone)
        if (overZone) {
          const without = it.base.filter((n) => n.i !== it.id)
          const next = p.sticky ? compactUp(without, p.cols) : without
          it.preview = next
          it.targetKey = ''
          setPreview(next)
        }
      }

      if (!overZone) {
        const x = clamp(Math.round((left - m.padX) / (m.colWidth + m.marginX)), 0, Math.max(0, p.cols - it.orig.w))
        const y = Math.max(0, Math.round((top - m.padY) / (m.rowHeight + m.marginY)))
        applyCandidate(it, { ...it.orig, x, y })
      }
    } else {
      const o = it.orig
      const dx = it.clientX - it.startX
      const dy = it.clientY - it.startY
      const left0 = slotLeft(m, o.x)
      const top0 = slotTop(m, o.y)
      const w0 = slotWidth(m, o.w)
      const h0 = slotHeight(m, o.h)
      const maxRight = m.width - m.padX
      let left = left0
      let top = top0
      let width = w0
      let height = h0

      if (it.corner.includes('e')) width = clamp(w0 + dx, m.colWidth, maxRight - left0)
      if (it.corner.includes('w')) {
        width = clamp(w0 - dx, m.colWidth, left0 + w0 - m.padX)
        left = left0 + w0 - width
      }
      if (it.corner.includes('s')) height = Math.max(m.rowHeight, h0 + dy)
      if (it.corner.includes('n')) {
        height = clamp(h0 - dy, m.rowHeight, top0 + h0 - m.padY)
        top = top0 + h0 - height
      }

      if (it.el) {
        it.el.style.transform = translate(left, top)
        it.el.style.width = `${width}px`
        it.el.style.height = `${height}px`
      }

      const w = clamp(Math.round((width + m.marginX) / (m.colWidth + m.marginX)), 1, p.cols)
      const h = Math.max(1, Math.round((height + m.marginY) / (m.rowHeight + m.marginY)))
      const x = it.corner.includes('w') ? clamp(o.x + o.w - w, 0, p.cols - w) : clamp(o.x, 0, p.cols - w)
      const y = it.corner.includes('n') ? Math.max(0, o.y + o.h - h) : o.y
      applyCandidate(it, { ...o, x, y, w, h })
    }

    if (autoScroll(it)) rafRef.current = requestAnimationFrame(tick)
  }, [applyCandidate, autoScroll, isOverRemoveZone])

  const schedule = useCallback(() => {
    if (!rafRef.current) rafRef.current = requestAnimationFrame(tick)
  }, [tick])

  /** Animate an element from wherever it is to its slot, then release it. */
  const settle = useCallback((id: string, el: HTMLElement | null, node: GridItem | undefined, animate: boolean) => {
    const m = metricsRef.current
    const p = latest.current
    if (el && node) {
      const ms = animate ? p.duration : 0
      el.style.transition = ms > 0
        ? `transform ${ms}ms ${p.easing}, width ${ms}ms ${p.easing}, height ${ms}ms ${p.easing}, scale 180ms ease`
        : 'none'
      el.style.transform = translate(slotLeft(m, node.x), slotTop(m, node.y))
      el.style.width = `${slotWidth(m, node.w)}px`
      el.style.height = `${slotHeight(m, node.h)}px`
    }
    window.clearTimeout(settleTimerRef.current)
    setSettlingId(id)
    settleTimerRef.current = window.setTimeout(() => setSettlingId(null), (animate ? p.duration : 0) + 60)
  }, [])

  const finishInteraction = useCallback((cancelled: boolean) => {
    const it = interactionRef.current
    listenersRef.current?.()
    listenersRef.current = null
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }
    if (!it) return
    interactionRef.current = null
    document.body.style.removeProperty('user-select')
    document.body.style.removeProperty('-webkit-user-select')
    latest.current.removeZoneRef?.current?.removeAttribute('data-gs-over')

    if (!it.started) return

    // The click the browser fires after the drop must not reach what is inside
    // the widget (links, buttons): swallow it once, in the capture phase.
    const swallowClick = (ev: Event) => {
      ev.stopImmediatePropagation()
      ev.preventDefault()
      window.removeEventListener('click', swallowClick, true)
    }
    window.addEventListener('click', swallowClick, true)
    window.setTimeout(() => window.removeEventListener('click', swallowClick, true), 80)

    // Bring the preview up to date with the final pointer position.
    if (!cancelled) {
      interactionRef.current = it
      tick()
      interactionRef.current = null
      cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }

    const p = latest.current

    if (!cancelled && it.overTrash) {
      const data = itemData(it.id)
      const remaining = it.preview
      const commitRemoval = () => {
        setRemovingId(null)
        setActive(null)
        setPreview(null)
        setOverTrash(false)
        const keep = p.onRemove?.(data) === false
        if (keep) {
          settle(it.id, it.el, it.base.find((n) => n.i === it.id), true)
          return
        }
        commitLayout(remaining)
        p.onDragStop?.(data, remaining)
      }
      setRemovingId(it.id)
      const anim = it.el?.animate && p.duration > 0
        ? it.el.animate(
          [{ opacity: 1, scale: '1' }, { opacity: 0, scale: '0.85' }],
          { duration: Math.max(120, p.duration * 0.6), easing: 'ease-in', fill: 'forwards' },
        )
        : null
      if (anim) anim.finished.then(commitRemoval, commitRemoval)
      else commitRemoval()
      return
    }

    const final = cancelled ? it.base : it.preview
    const node = final.find((n) => n.i === it.id)
    settle(it.id, it.el, node, cancelled || p.animateOnDrop)
    setActive(null)
    setPreview(null)
    setOverTrash(false)
    if (!cancelled) commitLayout(final)
    p.onDragStop?.(itemData(it.id), cancelled ? it.base : final)
  }, [commitLayout, itemData, settle, tick])

  const startInteraction = useCallback((it: Interaction) => {
    it.started = true
    it.scrollParent = findScrollParent(containerRef.current)
    document.getSelection?.()?.removeAllRanges()
    document.body.style.setProperty('user-select', 'none')
    document.body.style.setProperty('-webkit-user-select', 'none')
    window.clearTimeout(settleTimerRef.current)
    setSettlingId(null)
    if (it.el) it.el.style.transition = 'none'
    setActive({ id: it.id, type: it.type })
    setPreview(it.base)
    latest.current.onDragStart?.(itemData(it.id))
  }, [itemData])

  const beginInteraction = useCallback((
    type: 'drag' | 'resize',
    node: GridItem,
    e: ReactPointerEvent,
    corner: Corner,
  ) => {
    const container = containerRef.current
    if (!container || interactionRef.current) return
    const m = metricsRef.current
    const rect = container.getBoundingClientRect()
    const left = slotLeft(m, node.x)
    const top = slotTop(m, node.y)
    const anchor = latest.current.overlayAnchor

    let grabX = e.clientX - rect.left - left
    let grabY = e.clientY - rect.top - top
    if (anchor === overlayAnchorType.center) {
      grabX = slotWidth(m, node.w) / 2
      grabY = slotHeight(m, node.h) / 2
    } else if (anchor === overlayAnchorType.pointer) {
      grabX = 0
      grabY = 0
    }

    const it: Interaction = {
      type,
      id: node.i,
      pointerId: e.pointerId,
      started: false,
      startX: e.clientX,
      startY: e.clientY,
      clientX: e.clientX,
      clientY: e.clientY,
      grabX,
      grabY,
      corner,
      orig: { ...node },
      el: elementsRef.current.get(node.i) ?? null,
      base: layoutRef.current,
      preview: layoutRef.current,
      targetKey: `${node.x},${node.y},${node.w},${node.h}`,
      overTrash: false,
      scrollParent: null,
    }
    interactionRef.current = it

    const onMove = (ev: PointerEvent) => {
      const current = interactionRef.current
      if (!current || ev.pointerId !== current.pointerId) return
      current.clientX = ev.clientX
      current.clientY = ev.clientY
      if (!current.started) {
        const distance = Math.hypot(ev.clientX - current.startX, ev.clientY - current.startY)
        if (current.type === 'drag' && distance < ACTIVATION_DISTANCE) return
        startInteraction(current)
      }
      if (ev.cancelable) ev.preventDefault()
      schedule()
    }
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== interactionRef.current?.pointerId) return
      finishInteraction(false)
    }
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== interactionRef.current?.pointerId) return
      finishInteraction(true)
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') finishInteraction(true)
    }
    const onBlur = () => finishInteraction(true)
    // No text selection while a drag / resize is running.
    const onSelectStart = (ev: Event) => {
      if (interactionRef.current?.started) ev.preventDefault()
    }

    window.addEventListener('selectstart', onSelectStart)
    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey)
    window.addEventListener('blur', onBlur)
    listenersRef.current = () => {
      window.removeEventListener('selectstart', onSelectStart)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', onBlur)
    }

    if (type === 'resize') startInteraction(it)
  }, [finishInteraction, schedule, startInteraction])

  // Stop everything on unmount.
  useEffect(() => () => {
    listenersRef.current?.()
    cancelAnimationFrame(rafRef.current)
    window.clearTimeout(settleTimerRef.current)
    if (interactionRef.current) {
      document.body.style.removeProperty('user-select')
      document.body.style.removeProperty('-webkit-user-select')
    }
  }, [])

  // ── Stable handlers (one per grid, not per item) ─────────────────────────

  const handleItemPointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggable || e.button !== 0 || interactionRef.current) return
    const target = e.target as HTMLElement | null
    if (target?.closest('[data-resize-handle]') || target?.closest(NO_DRAG_SELECTOR)) return
    const id = e.currentTarget.dataset.gridId
    const node = layoutRef.current.find((n) => n.i === id)
    if (!node || node.static) return
    beginInteraction('drag', node, e, 'se')
  }, [beginInteraction, isDraggable])

  const handleResizePointerDown = useCallback((e: React.PointerEvent, corner: Corner) => {
    if (!isResizable || e.button !== 0) return
    e.stopPropagation()
    if (interactionRef.current) return
    const host = (e.currentTarget as HTMLElement).closest('[data-grid-id]') as HTMLElement | null
    const node = layoutRef.current.find((n) => n.i === host?.dataset.gridId)
    if (!node || node.static) return
    beginInteraction('resize', node, e as ReactPointerEvent, corner)
  }, [beginInteraction, isResizable])

  // Links and images start a native drag that cancels the pointer stream and
  // navigates when dropped on the tab bar; block it unless it is intentional.
  const handleNativeDragStart = useCallback((e: React.DragEvent) => {
    if (!isDraggable && !isResizable) return
    const target = e.target as HTMLElement | null
    if (target?.closest?.('[draggable="true"]')) return
    e.preventDefault()
  }, [isDraggable, isResizable])

  const getRefCallback = useCallback((id: string) => {
    const cache = refCallbacksRef.current
    let cb = cache.get(id)
    if (!cb) {
      cb = (el: HTMLDivElement | null) => {
        if (el) elementsRef.current.set(id, el)
        else elementsRef.current.delete(id)
      }
      cache.set(id, cb)
    }
    return cb
  }, [])

  // ── Render data ──────────────────────────────────────────────────────────

  const itemsById = useMemo(() => {
    const map = new Map<string, GridItem>()
    for (const it of items as GridItem[]) map.set(itemId(it), it)
    return map
  }, [items])

  const display = preview ?? layout
  const displayById = useMemo(() => new Map(display.map((n) => [n.i, n])), [display])
  const activeId = active?.id ?? null
  const activeType = active?.type ?? null
  const target = activeId && !overTrash ? displayById.get(activeId) ?? null : null

  const rows = display.reduce((max, n) => Math.max(max, n.y + n.h), 0)
  const gridHeight = Math.max(
    MIN_GRID_HEIGHT,
    padY * 2 + rows * (safeRowHeight + marginY) - (rows > 0 ? marginY : 0),
  )

  const moveTransition = duration > 0
    ? `transform ${duration}ms ${easing}, width ${duration}ms ${easing}, height ${duration}ms ${easing}, scale 180ms ease`
    : 'none'

  const measured = containerWidth > 0

  return (
    <div
      ref={containerRef}
      className={[
        styles.container,
        showGrid ? styles.showGrid : '',
        activeId ? styles.interacting : '',
      ].filter(Boolean).join(' ')}
      data-drag-mode={dragMode}
      onDragStart={handleNativeDragStart}
    >
      <div
        className={styles.grid}
        style={{ height: gridHeight, transition: duration > 0 ? `height ${duration}ms ${easing}` : 'none' }}
      >
        {target && (
          <div
            className={styles.placeholder}
            aria-hidden="true"
            data-drop-indicator
            style={{
              transform: translate(slotLeft(metrics, target.x), slotTop(metrics, target.y)),
              width: slotWidth(metrics, target.w),
              height: slotHeight(metrics, target.h),
              borderRadius: radio,
              transition: moveTransition,
            }}
          />
        )}

        {measured && layout.map((node) => {
          const id = node.i
          const isActive = id === activeId
          const box = (isActive ? null : displayById.get(id)) ?? node
          const data = itemsById.get(id)
          const isDragging = isActive && activeType === 'drag'
          const className = [
            styles.gridItem,
            node.static ? styles.static : '',
            isDragging ? styles.dragging : '',
            isActive && activeType === 'resize' ? styles.resizing : '',
            isDragging && overTrash ? styles.overTrash : '',
            id === settlingId ? styles.settling : '',
            id === removingId ? styles.removing : '',
            isDraggable && !node.static ? styles.draggable : '',
          ].filter(Boolean).join(' ')

          return (
            <GridItemNode
              key={id}
              nodeId={id}
              left={slotLeft(metrics, box.x)}
              top={slotTop(metrics, box.y)}
              width={slotWidth(metrics, box.w)}
              height={slotHeight(metrics, box.h)}
              transition={isActive ? 'none' : moveTransition}
              className={className}
              radio={radio}
              isStatic={!!node.static}
              isResizable={isResizable}
              ItemComp={(componentMap[id] as React.ComponentType<any> | undefined) ?? null}
              componentProps={data?.component ?? EMPTY_PROPS}
              title={data?.title || id}
              showTitle={showTitles}
<<<<<<< HEAD
=======
              renderTitle={hasRenderTitle ? stableRenderTitle : undefined}
>>>>>>> 4c68004 (feat: update GridStack to version 1.3.1 and add title rendering options)
              onPointerDown={handleItemPointerDown}
              onResizePointerDown={handleResizePointerDown}
              registerRef={getRefCallback(id)}
            />
          )
        })}
      </div>

      {removable && (
        <div
          ref={trashRef}
          role="region"
          aria-label={typeof removeZoneLabel === 'string' ? removeZoneLabel : 'Remove zone'}
          aria-hidden={activeType !== 'drag'}
          className={[
            styles.trash,
            activeType === 'drag' ? styles.trashVisible : '',
            overTrash ? styles.trashActive : '',
          ].filter(Boolean).join(' ')}
          data-gs-trash
        >
          <svg className={styles.trashIcon} viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">
            <path
              d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>{removeZoneLabel}</span>
        </div>
      )}
    </div>
  )
}
