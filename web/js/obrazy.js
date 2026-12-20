// Zmniejszanie zdjęć w przeglądarce (canvas): bez EXIF/GPS, JPEG do zadanego rozmiaru.
async function naCanvas(zrodlo) {
  if (zrodlo instanceof HTMLCanvasElement) return zrodlo;
  const bmp = await createImageBitmap(zrodlo, { imageOrientation: 'from-image' });
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0); bmp.close?.();
  return c;
}

/**
 * Zwraca data URL (image/jpeg). maxW/maxH: limity boków; szarosc: dla paragonów; celKB: docelowy rozmiar.
 * Ponowne rysowanie na canvas usuwa metadane (EXIF, GPS).
 */
export async function zmniejsz(zrodlo, { maxW = 1000, maxH = 1000, szarosc = false, celKB = 150 } = {}) {
  const src = await naCanvas(zrodlo);
  const s = Math.min(1, maxW / src.width, maxH / src.height);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.width * s)); c.height = Math.max(1, Math.round(src.height * s));
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  if (szarosc) x.filter = 'grayscale(1) contrast(1.15)';
  x.drawImage(src, 0, 0, c.width, c.height);
  let q = 0.82, url = c.toDataURL('image/jpeg', q);
  while (url.length * 0.75 > celKB * 1024 && q > 0.4) { q -= 0.08; url = c.toDataURL('image/jpeg', q); }
  return url;
}

export const rozmiarKB = url => Math.round(url.length * 0.75 / 1024);
