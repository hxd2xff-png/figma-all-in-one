import { captureLineCenter } from '../shared/line-center';
import { isAsciiRomanNumeralAt } from './font-mixer';

export function superscriptMask(text: string): boolean[] {
  const mask = new Array<boolean>(text.length).fill(false);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const star = (ch === '*' || ch === '＊') && !/^[\uFE0E\uFE0F\u20E3]/.test(text.slice(i + 1));
    const roman = /[\u2160-\u2182\u2185-\u2188]/.test(ch);
    mask[i] = star || roman || isAsciiRomanNumeralAt(text, i);
  }
  return mask;
}

function tuckDistance(text: string, index: number, size: number, mask: boolean[]) {
  if (!index || /\s/.test(text[index - 1]) || mask[index - 1]) return 0;
  return Math.min(size * 0.10, 6);
}

// The batch caller has loaded the distinct fonts before modifying the canvas.
export function superscriptPieces(frame: FrameNode, pieces: TextNode[]): string {
  const text = pieces.map(piece => piece.characters).join('');
  const mask = superscriptMask(text);
  if (!mask.includes(true)) throw Error('未找到罗马数字或星号');
  const fitCentered = captureLineCenter(frame);
  const created: TextNode[] = [];
  const replaced: TextNode[] = [];
  const moved: { piece: TextNode; x: number }[] = [];
  let shift = 0;
  let offset = 0;
  let count = 0;
  const tagged: TextNode[] = [];
  try {
    for (const original of pieces) {
      const length = original.characters.length;
      const flags = mask.slice(offset, offset + length);
      const startOffset = offset;
      offset += length;
      if (!flags.includes(true) || original.getPluginData('symbolSuperscript')) {
        if (original.getPluginData('symbolSuperscript') && flags[0] && !original.getPluginData('superscriptTucked')) {
          const size = original.getRangeFontSize(0, 1);
          if (typeof size === 'number') {
            shift -= tuckDistance(text, startOffset, size / 0.65, mask);
            tagged.push(original);
          }
        }
        if (shift) {
          moved.push({ piece: original, x: original.x });
          original.x += shift;
        }
        continue;
      }
      if (original.locked) throw Error('请先解锁符号片段');
      const layout = original.clone();
      created.push(layout);
      const ranges: { start: number; end: number; rise: number }[] = [];
      for (let start = 0; start < length;) {
        let end = start + 1;
        while (end < length && flags[end] === flags[start]) end++;
        let rise = 0;
        if (flags[start]) {
          const styles = layout.getStyledTextSegments(['fontSize'], start, end);
          rise = styles[0].fontSize * 0.12;
          for (const style of styles) layout.setRangeFontSize(style.start, style.end, Math.max(1, style.fontSize * 0.65));
          count += end - start;
        }
        ranges.push({ start, end, rise });
        start = end;
      }
      // Measure each suffix in the resized text to retain spacing across cuts.
      const fullWidth = layout.width;
      let consumed = 0;
      for (const { start, end, rise } of ranges) {
        if (start > consumed) layout.deleteCharacters(0, start - consumed);
        consumed = start;
        const part = layout.clone();
        created.push(part);
        frame.insertChild(frame.children.indexOf(original), part);
        if (end < length) part.deleteCharacters(end - start, length - start);
        part.name = part.characters;
        if (flags[start]) shift -= tuckDistance(text, startOffset + start, rise / 0.12, mask);
        part.x = original.x + shift + fullWidth - layout.width;
        part.y = original.y - rise;
        if (end < length) part.setPluginData('kerningBoundaryPx', '');
        if (flags[start]) {
          part.setPluginData('symbolSuperscript', '1');
          part.setPluginData('superscriptTucked', '1');
          part.setPluginData('visualCenterLatin', '');
        }
      }
      layout.remove();
      replaced.push(original);
      shift += fullWidth - original.width;
    }
  } catch (error) {
    for (const part of created) if (!part.removed) part.remove();
    for (const move of moved) move.piece.x = move.x;
    throw error;
  }
  for (const original of replaced) original.remove();
  if (count || shift) fitCentered();
  for (const piece of tagged) piece.setPluginData('superscriptTucked', '1');
  if (!count && tagged.length) return '已收紧上标间距';
  return count ? '已将 ' + count + ' 个符号设为上标' : '符号已是上标';
}
