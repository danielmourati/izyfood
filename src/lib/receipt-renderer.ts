/** Interpret only the formatting commands emitted by our receipt builders.
 * UTF-8 here is solely for browser rendering; physical printers keep calibration.
 */
interface ReceiptLine {
  text: string;
  bold: boolean;
  double: boolean;
  align: 'left' | 'center' | 'right';
}

export function receiptLines(bytes: Uint8Array): ReceiptLine[] {
  const lines: ReceiptLine[] = [];
  let bold = false;
  let double = false;
  let align: ReceiptLine['align'] = 'left';
  let content: number[] = [];
  let lineStyle: Omit<ReceiptLine, 'text'> = { bold, double, align };
  const flush = () => {
    lines.push({ text: new TextDecoder().decode(new Uint8Array(content)), ...lineStyle });
    content = [];
    lineStyle = { bold, double, align };
  };
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i];
    if (byte === 0x1c) {
      // FS commands: FS . / FS & (2 bytes), FS C n / FS ! n (3 bytes)
      const command = bytes[i + 1];
      i += command === 0x43 || command === 0x21 ? 2 : 1;
      continue;
    }
    if (byte === 0x1b || byte === 0x1d) {
      const command = bytes[i + 1];
      const value = bytes[i + 2];
      if (byte === 0x1b && command === 0x40) {
        bold = false; double = false; align = 'left'; i += 1;
      } else {
        if (byte === 0x1b && command === 0x45) bold = value === 1;
        if (byte === 0x1b && command === 0x61) align = value === 1 ? 'center' : value === 2 ? 'right' : 'left';
        if (byte === 0x1d && command === 0x21) double = value === 0x11;
        i += 2;
      }
      if (content.length === 0) lineStyle = { bold, double, align };
    } else if (byte === 0x0a) {
      flush();
    } else if (byte >= 0x20) {
      if (content.length === 0) lineStyle = { bold, double, align };
      content.push(byte);
    }
  }
  if (content.length) flush();
  while (lines.at(-1)?.text === '') lines.pop();
  return lines;
}

export function receiptPlainText(bytes: Uint8Array, columns: number): string {
  return receiptLines(bytes).map(line => {
    const width = line.double ? Math.floor(columns / 2) : columns;
    const gap = Math.max(0, width - line.text.length);
    const padding = line.align === 'center' ? Math.floor(gap / 2) : line.align === 'right' ? gap : 0;
    return ' '.repeat(padding) + line.text;
  }).join('\n');
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function splitReceiptChunksByCut(bytes: Uint8Array): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  let start = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i];
    if (byte === 0x1c) {
      const command = bytes[i + 1];
      i += command === 0x43 || command === 0x21 ? 2 : 1;
      continue;
    }
    if (byte === 0x1b || byte === 0x1d) {
      const command = bytes[i + 1];
      if (byte === 0x1d && command === 0x56) {
        const end = Math.min(bytes.length, i + 3);
        const slice = bytes.slice(start, end);
        if (slice.length > 0) chunks.push(slice);
        start = end;
        i += 2;
        continue;
      }
      if (byte === 0x1b && command === 0x40) {
        i += 1;
      } else {
        i += 2;
      }
    }
  }
  if (start < bytes.length) {
    const rest = bytes.slice(start);
    if (rest.length > 0) chunks.push(rest);
  }
  return chunks.length > 0 ? chunks : [bytes];
}

function singleReceiptHtml(bytes: Uint8Array, columns: number, extraClass = ''): string {
  const lines = receiptLines(bytes).map(line => {
    const isPaidStrikethrough = line.text.includes('[PAGO]');
    const className = `receipt-line${line.double ? ' receipt-double' : ''}${line.bold ? ' receipt-bold' : ''}${isPaidStrikethrough ? ' receipt-strikethrough' : ''}`;
    return `<div class="${className}" style="text-align:${line.align}">${escapeHtml(line.text) || '&#8203;'}</div>`;
  }).join('');
  return `<div class="thermal-receipt${extraClass}" style="--receipt-columns:${columns}">${lines}</div>`;
}

export function receiptHtml(bytes: Uint8Array, columns: number): string {
  const chunks = splitReceiptChunksByCut(bytes);
  if (chunks.length <= 1) {
    return singleReceiptHtml(bytes, columns);
  }
  return chunks
    .map((chunk, idx) =>
      singleReceiptHtml(chunk, columns, ' receipt-cut-ticket') +
      (idx < chunks.length - 1 ? '<div class="receipt-cut-divider">✂ - - - - - - - - - - - - - -</div>' : ''),
    )
    .join('');
}

/** Shared by in-app previews and the browser print document. Colors inherit. */
export const RECEIPT_HTML_STYLES = `
  .thermal-receipt { font-family: 'Courier New', monospace; font-size: 11px; line-height: 1.15; letter-spacing: 0; width: calc(var(--receipt-columns) * 1ch); margin: 0 auto; }
  .thermal-receipt .receipt-line { white-space: pre; min-height: 1.15em; margin: 0; padding: 0; }
  .thermal-receipt .receipt-bold { font-weight: 700; }
  .thermal-receipt .receipt-double { font-size: 2em; line-height: 1.15; }
  .thermal-receipt .receipt-strikethrough { text-decoration: line-through; opacity: 0.72; }
  .receipt-cut-ticket { page-break-after: always; }
  .receipt-cut-divider { text-align: center; font-family: monospace; font-size: 10px; color: #888; margin: 10px 0; border-top: 1px dashed #aaa; padding-top: 4px; }
`;