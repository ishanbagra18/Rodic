import PDFDocument from 'pdfkit';
import { formatIST, now } from '../config/clock';
import { query } from '../db/pool';
import { formatChainage } from '../domain/chainage';
import { AuthUser } from '../types/express';
import {
  getPackageProgress,
  getPackageStrip,
  getPackageStuck,
  getPlanVsActual,
} from './progressService';

const STRIP_COLORS: Record<string, string> = {
  APPROVED: '#1b6b3a',
  UNDER_INSPECTION: '#d97706',
  REJECTED: '#b91c1c',
  NOT_STARTED: '#d6d3cb',
};

export async function generateWeeklyPdfBuffer(
  user: AuthUser,
  packageId: number,
  weekEndingStr?: string,
): Promise<{ buffer: Buffer; filename: string }> {
  const endDate = weekEndingStr
    ? new Date(`${weekEndingStr}T23:59:59.999+05:30`)
    : now();
  const weekEndIso = endDate.toISOString().slice(0, 10);
  const startDate = new Date(endDate.getTime() - 7 * 24 * 60 * 60 * 1000);
  const weekStartIso = startDate.toISOString().slice(0, 10);

  const [progressEnd, progressStart, stripData, pvaData, stuckData] = await Promise.all([
    getPackageProgress(user, packageId, weekEndIso),
    getPackageProgress(user, packageId, weekStartIso),
    getPackageStrip(user, packageId, weekEndIso),
    getPlanVsActual(user, packageId, weekEndIso),
    getPackageStuck(user, packageId),
  ]);

  const weeklyRfisRes = await query<{
    rfi_no: string;
    revision: number;
    layer_name: string;
    start_m: number;
    end_m: number;
    status: string;
    decided_at: Date;
  }>(
    `SELECT r.rfi_no, r.revision, l.name AS layer_name, r.start_m, r.end_m, r.status, r.decided_at
     FROM rfis r
     JOIN layers l ON l.id = r.layer_id
     WHERE r.package_id = $1
       AND r.decided_at >= $2
       AND r.decided_at <= $3
       AND r.status IN ('APPROVED', 'PARTLY_APPROVED', 'REJECTED')
     ORDER BY r.decided_at DESC`,
    [packageId, startDate, endDate],
  );

  const pkg = progressEnd.package;
  const startMap = new Map(progressStart.progress.map((p) => [p.layerId, p.kmDone]));
  const pvaMap = new Map(pvaData.layers.map((l) => [l.layerId, l]));

  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));

  const donePromise = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  // Title Block
  doc.rect(40, 40, 515, 58).fill('#1c1b18');
  doc.fillColor('#e8a317').fontSize(9).font('Helvetica-Bold').text('NH-44 CORRIDOR · WEEKLY PROGRESS REPORT', 54, 50);
  doc.fillColor('#ffffff').fontSize(15).text(`${pkg.code} — ${pkg.name}`, 54, 64);
  doc.fillColor('#b0aca2').fontSize(9).font('Helvetica').text(
    `Week: ${weekStartIso} to ${weekEndIso}   |   Bounds: ${formatChainage(pkg.start_m)} – ${formatChainage(pkg.end_m)}`,
    54,
    82,
  );

  let y = 114;

  // Layer Progress & Plan vs Actual Table
  doc.fillColor('#1a1916').fontSize(11).font('Helvetica-Bold').text('1. Layer-wise Progress & Schedule Variance', 40, y);
  y += 18;

  const cols = [40, 155, 235, 315, 395, 475];
  doc.rect(40, y, 515, 18).fill('#e9e7e0');
  doc.fillColor('#525048').fontSize(8).font('Helvetica-Bold');
  doc.text('LAYER', cols[0] + 4, y + 5);
  doc.text('KM DONE', cols[1], y + 5);
  doc.text('THIS WEEK', cols[2], y + 5);
  doc.text('PLANNED', cols[3], y + 5);
  doc.text('COMPLETION', cols[4], y + 5);
  doc.text('DAYS BEHIND', cols[5], y + 5);
  y += 20;

  doc.font('Helvetica').fontSize(9);
  for (const row of progressEnd.progress) {
    const prevKm = startMap.get(row.layerId) ?? 0;
    const delta = Math.max(0, row.kmDone - prevKm);
    const pva = pvaMap.get(row.layerId);
    doc.fillColor('#1a1916');
    doc.text(row.layerName, cols[0] + 4, y + 3);
    doc.text(`${row.kmDoneFormatted} km`, cols[1], y + 3);
    doc.text(`+${delta.toFixed(3)} km`, cols[2], y + 3);
    doc.text(pva ? `${pva.plannedTodayKm.toFixed(3)} km` : '—', cols[3], y + 3);
    doc.text(`${row.percent.toFixed(1)}%`, cols[4], y + 3);
    doc.fillColor(pva && pva.daysBehind > 0 ? '#b91c1c' : '#14532d');
    doc.text(pva ? (pva.daysBehind > 0 ? `${pva.daysBehind} d` : 'On track') : '—', cols[5], y + 3);
    doc.moveTo(40, y + 16).lineTo(555, y + 16).strokeColor('#dedbd2').lineWidth(0.5).stroke();
    y += 18;
  }

  y += 14;

  // Strip View Vector Diagram
  doc.fillColor('#1a1916').fontSize(11).font('Helvetica-Bold').text('2. Pavement Layer Strip View', 40, y);
  y += 18;

  const stripLeft = 115;
  const stripWidth = 435;
  const totalSpan = Math.max(1, pkg.end_m - pkg.start_m);
  const orderedStrip = [...stripData.strip].sort((a, b) => b.seq - a.seq);

  for (const layer of orderedStrip) {
    doc.fillColor('#1a1916').fontSize(8).font('Helvetica-Bold').text(layer.layerName, 40, y + 3, { width: 70, align: 'right' });
    for (const seg of layer.segments) {
      const sx = stripLeft + ((seg.startM - pkg.start_m) / totalSpan) * stripWidth;
      const sw = Math.max(1, ((seg.endM - seg.startM) / totalSpan) * stripWidth);
      doc.rect(sx, y, sw, 12).fill(STRIP_COLORS[seg.status] ?? '#d6d3cb');
    }
    y += 16;
  }

  // Strip Legend
  y += 4;
  let lx = stripLeft;
  for (const [status, color] of Object.entries(STRIP_COLORS)) {
    doc.rect(lx, y, 8, 8).fill(color);
    doc.fillColor('#525048').fontSize(7).font('Helvetica').text(status.replace(/_/g, ' '), lx + 11, y + 1);
    lx += 95;
  }
  y += 22;

  // Stuck & Overdue Summary
  doc.fillColor('#1a1916').fontSize(11).font('Helvetica-Bold').text('3. Attention Items (Stuck & Overdue)', 40, y);
  y += 16;
  doc.font('Helvetica').fontSize(8.5).fillColor('#525048');
  doc.text(
    `Stuck stretches (>30 days): ${stuckData.layerStuck.length}   |   Overdue inspections (>48 h): ${stuckData.inspectionOverdue.length}`,
    40,
    y,
  );
  y += 14;
  for (const s of stuckData.layerStuck.slice(0, 6)) {
    doc.text(
      `• Stuck: ${s.layerName} -> ${s.nextLayerName} (${formatChainage(s.startM)}–${formatChainage(s.endM)}, ${s.daysWaiting} d waiting)`,
      48,
      y,
    );
    y += 12;
  }
  for (const o of stuckData.inspectionOverdue.slice(0, 6)) {
    doc.text(
      `• Overdue: ${o.rfiNo} ${o.layerName} (${formatChainage(o.startM)}–${formatChainage(o.endM)}, ${o.hoursWaiting} h waiting)`,
      48,
      y,
    );
    y += 12;
  }

  y += 10;
  if (y > 680) {
    doc.addPage();
    y = 40;
  }

  // Decisions this week
  doc.fillColor('#1a1916').fontSize(11).font('Helvetica-Bold').text('4. RFIs Decided This Week', 40, y);
  y += 16;
  doc.font('Helvetica').fontSize(8.5).fillColor('#525048');
  if (weeklyRfisRes.rows.length === 0) {
    doc.text('No RFI decisions recorded during this reporting week.', 40, y);
  } else {
    for (const r of weeklyRfisRes.rows.slice(0, 15)) {
      const no = r.revision > 0 ? `${r.rfi_no}/R${r.revision}` : r.rfi_no;
      doc.text(
        `• ${no} · ${r.layer_name} · ${formatChainage(r.start_m)}–${formatChainage(r.end_m)} · ${r.status} · ${formatIST(r.decided_at)}`,
        48,
        y,
      );
      y += 12;
      if (y > 760) {
        doc.addPage();
        y = 40;
      }
    }
  }

  // Page Numbers & Generated-on Footer
  const range = doc.bufferedPageRange();
  const genText = `Generated on ${formatIST(now())}`;
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.fontSize(8).fillColor('#726f66').font('Helvetica');
    doc.text(genText, 40, 800, { align: 'left' });
    doc.text(`Page ${i + 1} of ${range.count}`, 40, 800, { align: 'right', width: 515 });
  }

  doc.end();
  const buffer = await donePromise;
  return { buffer, filename: `${pkg.code}-weekly-${weekEndIso}.pdf` };
}

