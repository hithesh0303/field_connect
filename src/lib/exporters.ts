import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { SurveyResponseDTO } from '../types/fieldcollect';

function flattenResponseRow(r: SurveyResponseDTO): Record<string, string | number> {
  const base: Record<string, string | number> = {
    'Submission UUID': r.submissionUuid,
    Survey: r.surveyTitle,
    Version: `v${r.surveyVersionNumber}`,
    'Household Code': r.householdCode,
    'Household Head': r.householdHead,
    'Village / Ward': r.villageOrWard,
    District: r.district,
    Enumerator: r.enumeratorName,
    Status: r.status,
    'Completion (%)': r.completionPct,
    'Quality Score': r.qualityScore,
    'GPS Lat': r.gpsLatitude ?? '',
    'GPS Lng': r.gpsLongitude ?? '',
    'Submitted At': new Date(r.submittedAt).toLocaleString(),
  };

  for (const a of r.answers) {
    base[a.questionLabel || a.questionKey] = a.answerValue;
  }
  return base;
}

function collectColumns(rows: Array<Record<string, string | number>>): string[] {
  const cols: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const k of Object.keys(row)) {
      if (!seen.has(k)) {
        seen.add(k);
        cols.push(k);
      }
    }
  }
  return cols;
}

function escapeCsvCell(val: string | number | undefined): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportResponsesToCSV(
  responses: SurveyResponseDTO[],
  filename = 'fieldcollect-responses.csv'
) {
  const rows = responses.map(flattenResponseRow);
  const cols = collectColumns(rows);
  const lines = [
    cols.map(escapeCsvCell).join(','),
    ...rows.map((row) => cols.map((c) => escapeCsvCell(row[c])).join(',')),
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, filename);
}

// Pure standards-compliant Office Open XML (.xlsx) multi-sheet generator (zero external dependencies)
function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetter(idx: number): string {
  let n = idx + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function buildWorksheetXml(
  cols: string[],
  rows: Array<Record<string, string | number>>
): string {
  const headerCells = cols
    .map(
      (c, ci) =>
        `<c r="${colIndexToLetter(ci)}1" t="inlineStr"><is><t>${escapeXml(c)}</t></is></c>`
    )
    .join('');

  const bodyRows = rows
    .map((row, ri) => {
      const rowNum = ri + 2;
      const cells = cols
        .map((c, ci) => {
          const val = row[c];
          const ref = `${colIndexToLetter(ci)}${rowNum}`;
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}"><v>${val}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(String(val ?? ''))}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}">${cells}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">${headerCells}</row>
    ${bodyRows}
  </sheetData>
</worksheet>`;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildStoredZip(files: Array<{ name: string; content: string }>): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const dataBytes = enc.encode(f.content);
    const crc = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true); // stored (uncompressed)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

export function exportResponsesToExcel(
  responses: SurveyResponseDTO[],
  filename = 'fieldcollect-dataset.xlsx'
) {
  const dataRows = responses.map(flattenResponseRow);
  const dataCols = collectColumns(dataRows);
  const sheet1Xml = buildWorksheetXml(dataCols, dataRows);

  const summaryRows: Array<Record<string, string | number>> = [
    { Metric: 'Exported Records', Value: responses.length },
    {
      Metric: 'Average Quality Score (%)',
      Value:
        responses.length > 0
          ? Math.round(responses.reduce((s, r) => s + r.qualityScore, 0) / responses.length)
          : 0,
    },
    {
      Metric: 'Verified / Synced',
      Value: responses.filter((r) => r.status === 'verified' || r.status === 'synced').length,
    },
    {
      Metric: 'Flagged / Conflicts',
      Value: responses.filter((r) => r.status === 'flagged' || r.status === 'conflict').length,
    },
    { Metric: 'Generated At', Value: new Date().toISOString() },
  ];
  const sheet2Xml = buildWorksheetXml(['Metric', 'Value'], summaryRows);

  const zipBytes = buildStoredZip([
    {
      name: '[Content_Types].xml',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`,
    },
    {
      name: '_rels/.rels',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Survey Responses" sheetId="1" r:id="rId1"/>
    <sheet name="Summary" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
</Relationships>`,
    },
    { name: 'xl/worksheets/sheet1.xml', content: sheet1Xml },
    { name: 'xl/worksheets/sheet2.xml', content: sheet2Xml },
  ]);

  const blob = new Blob([zipBytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, filename);
}

export function exportResponsesToPDF(
  responses: SurveyResponseDTO[],
  reportTitle = 'FieldCollect Field Survey & Quality Report',
  filename = 'fieldcollect-report.pdf'
) {
  const doc = new jsPDF({ orientation: 'landscape' });

  doc.setFontSize(16);
  doc.setTextColor(15, 118, 110);
  doc.text(reportTitle, 14, 18);

  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  const avgQuality =
    responses.length > 0
      ? Math.round(responses.reduce((s, r) => s + r.qualityScore, 0) / responses.length)
      : 0;
  doc.text(
    `Generated: ${new Date().toLocaleString()}  |  Total Submissions: ${responses.length}  |  Avg Quality Score: ${avgQuality}%`,
    14,
    25
  );

  autoTable(doc, {
    startY: 32,
    head: [
      [
        'Submission ID',
        'Survey',
        'Household',
        'District',
        'Enumerator',
        'Status',
        'Completion',
        'Quality',
        'GPS Coordinates',
        'Submitted',
      ],
    ],
    body: responses.map((r) => [
      r.submissionUuid.slice(0, 14),
      r.surveyTitle.slice(0, 28),
      `${r.householdCode} (${r.householdHead})`,
      r.district,
      r.enumeratorName,
      r.status.toUpperCase(),
      `${r.completionPct}%`,
      `${r.qualityScore}/100`,
      r.gpsLatitude != null && r.gpsLongitude != null
        ? `${r.gpsLatitude.toFixed(4)}, ${r.gpsLongitude.toFixed(4)}`
        : 'Not captured',
      new Date(r.submittedAt).toLocaleDateString(),
    ]),
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  doc.save(filename);
}
