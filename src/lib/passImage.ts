/**
 * The day pass as a picture to send: 1080 × 1350 (fits a WhatsApp status and an Instagram post),
 * drawn straight onto a canvas with the app's own fonts, so it looks the same on every phone.
 */
export interface PassDrawing {
  runs: { pts: [number, number][]; color: string; black: boolean }[];
  lifts: (readonly [[number, number], [number, number]])[];
  /** the box the drawing was made for */
  w: number;
  h: number;
}

export interface PassContent {
  eyebrow: string;
  date: string;
  name: string;
  stats: [string, string, string?][];
  drawing: PassDrawing | null;
  footer: string;
}

const W = 1080;
const H = 1350;
const INK = '#eef3fa';
const MUTED = '#93a3bd';
const GLOW = '#ff9b78';
const CARD = '#121c30';
const BG0 = '#0a1222';
const BG1 = '#0d1830';
const UI = "'Inter Tight Variable', 'Inter Tight', system-ui, sans-serif";
const DISPLAY = "'Barlow Condensed', 'Inter Tight Variable', system-ui, sans-serif";

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((ok) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => ok(null);
    img.src = src;
  });
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

export async function renderPass(p: PassContent): Promise<Blob> {
  await Promise.all([
    document.fonts?.load(`700 120px ${DISPLAY}`),
    document.fonts?.load(`600 30px ${UI}`),
    document.fonts?.load(`700 30px ${UI}`),
  ]).catch(() => {});
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;

  // night-blue ground with the mountain's own contour lines
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, BG1);
  g.addColorStop(1, BG0);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  const contours = await loadImage('/contours.svg');
  if (contours) {
    const t = document.createElement('canvas');
    t.width = W;
    t.height = H;
    const tc = t.getContext('2d')!;
    const s = Math.max(W / contours.width, H / contours.height);
    tc.drawImage(contours, (W - contours.width * s) / 2, (H - contours.height * s) / 2, contours.width * s, contours.height * s);
    tc.globalCompositeOperation = 'source-in';
    tc.fillStyle = 'rgba(148,170,205,0.16)';
    tc.fillRect(0, 0, W, H);
    c.drawImage(t, 0, 0);
  }

  // the ticket
  const X = 48;
  const Y = 48;
  const CW = W - X * 2;
  const CH = H - Y * 2;
  const PERF = 900;
  c.save();
  roundRect(c, X, Y, CW, CH, 36);
  c.fillStyle = CARD;
  c.shadowColor = 'rgba(0,0,0,0.45)';
  c.shadowBlur = 40;
  c.shadowOffsetY = 12;
  c.fill();
  c.restore();
  // notches where you'd tear it
  // (painted in the background colour: a transparent hole turns white in most photo viewers)
  c.fillStyle = g;
  for (const x of [X, X + CW]) {
    c.beginPath();
    c.arc(x, PERF, 26, 0, Math.PI * 2);
    c.fill();
  }
  c.save();
  c.strokeStyle = 'rgba(147,163,189,0.35)';
  c.lineWidth = 3;
  c.setLineDash([14, 12]);
  c.beginPath();
  c.moveTo(X + 44, PERF);
  c.lineTo(X + CW - 44, PERF);
  c.stroke();
  c.restore();

  // header
  c.textBaseline = 'alphabetic';
  c.fillStyle = GLOW;
  c.font = `700 30px ${UI}`;
  c.letterSpacing = '4px';
  c.fillText(p.eyebrow.toUpperCase(), X + 56, Y + 92);
  c.letterSpacing = '0px';
  c.fillStyle = MUTED;
  c.font = `600 32px ${UI}`;
  c.fillText(p.date, X + 56, Y + 142);
  c.fillStyle = INK;
  c.font = `700 112px ${DISPLAY}`;
  c.fillText(p.name || 'Mami', X + 52, Y + 262, CW - 104);

  // the route, drawn like a piste map
  const d = p.drawing;
  if (d) {
    const bx = X + 56;
    const by = Y + 300;
    const bw = CW - 112;
    const bh = PERF - by - 40;
    // fit the drawing's own extent, not the small box it was made for
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of [...d.runs.flatMap((r) => r.pts), ...d.lifts.flat()]) {
      x0 = Math.min(x0, q[0]);
      y0 = Math.min(y0, q[1]);
      x1 = Math.max(x1, q[0]);
      y1 = Math.max(y1, q[1]);
    }
    const s = Math.min(bw / Math.max(x1 - x0, 1), bh / Math.max(y1 - y0, 1));
    const ox = bx + (bw - (x1 - x0) * s) / 2 - x0 * s;
    const oy = by + (bh - (y1 - y0) * s) / 2 - y0 * s;
    const tx = ([x, y]: [number, number]): [number, number] => [ox + x * s, oy + y * s];
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const [a, b] of d.lifts) {
      const [ax, ay] = tx(a);
      const [bx2, by2] = tx(b);
      c.save();
      c.strokeStyle = 'rgba(238,243,250,0.55)';
      c.lineWidth = 3;
      c.setLineDash([3, 9]);
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(bx2, by2);
      c.stroke();
      c.restore();
      c.fillStyle = INK;
      for (const [x, y] of [[ax, ay], [bx2, by2]]) {
        c.beginPath();
        c.arc(x, y, 7, 0, Math.PI * 2);
        c.fill();
      }
    }
    const line = (pts: [number, number][]) => {
      c.beginPath();
      pts.forEach((q, i) => {
        const [x, y] = tx(q);
        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      });
    };
    for (const r of d.runs) {
      line(r.pts);
      c.strokeStyle = r.black ? 'rgba(238,243,250,0.9)' : CARD;
      c.lineWidth = r.black ? 16 : 14;
      c.stroke();
    }
    for (const r of d.runs) {
      line(r.pts);
      c.strokeStyle = r.color;
      c.lineWidth = 9;
      c.stroke();
    }
  }

  // the numbers, set like the print on a ticket
  const colW = (CW - 112) / 3;
  p.stats.slice(0, 6).forEach(([k, v, u], i) => {
    const x = X + 56 + (i % 3) * colW;
    const y = PERF + 90 + Math.floor(i / 3) * 170;
    c.fillStyle = MUTED;
    c.font = `600 26px ${UI}`;
    c.fillText(k.toUpperCase(), x, y, colW - 16);
    c.fillStyle = INK;
    c.font = `700 84px ${DISPLAY}`;
    c.fillText(v, x, y + 86, colW - 16);
    if (u) {
      const vw = Math.min(c.measureText(v).width, colW - 16);
      c.fillStyle = MUTED;
      c.font = `600 30px ${UI}`;
      c.fillText(u, x + vw + 8, y + 86);
    }
  });

  c.fillStyle = 'rgba(147,163,189,0.7)';
  c.font = `600 24px ${UI}`;
  c.textAlign = 'center';
  c.fillText(p.footer, W / 2, H - 20);

  return new Promise<Blob>((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('no image'))), 'image/png'));
}

/** Hand the picture to the phone's share sheet; false when this browser/app can't share files. */
export async function sharePicture(blob: Blob, fileName: string, title: string): Promise<'shared' | 'cancelled' | 'unsupported'> {
  const file = new File([blob], fileName, { type: 'image/png' });
  if (!navigator.canShare?.({ files: [file] })) return 'unsupported';
  try {
    await navigator.share({ files: [file], title });
    return 'shared';
  } catch (e) {
    return (e as Error)?.name === 'AbortError' ? 'cancelled' : 'unsupported';
  }
}

/**
 * The week as a drawing: every piste you skied, in its colour, and every lift you rode, from
 * the resort map itself (no stored tracks needed). Pistes skied more often draw on top.
 */
export function tripDrawing(
  pistes: { id: string; path: readonly (readonly number[])[]; difficulty: string }[],
  lifts: { id: string; path: readonly (readonly number[])[] }[],
  pisteCounts: Record<string, number>,
  liftCounts: Record<string, number>,
  colorOf: (difficulty: string) => string,
): PassDrawing | null {
  const used = pistes.filter((p) => pisteCounts[p.id]).sort((a, b) => pisteCounts[a.id] - pisteCounts[b.id]);
  const rode = lifts.filter((l) => liftCounts[l.id] && l.path.length > 1);
  if (!used.length) return null;
  const all = [...used.flatMap((p) => p.path), ...rode.flatMap((l) => l.path)];
  const lat0 = all.reduce((a, q) => a + q[0], 0) / all.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const n = Math.max(...all.map((q) => q[0]));
  const w = Math.min(...all.map((q) => q[1]));
  const xy = (q: readonly number[]): [number, number] => [(q[1] - w) * k * 1e4, (n - q[0]) * 1e4];
  return {
    w: 1,
    h: 1,
    runs: used.map((p) => ({ pts: p.path.map(xy), color: colorOf(p.difficulty), black: p.difficulty === 'black' })),
    lifts: rode.map((l) => [xy(l.path[0]), xy(l.path[l.path.length - 1])] as const),
  };
}
