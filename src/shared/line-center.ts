function horizontalBounds(frame: FrameNode) {
  let left = Infinity;
  let right = -Infinity;
  const [[xx, xy, origin], [yx]] = frame.absoluteTransform;
  for (const child of frame.children) {
    if (!child.visible) continue;
    const [[a, b, x]] = child.relativeTransform;
    const dx = a * child.width;
    const dy = b * child.height;
    left = Math.min(left, x, x + dx, x + dy, x + dx + dy);
    right = Math.max(right, x, x + dx, x + dy, x + dx + dy);
    // Include glyph overhang and strokes when page X maps directly to local X.
    if (Math.abs(xy) < 1e-6 && Math.abs(yx) < 1e-6 && xx > 0) {
      const ink = 'absoluteRenderBounds' in child ? child.absoluteRenderBounds : null;
      if (ink) {
        left = Math.min(left, (ink.x - origin) / xx);
        right = Math.max(right, (ink.x + ink.width - origin) / xx);
      }
    }
  }
  return { left, right };
}

// Text layout boxes include side bearings. At a tight boundary, measure outlines
// in the frame coordinate system so punctuation and raised glyphs can stay close.
function inkBox(piece: TextNode, frame: FrameNode) {
  const copy = piece.clone();
  let vector: VectorNode | undefined;
  try {
    vector = figma.flatten([copy], frame);
    return { left: vector.x, right: vector.x + vector.width, top: vector.y, bottom: vector.y + vector.height };
  } finally {
    if (vector && !vector.removed) vector.remove();
    if (!copy.removed) copy.remove();
  }
}

function separateOverlappingRuns(frame: FrameNode) {
  let previous: TextNode | undefined;
  let previousInk: ReturnType<typeof inkBox> | undefined;
  let shift = 0;
  for (const piece of frame.children) {
    if (piece.type !== 'TEXT' || !piece.visible || !piece.characters) continue;
    if (shift) piece.x += shift;
    let measured: ReturnType<typeof inkBox> | undefined;
    if (previous && previous.x + previous.width >= piece.x - 1 && previous.characters.trim() && piece.characters.trim() && mayTouch(previous, piece)) {
      const a = previousInk ?? inkBox(previous, frame);
      const b = measured = inkBox(piece, frame);
      if (a.top < b.bottom && b.top < a.bottom && a.right > b.left + 0.01) {
        const correction = a.right - b.left + 0.25;
        piece.x += correction;
        shift += correction;
        b.left += correction;
        b.right += correction;
      }
    }
    previous = piece;
    previousInk = measured;
  }
}

// Visible outlines lie within their page-space render bounds. A strict gap
// between these boxes rules out contact, even when the layout boxes touch.
function mayTouch(left: TextNode, right: TextNode) {
  const a = left.absoluteRenderBounds;
  const b = right.absoluteRenderBounds;
  if (!a || !b) return true;
  return a.x < b.x + b.width && b.x < a.x + a.width &&
    a.y < b.y + b.height && b.y < a.y + a.height;
}

export function captureLineCenter(frame: FrameNode) {
  const before = horizontalBounds(frame);
  const transform = frame.relativeTransform;
  return () => {
    separateOverlappingRuns(frame);
    const { left, right } = horizontalBounds(frame);
    const width = Math.max(0.01, right - left);
    if (Math.abs(width - frame.width) > 0.0001) frame.resizeWithoutConstraints(width, frame.height);
    if (Math.abs(left) > 0.0001) for (const child of frame.children) child.x -= left;
    const delta = (before.left + before.right - width) / 2;
    if (Math.abs(delta) > 0.0001) {
      const [[a, b, x], [c, d, y]] = transform;
      frame.relativeTransform = [[a, b, x + a * delta], [c, d, y + c * delta]];
    }
  };
}

export function centerAfterTextChange(node: TextNode, oldWidth: number, transform: Transform) {
  const parent = node.parent;
  if (parent && 'layoutMode' in parent && parent.layoutMode !== 'NONE' && node.layoutPositioning === 'AUTO') return;
  const delta = (oldWidth - node.width) / 2;
  if (Math.abs(delta) < 0.0001) return;
  const [[a,b,x],[c,d,y]] = transform;
  node.relativeTransform = [[a,b,x+a*delta],[c,d,y+c*delta]];
}
