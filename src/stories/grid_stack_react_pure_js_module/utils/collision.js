// FILE: src/utils/collision.js
// Collision engine: deterministic sorted sweep (push down), gravity compaction
// and swap. Every resolution starts from the committed layout, so the result
// never depends on the path the pointer took to reach a cell.
import { normalizeNode } from './grid-utils';

// ─── Helpers ────────────────────────────────────────────────────────────────

const getNodeId = (node) => node?.i ?? node?.id;

const toNumber = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * AABB overlap test (strict — touching edges is NOT a collision).
 */
const overlaps = (a, b) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const byRowThenCol = (a, b) => (a.y - b.y) || (a.x - b.x);

/**
 * Normalize a node and keep it inside the horizontal bounds of the grid.
 */
const boundedNode = (raw, cols) => {
  const node = normalizeNode(raw);
  if (node.w > cols) node.w = cols;
  if (node.x < 0) node.x = 0;
  if (node.x + node.w > cols) node.x = Math.max(0, cols - node.w);
  if (node.y < 0) node.y = 0;
  return node;
};

const collidesWithAny = (list, candidate, excludeId) => {
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (item.i !== excludeId && overlaps(item, candidate)) return true;
  }
  return false;
};

/**
 * Get all nodes colliding with `node`, excluding `excludeId`.
 */
export const getCollidingNodes = (layout = [], node, excludeId) =>
  (layout || []).filter((l) => getNodeId(l) !== excludeId && overlaps(l, node));

/**
 * Lowest row at or below `node.y` where the node fits against `placed`.
 * Each step jumps past the deepest collider, so it ends in at most
 * `placed.length` iterations.
 */
const settleDown = (placed, node) => {
  let y = node.y;
  for (let guard = 0; guard <= placed.length; guard += 1) {
    let bottom = -1;
    for (let i = 0; i < placed.length; i += 1) {
      const p = placed[i];
      if (p.x < node.x + node.w && node.x < p.x + p.w && p.y < y + node.h && y < p.y + p.h) {
        if (p.y + p.h > bottom) bottom = p.y + p.h;
      }
    }
    if (bottom < 0) break;
    y = bottom;
  }
  return y;
};

/**
 * Sorted sweep: `anchors` never move; `movable` items keep their row when it
 * is free and are pushed straight down otherwise. The result has no overlaps.
 */
const sweepDown = (anchors, movable) => {
  const placed = anchors.slice();
  const queue = movable.slice().sort(byRowThenCol);
  for (let i = 0; i < queue.length; i += 1) {
    const node = queue[i];
    const y = settleDown(placed, node);
    placed.push(y === node.y ? node : { ...node, y });
  }
  return placed;
};

/**
 * Restore the order of `reference` (stable keys for rendering); items missing
 * from the reference are appended.
 */
const inOrderOf = (reference, nodes) => {
  const byId = new Map();
  for (let i = 0; i < nodes.length; i += 1) byId.set(nodes[i].i, nodes[i]);
  const out = [];
  for (let i = 0; i < reference.length; i += 1) {
    const id = String(getNodeId(reference[i]));
    const found = byId.get(id);
    if (found) {
      out.push(found);
      byId.delete(id);
    }
  }
  byId.forEach((node) => out.push(node));
  return out;
};

// ─── Core: Compact Up (Gravity) ─────────────────────────────────────────────

/**
 * Compact layout upward: every non-static item rises until it rests on
 * another item or on the top edge. Horizontal positions are preserved.
 *
 * @param {Array} baseLayout
 * @param {number} cols
 * @returns {Array} compacted layout, in the order of `baseLayout`
 */
const compactUp = (baseLayout = [], cols = 12) => {
  const layout = (baseLayout || []).map((n) => boundedNode(n, cols));
  const placed = layout.filter((n) => n.static);
  const movable = layout.filter((n) => !n.static).sort(byRowThenCol);

  for (let i = 0; i < movable.length; i += 1) {
    const node = movable[i];
    // Highest resting row: the bottom of the deepest placed item above the node.
    let rest = 0;
    for (let j = 0; j < placed.length; j += 1) {
      const p = placed[j];
      if (p.x < node.x + node.w && node.x < p.x + p.w && p.y < node.y + node.h) {
        if (p.y + p.h > rest) rest = p.y + p.h;
      }
    }
    const y = settleDown(placed, { ...node, y: rest });
    placed.push(y === node.y ? node : { ...node, y });
  }

  return inOrderOf(baseLayout, placed);
};

/**
 * Make a layout valid: clamp to the grid, remove duplicates and overlaps
 * (statics win, then top-left items) and optionally compact it.
 *
 * @param {Array} layout
 * @param {number} cols
 * @param {{ sticky?: boolean }} [opts]
 * @returns {Array} normalized layout, in the order of `layout`
 */
export const normalizeLayout = (layout = [], cols = 12, opts = {}) => {
  const seen = new Set();
  const nodes = [];
  for (let i = 0; i < (layout || []).length; i += 1) {
    const node = boundedNode(layout[i], cols);
    if (seen.has(node.i)) continue;
    seen.add(node.i);
    nodes.push(node);
  }

  // Statics keep their cells; only an invalid input with overlapping statics
  // moves one of them down.
  const resolved = sweepDown(
    sweepDown([], nodes.filter((n) => n.static)),
    nodes.filter((n) => !n.static),
  );
  const ordered = inOrderOf(nodes, resolved);
  return opts.sticky ? compactUp(ordered, cols) : ordered;
};

// ─── Core: Swap Resolution ──────────────────────────────────────────────────

/**
 * Attempt to swap two items' positions.
 * Only works when both items fit in each other's position.
 */
const trySwap = (others, moving, origin, target, cols) => {
  if (!origin || target.static) return null;

  const targetAtOrigin = { ...target, x: origin.x, y: origin.y };
  if (targetAtOrigin.x + targetAtOrigin.w > cols) return null;
  if (overlaps(targetAtOrigin, moving)) return null;

  const rest = others.filter((n) => n.i !== target.i);
  if (collidesWithAny(rest, moving) || collidesWithAny(rest, targetAtOrigin)) return null;

  return [...rest, targetAtOrigin, moving];
};

// ─── Core: Placement Search ────────────────────────────────────────────────

/**
 * Find a valid placement for a node. Tries the requested position first,
 * then scans rows top to bottom, columns left to right.
 * Returns null if no placement is found within the scan limit.
 *
 * @param {Array} baseLayout
 * @param {Object} node
 * @param {number} cols
 * @param {number} maxDepth - extra rows to scan below the lowest item
 * @returns {Object|null}
 */
export const findPlacementBFS = (baseLayout = [], node, cols, maxDepth = 8) => {
  const normNode = normalizeNode(node);

  if (normNode.w > cols) return null;

  if (!collidesWithAny(baseLayout, normNode, normNode.i)) {
    return normNode;
  }

  const maxY = baseLayout.reduce((max, n) => Math.max(max, toNumber(n.y) + toNumber(n.h)), 0);
  const scanLimit = maxY + normNode.h + maxDepth;

  for (let y = 0; y <= scanLimit; y += 1) {
    for (let x = 0; x <= cols - normNode.w; x += 1) {
      const candidate = { ...normNode, x, y };
      if (!collidesWithAny(baseLayout, candidate, normNode.i)) {
        return candidate;
      }
    }
  }

  return null;
};

// ─── Main Entry Point ───────────────────────────────────────────────────────

/**
 * Resolve the layout that results from placing `movingNodeRaw`.
 *
 * 1. No collision → place it.
 * 2. `none` → overlap if allowed, otherwise reject.
 * 3. Collision with a static item → reject (statics are never displaced).
 * 4. `swap` → exchange positions with the collided item when both fit.
 * 5. `push` → the collided item takes the space the moving item left free
 *    above it when it fits there; everything else is pushed straight down.
 *
 * A rejected move returns `success: false` with the untouched layout, so the
 * caller can keep its last valid preview.
 *
 * @param {Array} layout - committed layout (never mutated)
 * @param {Object} movingNodeRaw
 * @param {Object} opts
 * @returns {{ layout: Array, movedNode: Object, success: boolean, changes?: Object }}
 */
export function resolveCollision(layout = [], movingNodeRaw, opts = {}) {
  const {
    cols = 12,
    collisionMode = 'push',
    allowOverlap = false,
    sticky = false,
    swapUp = true,
  } = opts;

  const base = (layout || []).map((n) => boundedNode(n, cols));
  const moving = boundedNode(movingNodeRaw, cols);
  const origin = base.find((n) => n.i === moving.i) || null;
  const others = base.filter((n) => n.i !== moving.i);

  const finish = (nodes, movedNode, changes) => {
    const ordered = inOrderOf(base, nodes);
    const final = sticky ? compactUp(ordered, cols) : ordered;
    return {
      layout: final,
      movedNode: final.find((n) => n.i === moving.i) || movedNode,
      success: true,
      changes,
    };
  };

  const reject = () => ({ layout: base, movedNode: origin || moving, success: false });

  const colliders = others.filter((n) => overlaps(n, moving));

  if (colliders.length === 0) {
    return finish([...others, moving], moving);
  }

  if (collisionMode === 'none' || collisionMode === 'disable') {
    return allowOverlap
      ? { layout: inOrderOf(base, [...others, moving]), movedNode: moving, success: true }
      : reject();
  }

  if (colliders.some((n) => n.static)) {
    return reject();
  }

  if (collisionMode === 'swap') {
    for (let i = 0; i < colliders.length; i += 1) {
      const swapped = trySwap(others, moving, origin, colliders[i], cols);
      if (swapped) return finish(swapped, moving, { moved: [colliders[i].i] });
    }
    // No valid swap: fall through to push.
  }

  // Push. First let each direct collider rise into free space above the
  // moving item (the slot it just left), which reads as a natural reorder.
  const lifted = new Map();
  if (swapUp) {
    const sortedColliders = colliders.slice().sort(byRowThenCol);
    for (let i = 0; i < sortedColliders.length; i += 1) {
      const node = sortedColliders[i];
      const y = sticky
        ? moving.y - node.h
        : (origin && origin.y < node.y ? origin.y : -1);
      if (y < 0 || y >= node.y) continue;

      const candidate = { ...node, y };
      if (overlaps(candidate, moving)) continue;

      let free = true;
      for (let j = 0; j < others.length && free; j += 1) {
        const other = others[j];
        if (other.i === node.i) continue;
        if (overlaps(lifted.get(other.i) || other, candidate)) free = false;
      }
      if (free) lifted.set(node.i, candidate);
    }
  }

  const anchors = [moving];
  const movable = [];
  for (let i = 0; i < others.length; i += 1) {
    const node = others[i];
    if (node.static) anchors.push(node);
    else movable.push(lifted.get(node.i) || node);
  }

  const resolved = sweepDown(anchors, movable);

  const moved = [];
  const before = new Map(others.map((n) => [n.i, n]));
  for (let i = 0; i < resolved.length; i += 1) {
    const prev = before.get(resolved[i].i);
    if (prev && (prev.x !== resolved[i].x || prev.y !== resolved[i].y)) moved.push(resolved[i].i);
  }

  return finish(resolved, moving, { moved });
}

export { compactUp };

export default {
  resolveCollision,
};
