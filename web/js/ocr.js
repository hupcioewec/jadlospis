// Odczyt paragonu w przeglądarce: tekst z PDF (pdf.js) albo OCR zdjęcia (Tesseract.js, język polski).
const ladujSkrypt = src => new Promise((ok, err) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = err; document.head.append(s); });

export async function tekstZPdf(plik, postep) {
  const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
  const pdf = await pdfjs.getDocument({ data: await plik.arrayBuffer() }).promise;
  let tekst = '', obrazy = [], strony = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const s = await pdf.getPage(n);
    const tc = await s.getTextContent();
    // składamy linie po współrzędnej y
    const linie = new Map();
    for (const it of tc.items) { if (!it.str?.trim()) continue; const y = Math.round(it.transform[5] / 3); (linie.get(y) || linie.set(y, []).get(y)).push(it); }
    tekst += [...linie.entries()].sort((a, b) => b[0] - a[0]).map(([, its]) => its.sort((a, b) => a.transform[4] - b.transform[4]).map(i => i.str).join(' ')).join('\n') + '\n';
    // każdą stronę renderujemy: do podglądu paragonu, a bez warstwy tekstu także do OCR
    const v = s.getViewport({ scale: tc.items.length ? 1.6 : 2.5 }), c = document.createElement('canvas');
    c.width = v.width; c.height = v.height;
    await s.render({ canvasContext: c.getContext('2d'), viewport: v }).promise; strony.push(c);
    if (!tc.items.length) obrazy.push(c);
    postep(n / pdf.numPages * 0.3);
  }
  return { tekst, obrazy, strony };
}

export async function ocr(obrazy, postep) {
  if (!window.Tesseract) await ladujSkrypt('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
  const worker = await Tesseract.createWorker('pol', 1, { logger: m => m.status === 'recognizing text' && postep(0.3 + m.progress * 0.7) });
  await worker.setParameters({ preserve_interword_spaces: '1' });
  let tekst = '';
  for (const o of obrazy) tekst += (await worker.recognize(o)).data.text + '\n';
  await worker.terminate();
  return tekst;
}
