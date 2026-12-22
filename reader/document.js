// Turns the files of one side of a homework (PDFs and photos, mixed) into one continuous document
// with the few methods that pdf-view.js needs.
import { makePDF } from './pdf-view.js';

export const isImage = f => f.type.startsWith('image/');

export async function openImage(buf, type) {
  const url = URL.createObjectURL(new Blob([buf], { type })), img = new Image();
  try { img.src = url; await img.decode(); } catch { throw new Error('This image type can’t be shown here.'); }
  finally { URL.revokeObjectURL(url); }
  return img;
}
class ImagePage {
  constructor(img) { this.img = img; }
  getViewport({ scale, offsetX = 0, offsetY = 0 }) {
    // Photos have thousands of pixels, so measure them as if they were a printed page 600 units wide.
    const w = 600, h = 600 * this.img.naturalHeight / this.img.naturalWidth;
    return { width: w * scale, height: h * scale, scale, offsetX, offsetY, rotation: 0, w, h, rawDims: { pageWidth: w, pageHeight: h, pageX: 0, pageY: 0 } };
  }
  render({ canvas, canvasContext, viewport: v }) {
    const ctx = canvasContext || canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.img, v.offsetX, v.offsetY, v.width, v.height);
    return { promise: Promise.resolve(), cancel() {} };
  }
  async getTextContent() { return { items: [], styles: {}, lang: null }; }
  async getAnnotations() { return []; }
}

// `load(file)` gives the contents of a file. `starts` maps each file's id to its first page.
export async function openFiles(files, load) {
  const pages = [], starts = new Map(), pdfs = [], failed = [], pictures = new Map();
  for (const f of files) {
    try {
      if (isImage(f)) {
        await picture(f); // fails here if it can't be shown
        starts.set(f.id, pages.length);
        pages.push(async () => pictures.get(f.id) ?? picture(f));
      } else {
        const pdf = await makePDF(await load(f), f.name);
        pdfs.push(pdf);
        starts.set(f.id, pages.length);
        for (let n = 1; n <= pdf.doc.numPages; n++) pages.push(() => pdf.doc.getPage(n));
      }
    } catch (e) { console.warn(f.name, e); failed.push({ file: f, error: e }); }
  }
  async function picture(f) {
    const page = new ImagePage(await openImage(await load(f), f.type));
    pictures.set(f.id, page);
    // Keep only a few photos in memory; the rest are read again when scrolled to.
    if (pictures.size > 4) pictures.delete(pictures.keys().next().value);
    return page;
  }
  const only = pdfs.length === 1 && files.length === 1 ? pdfs[0] : null;
  // Trimming margins makes typed sheets bigger on a phone. Never on scans or handwriting: faint pencil could be cut off.
  const typed = pdfs.length > 0 && files.every(f => !isImage(f)) && (await Promise.all(pdfs.map(async p => (await (await p.doc.getPage(1)).getTextContent()).items.length > 20))).every(Boolean);
  return {
    starts, failed, typed, toc: [], labels: null,
    doc: {
      numPages: pages.length,
      getPage: n => pages[n - 1](),
      getDestination: d => only ? only.doc.getDestination(d) : null,
      getPageIndex: r => { if (only) return only.doc.getPageIndex(r); throw new Error('No links between files'); }
    },
    destroy: () => { pictures.clear(); for (const p of pdfs) p.destroy(); }
  };
}

// First page as a small picture, for the file list.
export async function preview(f, buf) {
  let page, pages = 1, pdf;
  if (isImage(f)) page = new ImagePage(await openImage(buf, f.type));
  else { pdf = await makePDF(buf, f.name); pages = pdf.doc.numPages; page = await pdf.doc.getPage(1); }
  try {
    const viewport = page.getViewport({ scale: 240 / page.getViewport({ scale: 1 }).width });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width; canvas.height = Math.min(viewport.height, 480);
    await page.render({ canvas, viewport }).promise;
    return { pages, blob: await new Promise(r => canvas.toBlob(r, 'image/jpeg', .85)) };
  } finally { pdf?.destroy(); }
}
