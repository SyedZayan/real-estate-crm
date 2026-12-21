import {brand,drawBrand} from '@/lib/branding';
import { PDFDocument } from 'pdf-lib';
import { money, remaining, type Account, type Bill, type Entry } from './finance';

export async function download(
  a: Pick<
    Account,
    | 'status'
    | 'person'
    | 'currency'
    | 'id'
    | 'booking_date'
    | 'credit'
    | 'recorded_at'
    | 'reference'
    | 'refunded'
    | 'listing'
    | 'estimated'
    | 'reserved_price'
    | 'collected'
  >,
  bills: Bill[],
  bill?: Bill,
  entry?: Entry,
) {
  const title = entry
    ? entry.amount < 0
      ? 'Refund receipt'
      : 'Payment receipt'
    : bill
      ? 'Installment invoice'
      : 'Account statement';
  const identity=await brand();
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setAuthor(identity.company);
  await document.fonts.ready;
  const lines: [string, string, string][] = [];
  const amount = (n: number) => money(a, n);
  const date = (s: string) => new Date(s).toLocaleDateString();
  const cancelled = a.status === 'Cancelled';
  if (entry) {
    lines.push(
      [
        date(entry.recorded_at),
        bill ? 'Installment #' + bill.seq : 'Booking token',
        amount(Math.abs(entry.amount)),
      ],
      ['Reference', entry.reference, ''],
    );
    if (entry.reason) lines.push(['Reason', entry.reason, '']);
  } else if (bill) {
    lines.push(
      [
        bill.due,
        bill.down_payment ? 'Down payment' : 'Installment #' + bill.seq,
        amount(bill.amount),
      ],
      ['', 'Net payments', amount(bill.paid)],
    );
  } else {
    lines.push([date(a.booking_date), 'Booking credit', amount(a.credit)]);
    for (const b of bills) {
      lines.push([
        b.due,
        (b.down_payment ? 'Down payment' : 'Installment #' + b.seq) + ' due',
        amount(b.amount),
      ]);
      for (const r of b.receipts)
        lines.push([
          date(r.recorded_at),
          (r.amount < 0 ? 'Refund ' : 'Receipt ') + r.reference,
          amount(r.amount),
        ]);
    }
    if (cancelled && a.recorded_at)
      lines.push([date(a.recorded_at), 'Cancellation ' + a.reference, amount(-(a.refunded ?? 0))]);
  }
  const pages = Math.ceil(lines.length / 16);
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 1754;
  const c = canvas.getContext('2d')!,
    font = getComputedStyle(document.body).fontFamily;
  const navy = '#091a2b',
    teal = '#005163',
    slate = '#52606d';
  function rect(x: number, y: number, w: number, h: number, color: string) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    color = navy,
    bold = false,
    width = 1080,
    right = false,
  ) {
    c.fillStyle = color;
    c.font = (bold ? '600 ' : '400 ') + size + 'px ' + font;
    c.textAlign = right ? 'right' : 'left';
    c.fillText(value, x, y, width);
  }
  for (let i = 0; i < pages; i++) {
    rect(0, 0, 1240, 1754, '#fff');
    rect(0, 0, 1240, 242, navy);
    rect(0, 242, 1240, 10, teal);
    await drawBrand(c,identity,92,630);
    text(title, 80, 180, 54, 'white', true);
    text('Issued ' + date(new Date().toISOString()), 1160, 91, 25, '#acebea', false, 430, true);
    text('BOOKING   ' + a.id, 80, 325, 24, slate);
    text(a.person, 80, 390, 38, navy, true);
    text(a.listing, 80, 441, 29, slate);
    text(
      (cancelled ? 'Cancelled · ' : '') +
        (a.estimated ? 'Estimated price' : 'Reserved price') +
        '   ' +
        amount(a.reserved_price),
      80,
      494,
      26,
      teal,
      true,
    );
    rect(80, 548, 1080, 64, teal);
    text('Date', 102, 590, 24, 'white', true);
    text('Description', 350, 590, 24, 'white', true);
    text('Amount', 1138, 590, 24, 'white', true, 400, true);
    lines.slice(i * 16, i * 16 + 16).forEach(([when, label, value], j) => {
      const y = 612 + j * 52;
      if (j % 2 === 0) rect(80, y, 1080, 52, '#f4f6f8');
      text(when, 102, y + 35, 23, slate, false, 230);
      text(label, 350, y + 35, 23, navy, false, value ? 435 : 780);
      text(value, 1138, y + 35, 23, navy, true, 330, true);
    });
    if (i === pages - 1) {
      rect(80, 1480, 1080, 95, '#e6f1f3');
      text(
        entry
          ? entry.amount < 0
            ? 'Refunded'
            : 'Amount received'
          : cancelled
            ? 'Account closed'
            : 'Outstanding',
        108,
        1540,
        30,
        teal,
        true,
      );
      text(
        amount(
          entry
            ? Math.abs(entry.amount)
            : cancelled
              ? 0
              : bill
                ? remaining(bill)
                : a.reserved_price - a.collected,
        ),
        1134,
        1540,
        32,
        teal,
        true,
        600,
        true,
      );
    }
    text(identity.company+'   /   Finance   '+(identity.contact||''),80,1670,24,slate,false,930);
    text(i + 1 + ' / ' + pages, 1160, 1670, 24, slate, false, 240, true);
    const image = await pdf.embedJpg(canvas.toDataURL('image/jpeg', 0.93));
    pdf.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' }),
  );
  link.download =
    identity.company+'-' +
    title.replaceAll(' ', '-') +
    '-' +
    a.id.slice(0, 8) +
    (bill ? '-' + bill.seq : '') +
    '.pdf';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
