export const PAIR_ADJUSTMENTS: Record<string, number> = {
  AV: -8, AW: -7, AY: -9, FA: -5, LT: -4, LY: -6, PA: -5, Ta: -6, Te: -5, To: -8, Tr: -4, Tu: -5, Va: -7, Ve: -6, Vo: -7, Wa: -8, We: -6, Wo: -7, Ya: -8, Yo: -8,
  '.,': -4, ':"': -6, '"A': -4, '"T': -5, "'A": -4, "'T": -5,
};

export function getPairAdjustment(pair: string): number { return PAIR_ADJUSTMENTS[pair] ?? 0; }

export type AutoKerningResult = { applied: number; skipped: number };

export function applyAutoKerning(node: TextNode, pairedOuterValue = -45): AutoKerningResult {
  return applySpacingRules(node.characters, pairedOuterValue, (start, end, value) => {
    node.setRangeLetterSpacing(start, end, { unit: 'PERCENT', value });
  });
}

function applySpacingRules(text: string, pairedOuterValue: number, set: (start: number, end: number, value: number) => void): AutoKerningResult {
  if (!text || text.length < 2) return { applied: 0, skipped: 0 };

  let applied = 0; let skipped = 0;
  const pairs: Record<string, string> = {
    '(': ')', '[': ']', '{': '}',
    '（': '）', '［': '］', '｛': '｝', '＜': '＞',
    '【': '】', '〔': '〕', '〖': '〗', '〘': '〙', '〚': '〛',
    '《': '》', '〈': '〉', '“': '”', '‘': '’', '「': '」', '『': '』',
    '﹁': '﹂', '﹃': '﹄', '﹙': '﹚', '﹛': '﹜', '﹝': '﹞',
  };
  const stack: Array<{ ch: string; index: number }> = [];
  const matched: Array<[number, number]> = [];
  for (let i = 0; i < text.length; i++) {
    if (pairs[text[i]]) stack.push({ ch: text[i], index: i });
    else { const at = stack.length - 1; if (at >= 0 && pairs[stack[at].ch] === text[i]) matched.push([stack.pop()!.index, i]); }
  }
  const pairedIndexes = new Set<number>();
  const excludedStandalone = new Set(['#', '*', '¥', '·', '~', '%', '&', '.', '/', '\\', '-', '+']);
  for (const [open, close] of matched) { pairedIndexes.add(open); pairedIndexes.add(close); }
  for (let i = 0; i < text.length;) {
    const ch = String.fromCodePoint(text.codePointAt(i)!);
    const end = i + ch.length;
    if (end >= text.length) { skipped++; i = end; continue; }
    if (/\s/.test(ch)) { skipped++; i = end; continue; }
    const isSymbol = /[\p{P}\p{S}]/u.test(ch);
    if (!isSymbol || pairedIndexes.has(i) || excludedStandalone.has(ch)) { skipped++; i = end; continue; }
    set(i, end, -30);
    applied++;
    i = end;
  }

  for (const [open, close] of matched) {
    const value = /[\u3000-\u303F\uFF00-\uFFEF]/u.test(text[open]) && /[\u3000-\u303F\uFF00-\uFFEF]/u.test(text[close]) ? pairedOuterValue : 0;
    if (open > 0) {
      const prevStart = open > 1 && /[\uD800-\uDBFF]/.test(text[open - 2]) ? open - 2 : open - 1;
      set(prevStart, open, value);
      applied++;
    }
    const closeEnd = close + 1;
    if (closeEnd < text.length) { set(close, closeEnd, value); applied++; }
  }

  return { applied, skipped };
}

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

// A centered line has fixed X/Y positions. At a run boundary the spacing belongs
// to the gap between nodes, while inside a run Figma can apply letter spacing.
export async function kernCenteredLine(frame: FrameNode, value: number): Promise<number> {
  const pieces = frame.children.filter((piece): piece is TextNode => piece.type === 'TEXT' && piece.visible);
  await Promise.all(pieces.flatMap(piece => piece.getRangeAllFontNames(0, piece.characters.length)).map(font => figma.loadFontAsync(font)));
  if (!pieces.length) return 0;
  const before = horizontalBounds(frame);
  const transform = frame.relativeTransform;
  const edits = new Map<number, { end: number; value: number }>();
  applySpacingRules(pieces.map(piece => piece.characters).join(''), value, (start, end, value) => {
    edits.set(start, { end, value });
  });
  let offset = 0;
  let shift = 0;
  for (const piece of pieces) {
    const width = piece.width;
    const previousGap = Number(piece.getPluginData('kerningBoundaryPx')) || 0;
    let gap = 0;
    for (let i = 0; i < piece.characters.length; i++) {
      const edit = edits.get(offset + i);
      if (!edit) continue;
      const end = edit.end - offset;
      if (end === piece.characters.length) {
        const size = piece.getRangeFontSize(i, end);
        if (typeof size === 'number') gap = size * edit.value / 100;
        // The entire trailing adjustment is represented by the external gap.
        piece.setRangeLetterSpacing(i, end, { unit: 'PIXELS', value: 0 });
      } else {
        piece.setRangeLetterSpacing(i, end, { unit: 'PERCENT', value: edit.value });
      }
    }
    piece.x += shift;
    shift += piece.width - width + gap - previousGap;
    piece.setPluginData('kerningBoundaryPx', String(gap));
    offset += piece.characters.length;
  }
  const { left, right } = horizontalBounds(frame);
  const width = Math.max(0.01, right - left);
  if (Math.abs(width - frame.width) > 0.0001) frame.resizeWithoutConstraints(width, frame.height);
  if (Math.abs(left) > 0.0001) for (const child of frame.children) child.x -= left;
  const delta = (before.left + before.right - width) / 2;
  if (Math.abs(delta) > 0.0001) {
    const [[a, b, x], [c, d, y]] = transform;
    frame.relativeTransform = [[a, b, x + a * delta], [c, d, y + c * delta]];
  }
  return edits.size;
}
