import {brand,drawBrand} from '@/lib/branding';
import { PDFDocument } from 'pdf-lib';
import { type Selection, price, facts, safe } from './Shortlist';
export async function download(data: Selection) {
  const identity=await brand();
  const pdf = await PDFDocument.create();
  pdf.setTitle(data.title);
  pdf.setAuthor(identity.company);
  await document.fonts.ready;
  const font = getComputedStyle(document.body).fontFamily;
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 1754;
  const c = canvas.getContext('2d')!;
  const text = (s: string, x: number, y: number, size: number, color = '#091a2b', bold = 500) => {
    c.fillStyle = color;
    c.font = bold + ' ' + size + 'px ' + font;
    c.fillText(s, x, y, 1080);
  };
  for (const [i, u] of data.items.entries()) {
    c.fillStyle = '#f4f6f8';
    c.fillRect(0, 0, 1240, 1754);
    c.fillStyle = '#091a2b';
    c.fillRect(0, 0, 1240, 318);
    await drawBrand(c,identity,100,880);
    text(String(i + 1).padStart(2, '0') + ' / ' + data.items.length, 1020, 97, 28, '#7ce7dc');
    text(data.title, 80, 225, 56, 'white', 600);
    c.fillStyle = '#005163';
    c.fillRect(80, 280, 1080, 720);
    text(u.project, 120, 640, 36, 'white');
    if (safe(u.photo)) {
      try {
        const response = await fetch(u.photo, {
          referrerPolicy: 'no-referrer',
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw Error();
        const img = await createImageBitmap(await response.blob());
        const scale = Math.min(1080 / img.width, 720 / img.height);
        c.drawImage(
          img,
          620 - (img.width * scale) / 2,
          640 - (img.height * scale) / 2,
          img.width * scale,
          img.height * scale,
        );
        img.close();
      } catch {
        /* Keep the project title when remote photos cannot be embedded. */
      }
    }
    text([u.project, u.district, u.city].filter(Boolean).join(' · '), 80, 1085, 30, '#52606d');
    text(u.name, 80, 1180, 51, '#091a2b', 700);
    text(price(u), 80, 1270, 46, '#005163', 600);
    text(facts(u), 80, 1360, 33);
    text(
      u.photo === '/karachi-demo.webp'
        ? 'Fictional listing · Illustrative photo'
        : 'Price and availability subject to confirmation.',
      80,
      1465,
      26,
      '#52606d',
    );
    c.fillStyle = '#091a2b';
    c.fillRect(0, 1530, 1240, 224);
    text('Presented by ' + data.agent, 80, 1610, 34, 'white', 600);
    text(
      [
        data.contact ? 'WhatsApp +' + data.contact : '',
        'Prepared ' + new Date().toISOString().slice(0, 10),
      ]
        .filter(Boolean)
        .join('   ·   '),
      80,
      1688,
      28,
      '#7ce7dc',
    );
    const image = await pdf.embedJpg(canvas.toDataURL('image/jpeg', 0.87));
    const page = pdf.addPage([595, 842]);
    page.drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  }
  const bytes = await pdf.save();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }));
  link.download = identity.company+'-shortlist.pdf';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
