// src/hooks/useGrid.ts
// Low-level hook for custom grid renderers. Every preview is resolved from the
// committed layout, so the result does not depend on the pointer's path.
import { useCallback, useEffect, useRef, useState } from 'react';
import { normalizeLayout, resolveCollision } from '../utils/collision';
import {
  collisionModeType,
  type DragStateType,
  overlayAnchorType,
  type PxHelpers,
  type UseGridOptions,
} from '../types/useGrid.types';
import type { GridItem, Overlay } from '../types/types';

interface PointerSnapshot {
  clientX: number;
  clientY: number;
  pointerId: number;
}

type OverlayOffset = number | { x?: number; y?: number };

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

const toNumber = (value: unknown, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const normalizeOverlayOffset = (offset?: OverlayOffset) => {
  if (typeof offset === 'number') return { x: offset, y: offset };
  return { x: toNumber(offset?.x, 0), y: toNumber(offset?.y, 0) };
};

const signature = (layout: GridItem[]) =>
  layout.map((n) => `${n.i}:${n.x},${n.y},${n.w},${n.h}`).sort().join('|');

export function useGrid({
  items = [],
  cols = 12,
  preventCollision = true,
  collisionMode = collisionModeType.push,
  dragThrottleMs = 0,
  onLayoutChange = () => {},
  allowOverlapDuringDrag = false,
  overlayAnchor = overlayAnchorType.grab,
  snapEnabled = true,
  sticky = false,
  snapThreshold = 0,
  dragOverlayOffset = 0,
}: UseGridOptions & { dragOverlayOffset?: OverlayOffset } = {}) {
  const overlayOffset = normalizeOverlayOffset(dragOverlayOffset);
  const allowOverlap =
    allowOverlapDuringDrag || !preventCollision || collisionMode === collisionModeType.none;

  const [layout, setLayout] = useState<GridItem[]>(() =>
    normalizeLayout(items || [], cols, { sticky })
  );
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const overlayRef = useRef<Overlay | null>(null);
  const dragState = useRef<DragStateType | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastThrottleRef = useRef(0);

  const publishOverlay = useCallback((next: Overlay | null) => {
    overlayRef.current = next;
    setOverlay(next);
  }, []);

  // External items → internal layout (skips our own commits echoed back).
  useEffect(() => {
    const next = normalizeLayout(items || [], cols, { sticky });
    if (signature(next) === signature(layoutRef.current)) return;
    layoutRef.current = next;
    setLayout(next);
  }, [items, cols, sticky]);

  useEffect(
    () => () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    },
    []
  );

  const commitLayout = useCallback(
    (nextLayout: GridItem[]) => {
      const fixed = normalizeLayout(nextLayout, cols, { sticky });
      layoutRef.current = fixed;
      setLayout(fixed);
      onLayoutChange(fixed);
    },
    [cols, onLayoutChange, sticky]
  );

  const schedule = useCallback(
    (fn: () => void) => {
      if (dragThrottleMs > 0) {
        const now = Date.now();
        if (now - lastThrottleRef.current >= dragThrottleMs) {
          lastThrottleRef.current = now;
          fn();
        }
        return;
      }
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        fn();
      });
    },
    [dragThrottleMs]
  );

  const pxToGrid = useCallback(
    (pxValue: number, pxHelpers: PxHelpers, isVertical = false) => {
      const offset = isVertical ? pxHelpers.containerPadding[1] : pxHelpers.containerPadding[0];
      const cell = isVertical ? pxHelpers.rowHeight : pxHelpers.colWidth;
      const gap = isVertical ? pxHelpers.marginY : pxHelpers.marginX;
      const grid = (pxValue - offset) / (cell + gap);
      if (!snapEnabled) return Math.max(0, Math.round(grid));
      const floored = Math.floor(grid);
      const thresholdNorm = clamp(snapThreshold, 0, 1);
      const fraction = grid - floored;
      // Without a threshold, snap to the nearest cell.
      const next = thresholdNorm > 0 ? (fraction >= 1 - thresholdNorm ? floored + 1 : floored) : Math.round(grid);
      return Math.max(0, next);
    },
    [snapEnabled, snapThreshold]
  );

  const resolve = useCallback(
    (candidate: GridItem) =>
      resolveCollision(layoutRef.current, candidate, {
        cols,
        collisionMode,
        allowOverlap,
        sticky,
      }),
    [allowOverlap, cols, collisionMode, sticky]
  );

  const cancelInteraction = useCallback(() => {
    dragState.current = null;
    publishOverlay(null);
  }, [publishOverlay]);

  const startDrag = useCallback(
    (e: React.PointerEvent, node: GridItem, pxHelpers: PxHelpers) => {
      if (!node || node.static) return;
      try {
        e.currentTarget?.setPointerCapture?.(e.pointerId);
      } catch {
        // pointer capture is optional
      }

      const leftGridPx = pxHelpers.gridToPx(node.x);
      const topGridPx = pxHelpers.gridToPx(node.y, true);
      const widthPx = pxHelpers.widthPx(node.w);
      const heightPx = pxHelpers.heightPx(node.h);
      const containerRect = pxHelpers.containerRect || { left: 0, top: 0 };

      let grabOffsetX = e.clientX - (containerRect.left + leftGridPx);
      let grabOffsetY = e.clientY - (containerRect.top + topGridPx);
      if (overlayAnchor === overlayAnchorType.center) {
        grabOffsetX = widthPx / 2;
        grabOffsetY = heightPx / 2;
      } else if (overlayAnchor === overlayAnchorType.pointer) {
        grabOffsetX = 0;
        grabOffsetY = 0;
      }

      dragState.current = {
        pointerId: e.pointerId,
        type: 'drag',
        itemId: node.i,
        orig: { ...node },
        grabOffsetX,
        grabOffsetY,
        pxHelpers,
        containerRect,
      } as DragStateType;

      publishOverlay({
        i: node.i,
        pxLeft: leftGridPx,
        pxTop: topGridPx,
        widthPx,
        heightPx,
        committedLayout: layoutRef.current,
        targetGrid: { ...node },
      });
    },
    [overlayAnchor, publishOverlay]
  );

  const startResize = useCallback(
    (e: React.PointerEvent, node: GridItem, corner: string | undefined, pxHelpers: PxHelpers) => {
      if (!node || node.static) return;
      try {
        e.currentTarget?.setPointerCapture?.(e.pointerId);
      } catch {
        // pointer capture is optional
      }

      dragState.current = {
        pointerId: e.pointerId,
        type: 'resize',
        itemId: node.i,
        orig: { ...node },
        corner: corner ?? 'se',
        pxHelpers,
        containerRect: pxHelpers.containerRect || { left: 0, top: 0 },
        startClientX: e.clientX,
        startClientY: e.clientY,
      } as DragStateType;

      publishOverlay({
        i: node.i,
        pxLeft: pxHelpers.gridToPx(node.x),
        pxTop: pxHelpers.gridToPx(node.y, true),
        widthPx: pxHelpers.widthPx(node.w),
        heightPx: pxHelpers.heightPx(node.h),
        committedLayout: layoutRef.current,
        targetGrid: { ...node },
      });
    },
    [publishOverlay]
  );

  const handleDragMove = useCallback(
    (point: PointerSnapshot, st: DragStateType) => {
      const { pxHelpers, containerRect, grabOffsetX, grabOffsetY, orig, itemId } = st;
      const pxLeft = point.clientX - (containerRect.left ?? 0) - grabOffsetX + overlayOffset.x;
      const pxTop = point.clientY - (containerRect.top ?? 0) - grabOffsetY + overlayOffset.y;

      const candidate: GridItem = {
        ...orig,
        x: clamp(pxToGrid(pxLeft, pxHelpers), 0, Math.max(0, cols - orig.w)),
        y: pxToGrid(pxTop, pxHelpers, true),
      };

      const previous = overlayRef.current;
      const result = resolve(candidate);
      publishOverlay({
        i: itemId,
        pxLeft,
        pxTop,
        widthPx: pxHelpers.widthPx(orig.w),
        heightPx: pxHelpers.heightPx(orig.h),
        // Rejected moves keep the last valid preview.
        committedLayout: result.success ? result.layout : previous?.committedLayout ?? layoutRef.current,
        targetGrid: result.success ? result.movedNode : previous?.targetGrid ?? orig,
        fallback: !result.success,
      });
    },
    [cols, overlayOffset.x, overlayOffset.y, publishOverlay, pxToGrid, resolve]
  );

  const handleResizeMove = useCallback(
    (point: PointerSnapshot, st: DragStateType) => {
      const { pxHelpers, startClientX, startClientY, orig, corner, itemId } = st;
      const deltaW = Math.round((point.clientX - startClientX) / (pxHelpers.colWidth + pxHelpers.marginX));
      const deltaH = Math.round((point.clientY - startClientY) / (pxHelpers.rowHeight + pxHelpers.marginY));

      const candidate: GridItem = { ...orig };
      if (corner.includes('e')) candidate.w = Math.max(1, orig.w + deltaW);
      if (corner.includes('w')) {
        candidate.w = clamp(orig.w - deltaW, 1, orig.x + orig.w);
        candidate.x = orig.x + orig.w - candidate.w;
      }
      if (corner.includes('s')) candidate.h = Math.max(1, orig.h + deltaH);
      if (corner.includes('n')) {
        candidate.h = clamp(orig.h - deltaH, 1, orig.y + orig.h);
        candidate.y = orig.y + orig.h - candidate.h;
      }
      candidate.w = Math.min(candidate.w, cols);
      candidate.x = clamp(candidate.x, 0, cols - candidate.w);

      const previous = overlayRef.current;
      const result = resolve(candidate);
      const target = result.success ? result.movedNode : previous?.targetGrid ?? orig;

      publishOverlay({
        i: itemId,
        pxLeft: pxHelpers.gridToPx(target.x),
        pxTop: pxHelpers.gridToPx(target.y, true),
        widthPx: pxHelpers.widthPx(target.w),
        heightPx: pxHelpers.heightPx(target.h),
        committedLayout: result.success ? result.layout : previous?.committedLayout ?? layoutRef.current,
        targetGrid: target,
        fallback: !result.success,
      });
    },
    [cols, publishOverlay, resolve]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const st = dragState.current;
      if (!st) return;
      if (typeof e.pointerId === 'number' && st.pointerId !== e.pointerId) return;

      const snapshot: PointerSnapshot = { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId };

      schedule(() => {
        const current = dragState.current;
        if (!current) return;
        if (current.type === 'drag') handleDragMove(snapshot, current);
        else handleResizeMove(snapshot, current);
      });
    },
    [handleDragMove, handleResizeMove, schedule]
  );

  const endInteraction = useCallback(
    (e: React.PointerEvent) => {
      if (dragState.current && typeof e?.pointerId === 'number') {
        try {
          e.currentTarget?.releasePointerCapture?.(e.pointerId);
        } catch {
          // already released
        }
      }
      dragState.current = null;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }

      const source = overlayRef.current?.committedLayout;
      if (source && signature(source) !== signature(layoutRef.current)) commitLayout(source);
      publishOverlay(null);
    },
    [commitLayout, publishOverlay]
  );

  return {
    layout,
    overlay,
    startDrag,
    startResize,
    onPointerMove,
    endInteraction,
    cancelInteraction,
    setLayout: commitLayout,
  };
}

export default {
  useGrid,
};
