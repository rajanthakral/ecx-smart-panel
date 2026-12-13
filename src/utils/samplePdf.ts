// Generates a 3-page classroom worksheet PDF in memory, including a 2-column book layout page (Page 3).

interface PdfLine {
  text: string;
  x: number;
  y: number;
  size: number;
  bold?: boolean;
}

function escPdf(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function buildPageStream(
  lines: PdfLine[],
  drawBoxes: Array<{ x: number; y: number; w: number; h: number }>,
  dividerX?: number
): string {
  const parts: string[] = [];
  if (typeof dividerX === 'number') {
    parts.push('0.78 0.82 0.88 RG');
    parts.push('0.8 w');
    parts.push(`${dividerX} 70 m ${dividerX} 705 l S`);
  }
  for (const box of drawBoxes) {
    parts.push('0.82 0.85 0.90 RG');
    parts.push('1 w');
    parts.push(`${box.x} ${box.y} ${box.w} ${box.h} re S`);
  }
  for (const line of lines) {
    const font = line.bold ? '/F2' : '/F1';
    parts.push('BT');
    parts.push('0.10 0.12 0.18 rg');
    parts.push(`${font} ${line.size} Tf`);
    parts.push(`1 0 0 1 ${line.x} ${line.y} Tm`);
    parts.push(`(${escPdf(line.text)}) Tj`);
    parts.push('ET');
  }
  return parts.join('\n');
}

export function createSampleWorksheetPdf(): Uint8Array {
  const page1Stream = buildPageStream(
    [
      { text: 'CLASSROOM SMART-BOARD WORKSHEET - SET A', x: 50, y: 745, size: 17, bold: true },
      { text: 'Tip: Use Auto-Slice Questions or drag-snip any box below!', x: 50, y: 722, size: 10 },

      { text: '1. [Mathematics - Algebra & Speed]', x: 64, y: 672, size: 13, bold: true },
      { text: 'A train travels 180 km at a uniform speed in 3 hours.', x: 64, y: 648, size: 12 },
      { text: 'If its speed is increased by 15 km/h, how much time will it take', x: 64, y: 630, size: 12 },
      { text: 'to cover 300 km?', x: 64, y: 612, size: 12 },

      { text: '2. [Science - Light & Optics]', x: 64, y: 510, size: 13, bold: true },
      { text: 'When a ray of light passes from air into glass, which property', x: 64, y: 486, size: 12 },
      { text: 'of light remains UNCHANGED and why?', x: 64, y: 468, size: 12 },

      { text: '3. [Mental Math - Numerical Challenge]', x: 64, y: 365, size: 13, bold: true },
      { text: 'Find the value of:  (12 x 15) - (45 / 3) + 25 = ?', x: 64, y: 338, size: 13 },
      { text: 'Show your steps on the Smart Panel board before the timer hits 0!', x: 64, y: 312, size: 11 },
    ],
    [
      { x: 48, y: 585, w: 500, h: 110 },
      { x: 48, y: 445, w: 500, h: 90 },
      { x: 48, y: 294, w: 500, h: 95 },
    ]
  );

  const page2Stream = buildPageStream(
    [
      { text: 'TWO-COLUMN BOOK EXERCISE (SAMPLE)', x: 50, y: 748, size: 16, bold: true },
      { text: 'Select "2 Columns" and click "Auto-Slice Page" to extract all 6 questions!', x: 50, y: 726, size: 10 },

      // Left column (x ~ 42..280)
      { text: 'Q1. Find the area of a triangle', x: 42, y: 675, size: 12, bold: true },
      { text: 'whose base is 18 cm and', x: 42, y: 657, size: 11 },
      { text: 'height is 12 cm.', x: 42, y: 639, size: 11 },

      { text: 'Q2. Solve for x:', x: 42, y: 540, size: 12, bold: true },
      { text: '5x - 7 = 3x + 11', x: 42, y: 522, size: 11 },
      { text: 'Verify your solution.', x: 42, y: 504, size: 11 },

      { text: 'Q3. A shopkeeper buys a pen', x: 42, y: 405, size: 12, bold: true },
      { text: 'for Rs. 40 and sells it for', x: 42, y: 387, size: 11 },
      { text: 'Rs. 50. Find profit %.', x: 42, y: 369, size: 11 },

      // Right column (x ~ 318..555)
      { text: 'Q4. What is the chemical', x: 318, y: 675, size: 12, bold: true },
      { text: 'formula of washing soda?', x: 318, y: 657, size: 11 },
      { text: 'State one industrial use.', x: 318, y: 639, size: 11 },

      { text: 'Q5. Convert 72 km/h into', x: 318, y: 540, size: 12, bold: true },
      { text: 'meters per second (m/s).', x: 318, y: 522, size: 11 },
      { text: 'Show full unit conversion.', x: 318, y: 504, size: 11 },

      { text: 'Q6. Sum of two angles of a', x: 318, y: 405, size: 12, bold: true },
      { text: 'triangle is 115 deg. Find', x: 318, y: 387, size: 11 },
      { text: 'the third angle.', x: 318, y: 369, size: 11 },
    ],
    [],
    297
  );

  const page3Stream = buildPageStream(
    [
      { text: 'TEACHER ANSWER KEY & SOLUTIONS', x: 50, y: 745, size: 16, bold: true },
      { text: 'Reference solutions for Set A & Two-Column Exercise', x: 50, y: 722, size: 10 },

      { text: 'Set A - Q1: 4 hours (Speed = 60 -> 75 km/h, 300/75 = 4 h)', x: 64, y: 668, size: 12, bold: true },
      { text: 'Set A - Q2: Frequency remains unchanged (depends on source).', x: 64, y: 638, size: 12, bold: true },
      { text: 'Set A - Q3: 190 (180 - 15 + 25)', x: 64, y: 608, size: 12, bold: true },

      { text: '2-Col Q1: 108 sq cm | Q2: x = 9 | Q3: 25%', x: 64, y: 550, size: 12 },
      { text: '2-Col Q4: Na2CO3.10H2O | Q5: 20 m/s | Q6: 65 deg', x: 64, y: 522, size: 12 },
    ],
    []
  );

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 800] /Resources << /Font << /F1 6 0 R /F2 7 0 R >> >> /Contents 8 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 800] /Resources << /Font << /F1 6 0 R /F2 7 0 R >> >> /Contents 9 0 R >>\nendobj\n',
    '5 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 800] /Resources << /Font << /F1 6 0 R /F2 7 0 R >> >> /Contents 10 0 R >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `8 0 obj\n<< /Length ${page1Stream.length} >>\nstream\n${page1Stream}\nendstream\nendobj\n`,
    `9 0 obj\n<< /Length ${page2Stream.length} >>\nstream\n${page2Stream}\nendstream\nendobj\n`,
    `10 0 obj\n<< /Length ${page3Stream.length} >>\nstream\n${page3Stream}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return new TextEncoder().encode(pdf);
}
