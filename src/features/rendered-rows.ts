export type RenderedRow = { start: number; end: number; x: number; baseline: number };
let serial = 0;
const pending = new Map<number, (message: { rows?: RenderedRow[]; error?: string }) => void>();

export function acceptRenderedRows(message: { id: number; rows?: RenderedRow[]; error?: string }) {
  pending.get(message.id)?.(message);
}

export async function readRenderedRows(text: TextNode): Promise<RenderedRow[]> {
  const svg = await text.exportAsync({ format: 'SVG_STRING', svgOutlineText: false, useAbsoluteBounds: true });
  const id = ++serial;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { pending.delete(id); reject(Error('分行读取超时')); }, 10000);
    pending.set(id, message => {
      clearTimeout(timeout);
      pending.delete(id);
      if (message.error || !message.rows?.length) reject(Error(message.error || '无法读取完整分行'));
      else resolve(message.rows);
    });
    figma.ui.postMessage({ type: 'parse-rendered-rows', id, svg, text: text.characters });
  });
}
