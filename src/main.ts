import { acceptRenderedRows } from './features/rendered-rows';
import { editableLines, lineText, editLine } from './features/edit-line';
import { visualCenter, adjustVisualCenter } from './features/visual-center';
import { reflect } from './features/reflect';
import { warmFontPresets, applyFontMix, detectFontMix, collapseFontFamilies, FontFamily, FontMixConfig } from './features/font-mixer';
import { applyStyles, StyleConfig, readPaintConfig } from './features/bulk-styles';
import { exportNodes, ExportConfig } from './features/export-compress';
import { applySkew, analyseSkew, pickSkewTarget, SkewConfig } from './features/skew';
import { applyAutoKerning, kernCenteredLine } from './features/auto-kerning';
import { getSelectedNodes, getTextNodes, getStyleableNodes } from './shared/selection';

// 从 Paint 数组里取第一个纯色填充的颜色（无则 null）
function firstSolidColor(paints: Paint[]): RGB | null {
  for (const p of paints) {
    if (p.type === 'SOLID') return p.color;
  }
  return null;
}

function collectColorSamples(nodes: SceneNode[]): Array<{ r: number; g: number; b: number; a: number; blendMode?: BlendMode; label: string }> {
  const out: Array<{ r: number; g: number; b: number; a: number; blendMode?: BlendMode; label: string }> = [];
  const addPaints = (paints: readonly Paint[] | undefined, label: string) => {
    for (const paint of paints || []) {
      if (paint.type === 'SOLID') out.push({ ...paint.color, a: paint.opacity ?? 1, blendMode: paint.blendMode, label });
      else if ('gradientStops' in paint) {
        paint.gradientStops.forEach((stop, index) => out.push({ ...stop.color, a: stop.color.a ?? 1, blendMode: paint.blendMode, label: `${label} 色标 ${index + 1}` }));
      }
    }
  };
  const visit = (node: SceneNode) => {
    const fills = 'fills' in node ? (node as any).fills : undefined;
    const strokes = 'strokes' in node ? (node as any).strokes : undefined;
    addPaints(fills !== figma.mixed ? fills as readonly Paint[] : undefined, `${node.name} 填充`);
    addPaints(strokes !== figma.mixed ? strokes as readonly Paint[] : undefined, `${node.name} 描边`);
    if ('effects' in node) for (const effect of node.effects) {
      if ('color' in effect) out.push({ ...effect.color, a: effect.color.a ?? 1, blendMode: effect.blendMode, label: `${node.name} ${effect.type === 'INNER_SHADOW' ? '内阴影' : '投影'}` });
    }
    if ('children' in node) for (const child of node.children) visit(child as SceneNode);
  };
  nodes.forEach(visit);
  const seen = new Set<string>();
  return out.filter(sample => { const key = `${sample.r},${sample.g},${sample.b},${sample.a},${sample.blendMode || 'NORMAL'}`; if (seen.has(key)) return false; seen.add(key); return true; }).slice(0, 32);
}

// 构建时由 esbuild 注入的 UI 面板 HTML 字符串（见 esbuild.config.js 的 define）
declare const __html__: string;

// 插件内核：打开 UI，按消息类型路由到四个功能模块
// 注意：第一个参数必须是 HTML 字符串，Figma 运行时会严格校验，
// 传 undefined / 省略都会报 "Property showUI failed validation: Required value missing"
const PANEL_WIDTH = 400;
figma.showUI(__html__, { width: PANEL_WIDTH, height: 920 });

/* ============================================================
   方案预设的持久化
   ------------------------------------------------------------
   为什么不能用 localStorage：Figma 把插件 UI 的 HTML 以 data: URL 塞进 iframe，
   这种页面没有域名（opaque origin），浏览器会直接拒绝 localStorage / cookie
   的读写（SecurityError）。而 iframe 里取不到 figma.* API，
   所以持久化只能由主线程通过 figma.clientStorage 完成，UI 侧发消息委托。
   ============================================================ */
const STORE_KEY = 'figma-toolbox-presets';

// 启动即预加载已保存方案的目标字体，不阻塞面板或修改文档。
void figma.clientStorage.getAsync(STORE_KEY)
  .then(data => warmFontPresets(data?.fontPresets))
  .catch(() => {});

figma.on('selectionchange', () => {
  figma.ui.postMessage({ type: 'selection-changed' });
});

/* ============================================================
   字体家族列表：按需加载 + 进程内缓存
   ------------------------------------------------------------
   为什么不在插件启动时就拉：figma.listAvailableFontsAsync() 要把本机全部
   字体跨进程序列化，字体装得多的机器上耗时可达数秒。而「识别选中文本」
   「应用字体混排」都不需要它——启动就拉会让用户看到「面板开着却不能用」。

   加载时机改由 UI 决定（打开字体下拉时，或面板空闲后预热），
   并且只在首次真正请求一次，之后命中缓存立即返回。
   ============================================================ */
let fontFamilies: FontFamily[] | null = null;

figma.ui.onmessage = async (msg: any) => {
  if (msg.type === 'rendered-rows') return acceptRenderedRows(msg);
  if (msg.type === 'reflect') return reflect(msg.options, msg.token);
  // UI 请求字体库（首次较慢，之后走缓存）
  if (msg.type === 'list-fonts') {
    try {
      if (!fontFamilies) {
        const fonts = await figma.listAvailableFontsAsync();
        fontFamilies = collapseFontFamilies(fonts);
      }
      figma.ui.postMessage({ type: 'fonts-list', families: fontFamilies });
    } catch (e) {
      // 拉取失败也要回包，否则 UI 会永远停在「正在加载字体库…」
      fontFamilies = null;
      figma.ui.postMessage({
        type: 'fonts-list',
        families: [],
        error: e instanceof Error ? e.message : String(e),
      });
    }
    return;
  }

  // UI 请求读回已保存的方案预设
  if (msg.type === 'reflection-presets') {
    const key = 'figma-toolbox-reflections-v1';
    try {
      const items = msg.items ?? (await figma.clientStorage.getAsync(key)) ?? [];
      if (!Array.isArray(items)) throw Error('预设数据格式错误');
      if (msg.items) await figma.clientStorage.setAsync(key, items);
      figma.ui.postMessage({type:'reflection-presets-result', items});
    } catch (e) {
      figma.ui.postMessage({type:'reflection-presets-result', error:String(e)});
    }
    return;
  }
  if (msg.type === 'storage-load') {
    try {
      const data = await figma.clientStorage.getAsync(STORE_KEY);
      figma.ui.postMessage({ type: 'storage-data', data: data || null });
    } catch (e) {
      figma.notify('读取方案失败：' + (e instanceof Error ? e.message : String(e)));
    }
    return;
  }

  // UI 请求落盘方案预设（字体混排 + 批量样式两套一起写）
  if (msg.type === 'storage-save') {
    try {
      const d = msg.data || {};
      void warmFontPresets(d.fontPresets);
      await figma.clientStorage.setAsync(STORE_KEY, {
        fontPresets: Array.isArray(d.fontPresets) ? d.fontPresets : [],
        stylePresets: Array.isArray(d.stylePresets) ? d.stylePresets : [],
      });
    } catch (e) {
      figma.notify('保存方案失败：' + (e instanceof Error ? e.message : String(e)));
    }
    return;
  }

  // UI 侧的轻量提示（方案切换 / 保存等）
  if (msg.type === 'notify') {
    figma.notify(String(msg.msg || ''));
    return;
  }

  // UI 请求按当前标签页内容调整面板高度，避免内容被截断或短页面留大片空白
  if (msg.type === 'resize') {
    const raw = Number(msg.height);
    // Grow to the measured panel, including newly added export rows.
    const h = Math.max(320, Number.isFinite(raw) ? Math.ceil(raw) : 720);
    figma.ui.resize(PANEL_WIDTH, h);
    return;
  }

  const sel = getSelectedNodes();

  if (msg.type === 'read-copy') {
    const lines = editableLines(sel).map(n => ({ id: n.id, text: lineText(n), name: n.name }));
    figma.ui.postMessage({ type: 'copy-lines', lines, request: msg.request });
    return;
  }
  if (msg.type === 'write-copy') {
    try {
      await editLine(msg.id, msg.previous, msg.value);
      figma.ui.postMessage({ type: 'copy-written', id: msg.id, value: msg.value, request: msg.request });
    } catch (e) {
      figma.ui.postMessage({ type: 'copy-written', id: msg.id, error: e instanceof Error ? e.message : String(e), request: msg.request });
    }
    return;
  }
  // 识别选中文本图层的实际字体混排（字体/字号/颜色）
  const centered = sel.length === 1 && sel[0].type === 'FRAME' && (sel[0].getPluginData('visualCenterSource') || sel[0].getPluginData('visualParagraphSource')) ? sel[0] : null;
  if (msg.type === 'visual-center' || msg.type === 'symbol-superscript') {
    try {
      if (msg.action === 'restore' && centered?.id !== msg.frameId) throw Error('选区已改变，请重新选择要还原的结果');
      const message = msg.action ? await adjustVisualCenter(centered, msg.action) : await visualCenter(sel, msg.type === 'symbol-superscript');
      const selected = figma.currentPage.selection;
      const editable = selected.length === 1 && selected[0].type === 'FRAME' && !!(selected[0].getPluginData('visualCenterSource') || selected[0].getPluginData('visualParagraphSource'));
      figma.ui.postMessage({ type: 'visual-center-done', message, editable, frameId: editable ? selected[0].id : undefined });
    } catch (e) {
      figma.ui.postMessage({ type: 'visual-center-done', message: e instanceof Error ? e.message : String(e), editable: !!centered, frameId: centered?.id });
    }
    return;
  }
  if (msg.type === 'detect-font') figma.ui.postMessage({ type: 'visual-selection', editable: !!centered, frameId: centered?.id });
  if (msg.type === 'detect-font') {
    const texts = getTextNodes(sel);
    const node = texts[0];
    if (!node) {
      figma.ui.postMessage({ type: 'detect-font-result', empty: true });
      return;
    }
    // 字号汇总所有选中文本，分别报告中英文的统一值或混合状态。
    const d = detectFontMix(texts);
    figma.ui.postMessage({
      type: 'detect-font-result',
      cnFont: d.cnFont ? { family: d.cnFont.family, style: d.cnFont.style } : null,
      enFont: d.enFont ? { family: d.enFont.family, style: d.enFont.style } : null,
      cnSize: d.cnSize,
      cnSizeMixed: d.cnSizeMixed,
      enSize: d.enSize,
      enSizeMixed: d.enSizeMixed,
      cnColor: d.cnColor,
      enColor: d.enColor,
    });
    return;
  }

  if (msg.type === 'color-samples') {
    figma.ui.postMessage({ type: 'color-samples', samples: collectColorSamples(sel) });
    return;
  }

  // 识别选中图形图层的实际样式（填充/圆角/描边/阴影）
  if (msg.type === 'detect-style') {
    const shapes = getStyleableNodes(sel);
    const node = shapes[0] as SceneNode & {
      fills?: Paint[]; cornerRadius?: number; strokes?: Paint[];
      strokeWeight?: number; strokeAlign?: string; effects?: Effect[];
    };
    if (!node) {
      figma.ui.postMessage({ type: 'detect-style-result', empty: true });
      return;
    }
    const fills = (node.fills as Paint[]) || [];
    // 识别纯色或渐变（渐变会带类型、角度、色标）
    const fillCfg = readPaintConfig(fills[0]);
    const rawR = node.cornerRadius;
    const radius = typeof rawR === 'number' ? rawR : null;
    const strokes = (node.strokes as Paint[]) || [];
    const strokeCfg = readPaintConfig(strokes[0]);
    const rawW = node.strokeWeight;
    const strokeWeight = typeof rawW === 'number' ? rawW : 0;
    const align = (node.strokeAlign as string) || 'INSIDE';
    const effects = (node.effects as Effect[]) || [];
    const shadow = effects.find((e) => e.type === 'DROP_SHADOW') as DropShadowEffect | undefined;
    const innerShadow = effects.find(e => e.type === 'INNER_SHADOW') as InnerShadowEffect | undefined;
    const layerBlur = effects.find(e => e.type === 'LAYER_BLUR') as BlurEffect | undefined;
    const backgroundBlur = effects.find(e => e.type === 'BACKGROUND_BLUR') as BlurEffect | undefined;

    figma.ui.postMessage({
      type: 'detect-style-result',
      fillOn: !!fillCfg,
      fill: fillCfg,
      radiusOn: radius !== null,
      radius,
      strokeOn: strokes.length > 0,
      stroke: strokeCfg,
      strokeWeight,
      strokeAlign: align,
      shadowOn: !!shadow,
      shadow: shadow ? {
        blendMode: shadow.blendMode,
        color: { r: shadow.color.r, g: shadow.color.g, b: shadow.color.b, a: shadow.color.a ?? 1 },
        offsetX: shadow.offset.x,
        offsetY: shadow.offset.y,
        blur: shadow.radius,
        spread: shadow.spread ?? 0,
      } : null,
      innerShadowOn: !!innerShadow,
      innerShadow: innerShadow ? {
        color: { ...innerShadow.color }, blendMode: innerShadow.blendMode,
        offsetX: innerShadow.offset.x, offsetY: innerShadow.offset.y,
        blur: innerShadow.radius, spread: innerShadow.spread ?? 0,
      } : null,
      layerBlurOn: !!layerBlur,
      layerBlur: layerBlur ? { radius: layerBlur.radius } : null,
      backgroundBlurOn: !!backgroundBlur,
      backgroundBlur: backgroundBlur ? { radius: backgroundBlur.radius } : null,
    });
    return;
  }


  // 识别选中图层的当前斜切角度（从变换矩阵反推，与写入端使用同一套约定）
  if (msg.type === 'detect-skew') {
    const target = pickSkewTarget(getSelectedNodes()[0]);
    if (!target) {
      figma.ui.postMessage({ type: 'detect-skew-result', empty: true });
      return;
    }
    const st = analyseSkew(target.relativeTransform as unknown as Transform);
    figma.ui.postMessage({
      type: 'detect-skew-result',
      skewX: Math.round(st.skewX),
      skewY: Math.round(st.skewY),
      rotation: Math.round(st.rotation),
      name: target.name,
    });
    return;
  }

  if (msg.type === 'font-mixer') {
    let texts: TextNode[] = [];
    // 全流程包 try/catch：字体加载一抛错若不被兜住，整条消息就静默中断，
    // 用户看到的现象就是「点应用没反应」（不同设备装的字体不同，因此只在部分设备复现）。
    try {
      texts = getTextNodes(sel);
      // 先立刻应答：UI 可据此区分「消息没送达」与「正在加载字体」，
      // 避免字体加载慢时用户误以为按钮坏了。
      figma.ui.postMessage({ type: 'font-mixer-start', total: texts.length });
      const r = await applyFontMix(texts, msg.config as FontMixConfig);
      figma.ui.postMessage({ type: 'font-mixer-done', ...r, total: texts.length, empty: !texts.length });
      if (!texts.length) {
        figma.notify('请先选中至少一个文本图层', { error: true });
      } else if (r.missingFonts.length) {
        figma.notify(`字体在本机不可用：${r.missingFonts.join('、')}`, { error: true });
      } else if (r.failed.length) {
        figma.notify(`字体混排：成功 ${r.ok} 个，失败 ${r.failed.length} 个`, { error: true });
      } else if (r.timedOut) {
        figma.notify(`字体混排：已处理 ${r.ok} 个（部分字体加载超时，如有遗漏请重试）`);
      } else {
        figma.notify(`字体混排：已处理 ${r.ok} 个文本节点`);
      }
    } catch (e) {
      const m = (e as Error)?.message || String(e);
      figma.ui.postMessage({
        type: 'font-mixer-done', ok: 0, failed: [], missingFonts: [], total: texts.length, fatal: m,
      });
      figma.notify('字体混排失败：' + m, { error: true });
    }
  } else if (msg.type === 'auto-kerning') {
    const texts = getTextNodes(sel);
    let applied = 0; let failed = 0;
    const value = Number.isFinite(Number(msg.pairedOuterValue)) ? Number(msg.pairedOuterValue) : -45;
    const handled = new Set<string>();
    for (const node of texts) {
      try {
        const parent = node.parent;
        if (parent?.type === 'FRAME' && parent.getPluginData('visualCenterSource')) {
          if (handled.has(parent.id)) continue;
          handled.add(parent.id);
          applied += await kernCenteredLine(parent, value);
        } else {
          await Promise.all(node.getRangeAllFontNames(0, node.characters.length).map(font => figma.loadFontAsync(font)));
          const width = node.width;
          const x = node.x;
          applied += applyAutoKerning(node, value).applied;
          if (node.width !== width && !(parent && 'layoutMode' in parent && parent.layoutMode !== 'NONE' && node.layoutPositioning === 'AUTO')) {
            node.x = x + (width - node.width) / 2;
          }
        }
      } catch { failed++; }
    }
    figma.ui.postMessage({ type: 'auto-kerning-done', nodes: texts.length, applied, failed, empty: !texts.length });
    figma.notify(texts.length ? ('自动字符对微调：' + applied + ' 处') : '请先选中至少一个文本图层', { error: !texts.length });
  } else if (msg.type === 'bulk-styles') {
    const shapes = getStyleableNodes(sel);
    // 同样要给出明确反馈：选中分组/画框时它们本身没有 fills，会被过滤成 0 个，
    // 旧代码此时完全静默，用户会以为按钮坏了。
    try {
      applyStyles(shapes, msg.config as StyleConfig);
      figma.ui.postMessage({ type: 'bulk-styles-done', count: shapes.length, total: sel.length });
      if (!shapes.length) {
        figma.notify('未选中可套用样式的图层（分组/画框请选中内部图层）', { error: true });
      } else {
        figma.notify(`批量样式：已处理 ${shapes.length} 个节点`);
      }
    } catch (e) {
      const m = (e as Error)?.message || String(e);
      figma.ui.postMessage({ type: 'bulk-styles-done', count: 0, total: sel.length, fatal: m });
      figma.notify('批量样式失败：' + m, { error: true });
    }
  } else if (msg.type === 'skew') {
    const nodes = getSelectedNodes();
    const r = applySkew(nodes, msg.config as SkewConfig);
    figma.notify(
      r.applied
        ? `斜切：已处理 ${r.applied} 个图层`
        : '斜切：没有可写入变换的图层（可能被锁定或受自动布局约束）',
    );
    figma.ui.postMessage({ type: 'skew-done', applied: r.applied, total: r.total });
  } else if (msg.type === 'export') {
    const r = await exportNodes(sel, (msg.configs || msg.config) as ExportConfig[] | ExportConfig, (item, cfg) => {
      // 把「相对路径 + 字节流」回传 UI，由 UI 侧重编码质量后落盘
      figma.ui.postMessage({
        type: 'export-chunk',
        path: item.path,
        bytes: item.bytes,
        format: cfg.format,
        quality: cfg.quality,
      });
    });
    // count 供 UI 侧校验「分片是否全部归队」：JPG/WebP 在 UI 侧要过 canvas 重编码（异步），
    // 若 UI 直接按收到的分片打包，末尾节点会被漏掉，表现为「选中 6 个只导出 4 个」。
    figma.ui.postMessage({ type: 'export-done', count: r.ok, failed: r.failed });
    figma.notify(
      r.failed.length
        ? `导出完成：${r.ok} 个；${r.failed.length} 个失败（${r.failed.slice(0, 3).join('、')}${r.failed.length > 3 ? '…' : ''}）`
        : r.ok
          ? `导出完成：共 ${r.ok} 个文件`
          : '导出失败：没有可导出的节点',
    );
  }
};





