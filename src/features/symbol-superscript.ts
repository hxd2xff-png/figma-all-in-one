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

export async function superscriptPieces(frame: FrameNode, pieces: TextNode[], current: () => boolean): Promise<string> {
  const texts = pieces.map(piece => piece.characters);
  const mask = superscriptMask(texts.join(''));
  if (!mask.includes(true)) throw Error('未找到罗马数字或星号');
  await Promise.all(pieces.flatMap(piece => piece.getRangeAllFontNames(0, piece.characters.length)).map(font => figma.loadFontAsync(font)));
  if (!current() || pieces.some((piece, i) => piece.removed || piece.characters !== texts[i])) throw Error('选区或文字已改变，请重试');
  const created: TextNode[] = [];
  const replaced: TextNode[] = [];
  const moved: { piece: TextNode; x: number }[] = [];
  let shift = 0;
  let offset = 0;
  let count = 0;
  try {
    for (const original of pieces) {
      const length = original.characters.length;
      const flags = mask.slice(offset, offset + length);
      offset += length;
      if (!flags.includes(true) || original.getPluginData('symbolSuperscript')) {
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
        part.x = original.x + shift + fullWidth - layout.width;
        part.y = original.y - rise;
        if (end < length) part.setPluginData('kerningBoundaryPx', '');
        if (flags[start]) {
          part.setPluginData('symbolSuperscript', '1');
          part.setPluginData('visualCenterLatin', '');
        }
      }
      layout.remove();
      replaced.push(original);
      shift += fullWidth - original.width;
    }
    if (shift) frame.resizeWithoutConstraints(Math.max(0.01, frame.width + shift), frame.height);
  } catch (error) {
    for (const part of created) if (!part.removed) part.remove();
    for (const move of moved) move.piece.x = move.x;
    throw error;
  }
  for (const original of replaced) original.remove();
  return count ? '已将 ' + count + ' 个符号设为上标' : '符号已是上标';
}
