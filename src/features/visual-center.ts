import { readRenderedRows } from './rendered-rows';
import { centerAfterTextChange } from '../shared/line-center';
import { resolveBackup } from './edit-line';
import { superscriptMask, superscriptPieces } from './symbol-superscript';
// Measure outlined copies; the visible result keeps editable text and its range styles.
function metricCenter(piece: TextNode, frame: FrameNode, sample: string, index = 0): number | null {
  if (piece.fontName === figma.mixed || piece.fontSize === figma.mixed || piece.lineHeight === figma.mixed) return null;
  const copy = piece.clone();
  let outline: VectorNode | undefined;
  try {
    copy.insertCharacters(index, sample, 'AFTER');
    if (copy.characters.length > index + 1) copy.deleteCharacters(index + 1, copy.characters.length);
    if (index) copy.deleteCharacters(0, index);
    outline = figma.flatten([copy], frame);
    return outline.y + outline.height / 2;
  } finally {
    if (outline && !outline.removed) outline.remove();
    if (!copy.removed) copy.remove();
  }
}

// Keep stationary text around Roman numerals in one shaping run, so Figma
// retains its original range spacing and kerning across the numeral boundaries.
export function visualRuns(text: string, tokens: string[]): { text: string; fixed: boolean }[] {
  const mask = superscriptMask(text);
  const hasRoman = mask.some((marked, i) => marked && !/[*＊]/.test(text[i]));
  const runs: { text: string; fixed: boolean }[] = [];
  let offset = 0;
  for (const token of tokens) {
    const roman = mask[offset] && /^([IVXLCDM]+|[\u2160-\u2182\u2185-\u2188])/.test(token);
    const fixed = !/^[A-Za-z0-9]/.test(token) || roman;
    const last = runs[runs.length - 1];
    if (hasRoman && fixed && last?.fixed) last.text += token;
    else runs.push({ text: token, fixed });
    offset += token.length;
  }
  return runs;
}

async function centerParagraph(source: TextNode, current: () => boolean, superscript: boolean): Promise<{ frame: FrameNode | null; message: string }> {
  const parent = source.parent;
  if (!parent || !('insertChild' in parent)) throw Error('无法放置多行结果');
  const text = source.characters;
  const rows = await readRenderedRows(source);
  const frame = figma.createFrame();
  try {
    parent.insertChild(parent.children.indexOf(source), frame);
    frame.fills = [];
    frame.clipsContent = false;
    frame.resizeWithoutConstraints(source.width, source.height);
    frame.x = source.x;
    frame.y = source.y;
    frame.name = source.name + ' · 逐行排版';
    let changed = 0;
    for (const row of rows) {
      const piece = source.clone();
      frame.appendChild(piece);
      if (row.end < text.length) piece.deleteCharacters(row.end, text.length);
      if (row.start) piece.deleteCharacters(0, row.start);
      piece.textAutoResize = 'WIDTH_AND_HEIGHT';
      piece.textAlignHorizontal = 'LEFT';
      piece.textAlignVertical = 'TOP';
      piece.paragraphIndent = 0;
      const [local] = await readRenderedRows(piece);
      piece.x = row.x - local.x;
      piece.y = row.baseline - local.baseline;
      const kinds = [/[A-Za-z]/, /[0-9]/, /[\u3400-\u9fff]/].filter(pattern => pattern.test(piece.characters));
      if (superscript ? superscriptMask(piece.characters).includes(true) : kinds.length >= 2) {
        const result = await centerText(piece, current, superscript);
        if (result.frame) changed++;
      }
    }
    if (!current() || source.removed || source.characters !== text) throw Error('选区或文案已改变，请重新点击');
    if (!changed) { frame.remove(); return { frame: null, message: superscript ? '本段没有需要上标的符号' : alignedMessage }; }
    frame.setPluginData('visualParagraphSource', source.id);
    source.setPluginData('visualCenterResult', frame.id);
    source.visible = false;
    return { frame, message: '已逐行处理，共 ' + rows.length + ' 行，调整 ' + changed + ' 行' };
  } catch (error) { frame.remove(); throw error; }
}

async function centerText(source: TextNode, current: () => boolean, superscript: boolean): Promise<{ frame: FrameNode | null; message: string }> {
  const parent = source.parent;
  if (!parent || !(parent.type === 'PAGE' || parent.type === 'GROUP' || parent.type === 'FRAME' && parent.layoutMode === 'NONE')) throw Error('请在画布或普通画框中选择文本');
  if (source.rotation) throw Error('请选择未旋转的文本');
  if (source.locked || !source.visible || source.hasMissingFont) throw Error('请确认文本可见、已解锁且字体可用');
  if (source.textAutoResize !== 'WIDTH_AND_HEIGHT' || /[\r\n\u2028\u2029]/.test(source.characters)) {
    return centerParagraph(source, current, superscript);
  }
  const text = source.characters;
  if (superscript && source.getPluginData('symbolSuperscript')) return { frame: null, message: '符号已是上标' };
  if (superscript && !superscriptMask(text).includes(true)) throw Error('未找到罗马数字或星号');
  const tokens = text.match(/[A-Za-z]+|[0-9]+(?:[.,][0-9]+)*(?:[%％‰℃℉°])?|[\u3400-\u9fff]+|[^A-Za-z0-9\u3400-\u9fff]+/g) || [];
  const runs = visualRuns(text, tokens);
  if (!superscript && runs.length === 1 && runs[0].fixed && superscriptMask(text).some((v, i) => v && !/[*＊]/.test(text[i]))) {
    return { frame: null, message: '罗马数字已保留原字距，无需移动' };
  }
  const hasChinese = tokens.some(t => /[\u3400-\u9fff]/.test(t));
  const hasLetters = tokens.some(t => /^[A-Za-z]+$/.test(t));
  const hasDigits = tokens.some(t => /^[0-9]/.test(t));
  if (!superscript && Number(hasChinese) + Number(hasLetters) + Number(hasDigits) < 2) {
    throw Error('所选文本需包含中文、英文、数字中的至少两类');
  }
  const reference = hasChinese ? /[\u3400-\u9fff]/ : /^[A-Za-z]+$/;
  const movable = hasChinese ? /^[A-Za-z0-9]/ : /^[0-9]/;
  if (source.removed || source.characters !== text || !current()) throw Error('选区或文字已改变，请重新点击');
  const frame = figma.createFrame();
  try {
    parent.insertChild(parent.children.indexOf(source), frame);
    frame.name = source.name + (superscript ? ' · 符号上标' : ' · 视觉居中');
    frame.fills = [];
    frame.clipsContent = false;
    frame.layoutMode = 'HORIZONTAL';
    frame.counterAxisAlignItems = 'BASELINE';
    frame.primaryAxisSizingMode = frame.counterAxisSizingMode = 'AUTO';
    frame.itemSpacing = 0;
    frame.x = source.x;
    frame.y = source.y;
    const pieces: TextNode[] = [];
    let start = 0;
    for (const run of runs) {
      const token = run.text;
      const piece = source.clone();
      frame.appendChild(piece);
      const end = start + token.length;
      if (end < text.length) piece.deleteCharacters(end, text.length);
      if (start) piece.deleteCharacters(0, start);
      if (run.fixed) piece.setPluginData('visualCenterFixed', '1');
      piece.name = token.trim() || '空格';
      pieces.push(piece);
      start = end;
    }
    // Capture the positions after Figma has aligned all the different font baselines.
    const positions = pieces.map(piece => ({ x: piece.x, y: piece.y }));
    frame.layoutMode = 'NONE';
    pieces.forEach((piece, i) => { piece.x = positions[i].x; piece.y = positions[i].y; });
    const message = superscript ? superscriptPieces(frame, pieces) : alignPieces(frame, pieces, reference, movable);
    if (!superscript && message === alignedMessage) {
      frame.remove();
      return { frame: null, message };
    }
    frame.x = source.x + (source.width - frame.width) / 2;
    frame.setPluginData('visualCenterSource', source.id);
    source.setPluginData('visualCenterResult', frame.id);
    source.visible = false;
    return { frame, message };
  } catch (e) {
    source.visible = true;
    source.setPluginData('visualCenterResult', '');
    frame.remove();
    throw e;
  }
}

const alignedMessage = '字体已协调，保留原排版';

function alignPieces(frame: FrameNode, pieces: TextNode[], reference: RegExp, movable: RegExp): string {
  const centers: number[] = [];
  for (const piece of pieces.filter(p => reference.test(p.characters))) {
    const index = piece.characters.search(reference);
    const sample = /[\u3400-\u9fff]/.test(piece.characters[index]) ? '中' : 'H';
    const center = metricCenter(piece, frame, sample, index);
    if (center !== null) centers.push(center);
  }
  const offsets: number[] = [];
  const targets = pieces.filter(p => !p.getPluginData('visualCenterFixed') && movable.test(p.characters));
  if (!centers.length || !targets.length) return alignedMessage;
  centers.sort((a, b) => a - b);
  const target = (centers[Math.floor((centers.length - 1) / 2)] + centers[Math.floor(centers.length / 2)]) / 2;
  const moves: number[] = [];
  for (const piece of targets) {
    const center = metricCenter(piece, frame, /^[0-9]/.test(piece.characters) ? '0' : 'H');
    const delta = center === null ? 0 : target - center;
    const tolerance = Math.max(1, typeof piece.fontSize === 'number' ? piece.fontSize * 0.06 : 1);
    moves.push(Math.abs(delta) > tolerance ? Math.round(delta * 100) / 100 : 0);
  }
  if (moves.every(move => move === 0)) return alignedMessage;
  for (const [index, piece] of targets.entries()) {
    const delta = moves[index];
    piece.y += delta;
    piece.setPluginData('visualCenterLatin', '1');
    offsets.push(delta);
  }
  if (targets.length === 1) {
    const label = /^[0-9]/.test(targets[0].characters) ? '数字' : '英文';
    return label + (offsets[0] === 0 ? '已居中' : (offsets[0] > 0 ? '下移 ' : '上移 ') + Math.abs(offsets[0]) + ' px');
  }
  const digits = targets.filter(piece => /^[0-9]/.test(piece.characters)).length;
  return '已对齐' + [digits && (digits + ' 段数字'), targets.length > digits && ((targets.length - digits) + ' 段英文')].filter(Boolean).join('、');
}

export async function visualCenter(selection: SceneNode[], superscript = false): Promise<string> {
  const targets: (TextNode | FrameNode)[] = [];
  const seen = new Set<string>();
  function visit(node: SceneNode) {
    if (seen.has(node.id) || !node.visible || node.locked) return;
    seen.add(node.id);
    if (node.type === 'FRAME' && node.getPluginData('visualCenterSource')) targets.push(node);
    else if (node.type === 'TEXT') targets.push(node);
    else if (node.type === 'GROUP' || node.type === 'FRAME' || node.type === 'SECTION') node.children.forEach(visit);
  }
  selection.forEach(visit);
  if (!targets.length) throw Error('请选择含可编辑混排文本的图层组、画框或文本');
  // Work through the original selection. Hiding a completed source can remove it
  // from Figma's live selection before the other lines have been processed.
  const page = figma.currentPage;
  const current = () => figma.currentPage.id === page.id;
  let completed = 0;
  let skipped = 0;
  let reason = '';
  let message = '';
  const replacements = new Map<string, FrameNode>();
  // Resolve all asynchronous font loads before the first canvas mutation.
  const failedFonts = new Map<string, string>();
  {
    const loads = new Map<string, Promise<void>>();
    await Promise.all(targets.map(async node => {
      try {
        const texts = node.type === 'TEXT' ? [node] : node.children.filter((p): p is TextNode => p.type === 'TEXT' && p.visible);
        const fonts = texts.flatMap(p => p.getRangeAllFontNames(0, p.characters.length));
        await Promise.all(fonts.map(font => {
          const key = JSON.stringify(font);
          let load = loads.get(key);
          if (!load) {
            load = figma.loadFontAsync(font);
            loads.set(key, load);
          }
          return load;
        }));
      } catch (error) { failedFonts.set(node.id, error instanceof Error ? error.message : String(error)); }
    }));
  }
  async function processTarget(node: TextNode | FrameNode) {
    if (!current()) return;
    try {
      if (failedFonts.has(node.id)) throw Error(failedFonts.get(node.id));
      if (node.type === 'TEXT') {
        const result = await centerText(node, current, superscript);
        message = result.message;
        if (result.frame) replacements.set(node.id, result.frame);
      } else {
        const pieces = node.children.filter((p): p is TextNode => p.type === 'TEXT' && p.visible);
        const chinese = pieces.some(p => /[\u3400-\u9fff]/.test(p.characters));
        message = superscript ? superscriptPieces(node, pieces) : alignPieces(node, pieces.filter(p => !p.getPluginData('symbolSuperscript')), chinese ? /[\u3400-\u9fff]/ : /^[A-Za-z]+$/, chinese ? /^[A-Za-z0-9]/ : /^[0-9]/);
      }
      completed++;
    } catch (e) {
      skipped++;
      if (!reason) reason = e instanceof Error ? e.message : String(e);
    }
  }
  await Promise.all(targets.map(processTarget));
  if (!current()) return '选区已改变，已完成 ' + completed + ' 个文本';
  if (!completed) throw Error(targets.length === 1 ? reason : '已跳过 ' + skipped + ' 个文本。' + reason);
  const live = page.selection;
  const liveIds = new Set(live.map(n => n.id));
  const expected = new Set(selection.map(n => n.id));
  const stillProcessingSelection = live.every(n => expected.has(n.id)) &&
    selection.every(n => liveIds.has(n.id) || replacements.has(n.id));
  if (stillProcessingSelection && selection.some(n => replacements.has(n.id))) {
    page.selection = selection.map(n => replacements.get(n.id) || n).filter(n => !n.removed);
  }
  if (targets.length === 1) return message;
  return (superscript ? '已处理符号上标 ' : '已视觉居中 ') + completed + ' 个文本' + (skipped ? '，跳过 ' + skipped + ' 个。' + reason : '');
}

export async function adjustVisualCenter(frame: FrameNode | null, action: string): Promise<string> {
  if (!frame) throw Error('请先选中视觉居中的结果');
  if (action === 'restore') {
    const original = await resolveBackup(frame);
    const parent = frame.parent;
    if (!parent || !('insertChild' in parent)) throw Error('无法在当前画框位置还原原文');
    const transform = frame.relativeTransform;
    parent.insertChild(parent.children.indexOf(frame), original);
    if ('layoutMode' in parent && parent.layoutMode !== 'NONE') original.layoutPositioning = frame.layoutPositioning;
    original.relativeTransform = transform;
    centerAfterTextChange(original, frame.width, transform);
    original.visible = true;
    original.setPluginData('visualCenterResult', '');
    figma.currentPage.selection = [original];
    frame.remove();
    return '已还原原文';
  }
  const dy = action === 'up' ? -1 : 1;
  if (frame.getPluginData('visualParagraphSource')) {
    for (const row of frame.children) if (row.type === 'FRAME' && row.getPluginData('visualCenterSource')) await adjustVisualCenter(row, action);
    return dy < 0 ? '各行目标片段上移 1 px' : '各行目标片段下移 1 px';
  }
  for (const piece of frame.children) if (piece.getPluginData('visualCenterLatin')) piece.y += dy;
  return dy < 0 ? '目标片段上移 1 px' : '目标片段下移 1 px';
}
