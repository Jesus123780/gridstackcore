import { collisionModeType, dragModeType, overlayAnchorType } from "./useGrid.types"

export interface GridItem {
  title?: string
  id?: string
  i: string
  x: number
  y: number
  w: number
  h: number
  static?: boolean
  component?: Record<string, any>
}

export interface Overlay {
  i: string;
  pxLeft: number;
  pxTop: number;
  widthPx?: number;
  heightPx?: number;
  committedLayout?: GridItem[];
  targetGrid: GridItem | null;
  fallback?: boolean;
  grabOffsetX?: number;
  grabOffsetY?: number;
  displacedIds?: string[];
}

export interface GridStackProps {
  items: Array<GridItem>
  cols?: number
  rowHeight?: number
  radio?: number
  margin?: [number, number]
  containerPadding?: [number, number]
  isDraggable?: boolean
  isResizable?: boolean
  preventCollision?: boolean
  onLayoutChange?: (layout: Array<GridItem>) => void
  componentMap?: Record<string, React.ComponentType<any>>
  dragMode?: dragModeType
  collisionMode?: collisionModeType
  animation?: { duration: number, easing: string }
  dragThrottleMs?: number
  allowOverlapDuringDrag?: boolean
  animateOnDrop?: boolean
  overlayAnchor?: overlayAnchorType
  snapEnabled?: boolean
  snapThreshold?: number
  showGrid?: boolean
  // New roll props
  enableRollOnPush?: boolean
  rollAngleMax?: number
  rollDuration?: number
  rollStagger?: number
  enableHitOnPush?: boolean
  hitMultiplier?: number
  hitDuration?: number
  hitThresholdPx?: number
  sticky?: boolean
  dragOverlayOffset?: { x: number, y: number }
  /** Shows a remove zone while dragging; dropping an item on it removes the item. */
  removable?: boolean
  /** Called with the removed item (as given in `items`). Return `false` to keep it. */
  onRemove?: (item: GridItem) => boolean | void
  /** Content of the built-in remove zone. */
  removeZoneLabel?: React.ReactNode
  /** External element that also works as a remove zone (like gridstack's trash). */
  removeZoneRef?: React.RefObject<HTMLElement | null>
  /** Called when a drag or resize starts / ends (after the drop settles in the layout). */
  onDragStart?: (item: GridItem) => void
  onDragStop?: (item: GridItem, layout: Array<GridItem>) => void
  /** Shows a header with each item's `title` (falls back to its id). */
  showTitles?: boolean
<<<<<<< HEAD
=======
  /** Custom title renderer (e.g. your design-system text). Receives the title and the item id. */
  renderTitle?: (title: string, id: string) => React.ReactNode
>>>>>>> 4c68004 (feat: update GridStack to version 1.3.1 and add title rendering options)
}

export const PreviewMode = {
  None: 'none',
  Live: 'live',
  Reverting: 'reverting',
} as const;


export type PreviewModeType = typeof PreviewMode[keyof typeof PreviewMode];