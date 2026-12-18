import { captureLineCenter, centerAfterTextChange } from '../shared/line-center';
import { diffChars } from 'diff';

type Line = TextNode | FrameNode;
const resultKey = 'visualCenterSource';

export function editableLines(selection: readonly SceneNode[]): Line[] {
  const found = new Map<string, Line>();
  function visit(node: SceneNode) {
    if (!node.visible || node.locked) return;
    if (node.type === 'FRAME' && node.getPluginData(resultKey)) found.set(node.id, node);
    else if (node.type === 'TEXT') {
      const p = node.parent;
      if (p?.type === 'FRAME' && p.getPluginData(resultKey)) found.set(p.id, p);
      else found.set(node.id, node);
    } else if (node.type === 'FRAME' || node.type === 'GROUP' || node.type === 'SECTION') node.children.forEach(visit);
  }
  selection.forEach(visit);
  return [...found.values()];
}

function piecesOf(line: FrameNode) {
  return line.children.filter((n): n is TextNode => n.type === 'TEXT' && n.visible);
}
export function lineText(line: Line) {
  return line.type === 'TEXT' ? line.characters : piecesOf(line).map(n => n.characters).join('');
}

// Apply only changed ranges, leaving all retained range overrides on the node.
function patchText(node: TextNode, value: string) {
  let at = 0;
  for (const change of diffChars(node.characters, value)) {
    if (change.removed) node.deleteCharacters(at, at + change.value.length);
    else {
      if (change.added) node.insertCharacters(at, change.value);
      at += change.value.length;
    }
  }
}
async function loadFonts(nodes: TextNode[]) {
  const fonts = new Map<string, FontName>();
  for (const n of nodes) {
    if (n.hasMissingFont) throw Error('请先补齐文本使用的字体');
    const list = n.characters.length ? n.getRangeAllFontNames(0, n.characters.length) : n.fontName === figma.mixed ? [] : [n.fontName];
    for (const f of list) fonts.set(JSON.stringify(f), f);
  }
  await Promise.all([...fonts.values()].map(f => figma.loadFontAsync(f)));
}

export async function resolveBackup(frame: FrameNode): Promise<TextNode> {
  const key = frame.getPluginData('visualParagraphSource') ? 'visualParagraphSource' : resultKey;
  const original = await figma.getNodeByIdAsync(frame.getPluginData(key));
  if (original?.type !== 'TEXT') throw Error('找不到原文备份');
  if (original.getPluginData('visualCenterResult') === frame.id) return original;
  const parent = frame.parent;
  if (!parent || !('insertChild' in parent)) throw Error('无法在当前位置创建副本备份');
  const backup = original.clone();
  try {
    parent.insertChild(parent.children.indexOf(frame), backup);
    backup.visible = false;
    backup.relativeTransform = frame.relativeTransform;
    backup.setPluginData('visualCenterResult', frame.id);
    frame.setPluginData(key, backup.id);
    return backup;
  } catch (e) { backup.remove(); throw e; }
}

export async function editLine(id: string, previous: string, value: string) {
  const target = await figma.getNodeByIdAsync(id);
  if (!target || !(target.type === 'TEXT' || target.type === 'FRAME' && target.getPluginData(resultKey))) throw Error('所编辑的图层已不存在');
  const line = target;
  const writable = () => !line.removed && line.visible && !line.locked && lineText(line) === previous;
  if (!writable()) throw Error('文案或图层状态已改变，请重新读取');
  if (line.type === 'TEXT') {
    await loadFonts([line]);
    if (!writable()) throw Error('选区或文案已改变');
    const width = line.width;
    const transform = line.relativeTransform;
    patchText(line, value);
    centerAfterTextChange(line, width, transform);
    return;
  }
  if (/[\r\n\u2028\u2029]/.test(value)) throw Error('视觉居中结果仅支持单行文案');
  const backup = await resolveBackup(line);
  const pieces = piecesOf(line);
  if (pieces.some(n => n.locked)) throw Error('请先解锁文字片段');
  await loadFonts([backup, ...pieces]);
  if (!writable()) throw Error('选区或文案已改变');
  const fitCentered = captureLineCenter(line);
  const draft = backup.clone();
  const staged: TextNode[] = [];
  const keep = new Set<TextNode>();
  const output: { node: TextNode; x: number }[] = [];
  try {
    patchText(draft, value);
    let pi = 0, local = 0, dest = 0;
    let x = pieces[0]?.x || 0;
    let lastEnd = -1;
    function slice(node: TextNode, from: number, to: number) {
      const copy = node.clone();
      staged.push(copy);
      lineAsFrame.insertChild(lineAsFrame.children.length, copy);
      if (to < node.characters.length) copy.deleteCharacters(to, node.characters.length);
      if (from) copy.deleteCharacters(0, from);
      copy.name = copy.characters;
      return copy;
    }
    const lineAsFrame = line;
    for (const change of diffChars(previous, value)) {
      if (change.added) {
        const copy = slice(draft, dest, dest + change.value.length);
        copy.visible = true;
        copy.setPluginData('visualCenterResult', '');
        copy.textAutoResize = 'WIDTH_AND_HEIGHT';
        copy.y = 0;
        copy.letterSpacing = { unit: 'PIXELS', value: 0 };
        output.push({ node: copy, x });
        x += copy.width;
        dest += change.value.length;
        lastEnd = -1;
        continue;
      }
      let remaining = change.value.length;
      while (remaining) {
        const source = pieces[pi];
        const n = Math.min(remaining, source.characters.length - local);
        if (!change.removed && n) {
          if (lastEnd === pi - 1 && pi > 0 && !local) x += source.x - pieces[pi-1].x - pieces[pi-1].width;
          const whole = !local && n === source.characters.length;
          const node = whole ? source : slice(source, local, local + n);
          if (whole) keep.add(node);
          if (!whole) {
            node.y = source.y;
            if (local + n < source.characters.length) node.setPluginData('kerningBoundaryPx','');
          }
          output.push({ node, x });
          x += node.width;
          lastEnd = pi;
          dest += n;
        } else lastEnd = -1;
        local += n;
        remaining -= n;
        if (local === source.characters.length) { local = 0; pi++; }
      }
    }
    if (!output.length) {
      const empty = slice(draft, 0, 0);
      empty.visible = true;
      empty.y = 0;
      empty.setPluginData('visualCenterResult', '');
      output.push({ node: empty, x: 0 });
    }
    // Keep the restore link in sync even if the visible pieces were previously edited manually.
    patchText(backup, value);
    for (const entry of output) {
      line.appendChild(entry.node);
      entry.node.x = entry.x;
    }
    for (const piece of pieces) if (!keep.has(piece)) piece.remove();
    fitCentered();
  } catch (e) {
    for (const n of staged) if (!n.removed) n.remove();
    throw e;
  } finally { draft.remove(); }
}
