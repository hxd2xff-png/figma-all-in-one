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

export function captureLineCenter(frame: FrameNode) {
  const before = horizontalBounds(frame);
  const transform = frame.relativeTransform;
  return () => {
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
