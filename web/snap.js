// Snapping for dragging and resizing items on a display. Pure integer geometry, no DOM.
//
// A span [start, start + len) has three lines: start, centre and end. The centre of a span is
// start + floor(len / 2), so every line is an integer pixel coordinate.

const AXES = {x:{pos:'x', len:'w', cross:'y', crossLen:'h'}, y:{pos:'y', len:'h', cross:'x', crossLen:'w'}}

const lines = (start, len) => [start, start + Math.floor(len / 2), start + len]
const fit = (n, min, max) => Math.max(min, Math.min(n, max))

// Snap targets on one axis: the display's lines first, then each other item's, in array order;
// each target is a line with the span it covers on the cross axis.
function targets(axis, others, bounds) {
  const {pos, len, cross, crossLen} = AXES[axis]
  return [{[pos]:0, [len]:bounds[len], [cross]:0, [crossLen]:bounds[crossLen]}, ...others]
    .flatMap(t => lines(t[pos], t[len]).map(at => ({at, from:t[cross], to:t[cross] + t[crossLen]})))
}

// Moves `value` so that one of `anchors` (coordinates that move with it) lands on the nearest
// target within `threshold`. Ties go to the earlier anchor, then the earlier target.
// Candidates for which `allowed(newValue)` is false are skipped. Returns {value, target} or null.
// Bounds need no check here: a target beyond a display edge is never nearer than that edge.
function nearest(value, anchors, candidates, threshold, allowed = () => true) {
  let best = null
  for (const a of anchors) {
    for (const target of candidates) {
      const distance = Math.abs(target.at - a)
      const moved = value + target.at - a
      if (distance <= threshold && allowed(moved) && !(best && best.distance <= distance))
        best = {distance, value:moved, target}
    }
  }
  return best
}

const guide = (axis, target, box) => {
  const {cross, crossLen} = AXES[axis]
  return {axis, at:target.at, from:Math.min(target.from, box[cross]),
    to:Math.max(target.to, box[cross] + box[crossLen])}
}

function move(box, axis, candidates, bounds, threshold) {
  const {pos, len} = AXES[axis]
  const size = box[len], max = Math.max(0, bounds[len] - size)
  const start = fit(box[pos], 0, max)
  const hit = nearest(start, lines(start, size), candidates, threshold)
  return {[pos]:hit ? hit.value : start, [len]:size, target:hit?.target}
}

// `edge` is 'start' when the low edge (left/top) moves and 'end' when the high edge moves.
function resize(box, axis, edge, candidates, bounds, threshold, min) {
  const {pos, len} = AXES[axis]
  if (edge === 'start') {
    const end = box[pos] + box[len], limit = Math.max(0, end - min)
    const start = fit(box[pos], 0, limit)
    const hit = nearest(start, [start], candidates, threshold, v => v <= limit)
    const snapped = hit ? hit.value : start
    return {[pos]:snapped, [len]:end - snapped, target:hit?.target}
  }
  const start = box[pos], limit = Math.max(start + min, bounds[len])
  const end = fit(start + box[len], start + min, limit)
  const hit = nearest(end, [end], candidates, threshold, v => v >= start + min)
  return {[pos]:start, [len]:(hit ? hit.value : end) - start, target:hit?.target}
}

/**
 * Snaps a dragged or resized item to the display and to the other items on it.
 *
 * @param {{x:number,y:number,w:number,h:number}} box proposed integer position and size of the
 *   item, in display pixels.
 * @param {Array<{x:number,y:number,w:number,h:number}>} others the other items on the display.
 * @param {{w:number,h:number}} bounds the display size.
 * @param {{threshold?:number, mode:'move'|'nw'|'ne'|'sw'|'se', min?:number}} options
 *   threshold: largest distance in pixels that still snaps (default 2, inclusive);
 *   mode: 'move' for a drag, or the resize corner being dragged;
 *   min: smallest width and height a resize may produce (default 8).
 * @returns {{x:number,y:number,w:number,h:number,
 *   guides:Array<{axis:'x'|'y',at:number,from:number,to:number}>}}
 *   The snapped box, and one guide per snapped axis. An 'x' guide is a vertical line at x = at
 *   running from y = from to y = to; a 'y' guide is a horizontal line at y = at from x = from
 *   to x = to. The span covers both the box and the item (or display) it snapped to.
 *
 * Lines: the display's edges and centre, and every other item's edges and centre, are targets.
 * Move: per axis, the box keeps its size and is first kept inside the display; then its start,
 *   centre or end line snaps to the nearest target within the threshold (a display edge is
 *   always at least as near as a target that would push the box out, so it stays inside).
 *   Ties go to the box's start, then centre, then end line; and among targets to the display,
 *   then `others` in array order, each as start, centre, end.
 * Resize: only the dragged corner's two edges move and snap (same targets and tie order); the
 *   opposite edges stay fixed. A moving edge is first kept inside the display and at least
 *   `min` away from the fixed edge; when both cannot hold, a right or bottom edge keeps the
 *   minimum (and may pass the display edge) while a left or top edge stops at the display edge.
 *   A target that would make the box smaller than `min` is skipped.
 * An axis without a target in range gets no guide and keeps its (bounded) values.
 */
export function snap(box, others, bounds, {threshold = 2, mode, min = 8}) {
  const result = {}, guides = []
  for (const axis of ['x', 'y']) {
    const candidates = targets(axis, others, bounds)
    const edge = mode === 'move' ? null : mode[axis === 'y' ? 0 : 1]
    const {target, ...span} = edge
      ? resize(box, axis, edge === 'n' || edge === 'w' ? 'start' : 'end', candidates, bounds, threshold, min)
      : move(box, axis, candidates, bounds, threshold)
    Object.assign(result, span)
    if (target) guides.push({axis, target})
  }
  return {...result, guides:guides.map(g => guide(g.axis, g.target, result))}
}
