import type { Booking } from '../types';
import { ugx } from './format';

/**
 * A plain-text PDF of everything the drawer shows: header, money summary, every
 * stage and group, the crew, and a media count. `jspdf` is loaded lazily so the
 * dashboard bundle does not grow.
 */
export async function downloadBookingPdf(booking: Booking): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 48;
  const width = doc.internal.pageSize.getWidth() - margin * 2;
  const height = doc.internal.pageSize.getHeight();
  let y = margin;

  const room = (needed: number) => {
    if (y + needed > height - margin) {
      doc.addPage();
      y = margin;
    }
  };
  const text = (value: string, size = 10, bold = false, color = 30) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(color);
    for (const line of doc.splitTextToSize(value, width) as string[]) {
      room(size + 4);
      doc.text(line, margin, y);
      y += size + 4;
    }
  };

  text(`Booking ${booking.id}`, 18, true);
  text(`${booking.customer} · ${booking.phone || 'no phone'}`, 11);
  text(`${booking.service} · ${booking.area} · ${booking.dateISO} ${booking.time}`, 11);
  text(
    `Total ${ugx(booking.total)} · Paid ${ugx(booking.paid)} · Balance ${ugx(
      Math.max(booking.total - booking.paid, 0),
    )}`,
    11,
    true,
  );
  y += 8;

  for (const stage of booking.stages ?? []) {
    room(40);
    y += 6;
    text(`${stage.no}. ${stage.title}`, 13, true, 17);
    if (stage.groups.length === 0) {
      text('Not recorded for this booking.', 10, false, 120);
    }
    for (const group of stage.groups) {
      text(group.title.toUpperCase(), 9, true, 90);
      for (const row of group.rows) {
        // Label then value in one wrapped paragraph, so long answers never overflow.
        text(`${row.label}: ${row.value}`, 10, false, row.answered ? 30 : 130);
      }
      y += 4;
    }
  }

  room(40);
  y += 6;
  text('Crew', 13, true, 17);
  text(
    (booking.crew ?? []).map((member) => `${member.name} (${member.role})`).join(', ') ||
      'Not assigned yet',
  );
  if (booking.media?.length) {
    text(
      `Customer media: ${booking.media.length} file(s). View in the dashboard; links expire.`,
      10,
      false,
      90,
    );
  }

  const stamp = new Date().toLocaleString('en-UG', { timeZone: 'Africa/Kampala' });
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.setTextColor(140);
    doc.text(
      `Gabfix · ${booking.id} · generated ${stamp} · page ${page}/${pages}`,
      margin,
      height - 24,
    );
  }

  doc.save(`${booking.id}-booking.pdf`);
}
