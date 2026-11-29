/**
 * Generates the fictional demo documents used by the seed data, unit tests and E2E tests.
 * All people, companies and domains are invented (".example" is a reserved TLD).
 *
 *  - legit-offer-aarav-mehta.pdf      Scenario 1/2: consistent offer matching an issued reference
 *  - suspicious-offer-aarav-mehta.pdf Scenario 3: inconsistent salary, look-alike domain, edited metadata
 *  - legit-offer-isha-nair.png        Image offer letter exercising Tesseract OCR
 *  - evidence-recruiter-chat.png      Fraud evidence screenshot (Scenario 6)
 *  - company-registration-certificate.pdf  Company verification evidence
 *
 * Usage: npm run demo:documents   (PNG rendering uses Playwright with a local Chrome/Chromium)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { DEMO } from './demo-constants';

const OUT = resolve(process.cwd(), 'demo/documents');
const FIXED_DATE = new Date('2026-11-02T09:30:00Z');



async function textPdf(lines: string[], options: { producer: string; creator: string; modified?: Date }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Offer of Employment');
  pdf.setProducer(options.producer);
  pdf.setCreator(options.creator);
  pdf.setCreationDate(FIXED_DATE);
  pdf.setModificationDate(options.modified ?? FIXED_DATE);
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let y = 790;
  for (const raw of lines) {
    const isHeading = raw.startsWith('# ');
    const text = isHeading ? raw.slice(2) : raw;
    if (text === '') {
      y -= 10;
      continue;
    }
    page.drawText(text, { x: 56, y, size: isHeading ? 15 : 10.5, font: isHeading ? bold : font, color: rgb(0.1, 0.12, 0.2) });
    y -= isHeading ? 22 : 15;
  }
  return pdf.save({ useObjectStreams: false });
}

const legitLines = [
  `# ${DEMO.companyName}`,
  `Orion Tech Park, Hinjewadi, Pune 411057 | careers@${DEMO.companyDomain}`,
  '',
  `Offer Reference: ${DEMO.legitReference}`,
  'Date: 02 November 2026',
  '',
  'Dear Aarav Mehta,',
  '',
  `We are pleased to offer you the position of Senior Software Engineer at ${DEMO.companyName}.`,
  '',
  'Designation: Senior Software Engineer',
  'Department: Platform Engineering',
  'Date of Joining: 04 January 2027',
  'Location: Pune',
  '',
  '# Compensation',
  'Annual CTC: INR 24,00,000',
  'Fixed Compensation: INR 20,40,000',
  'Variable Pay: INR 3,60,000',
  'Joining Bonus: INR 1,50,000',
  '',
  'This offer is subject to verification of your documents and background.',
  'Please confirm your acceptance by replying to this letter within seven days.',
  '',
  'Sincerely,',
  'Neha Kapoor',
  'Head of Talent Acquisition',
];

const suspiciousLines = [
  `# ${DEMO.companyName}`,
  'Orion Tech Park, Hinjewadi, Pune 411057 | hr.onboarding@northwindlabs-careers.example',
  '',
  'Offer Reference: OFR-NWL9921X',
  'Date: 02 November 2026',
  '',
  'Dear Aarav Mehta,',
  '',
  `We are pleased to offer you the position of Senior Software Engineer at ${DEMO.companyName}.`,
  '',
  'Designation: Senior Software Engineer',
  'Department: Platform Engineering',
  'Date of Joining: 15 October 2026',
  'Location: Pune',
  '',
  '# Compensation',
  'Annual CTC: INR 18,00,000',
  'Fixed Compensation: INR 21,00,000',
  'Variable Pay: INR 4,00,000',
  'Joining Bonus: INR 1,50,000',
  '',
  'A refundable onboarding deposit of INR 25,000 is required to block your joining date.',
  'Please confirm your acceptance by replying to this letter within 24 hours.',
  '',
  'Sincerely,',
  'Neha Kapoor',
  'Head of Talent Acquisition',
];

const imageOfferHtml = `<!doctype html><html><body style="margin:0;background:#fff;font-family:Arial,Helvetica,sans-serif;color:#111;">
<div style="width:1100px;padding:70px 80px;font-size:30px;line-height:1.55">
<div style="font-size:42px;font-weight:bold">${DEMO.companyName}</div>
<div>careers@${DEMO.companyDomain}</div><br>
<div>Offer Reference: ${DEMO.imageReference}</div>
<div>Date: 20 October 2026</div><br>
<div>Dear Isha Nair,</div><br>
<div>We are pleased to offer you the position of Data Analyst.</div><br>
<div>Designation: Data Analyst</div>
<div>Department: Business Intelligence</div>
<div>Date of Joining: 01 December 2026</div><br>
<div>Annual CTC: INR 14,00,000</div>
<div>Fixed Compensation: INR 12,60,000</div>
<div>Variable Pay: INR 1,40,000</div><br>
<div>Sincerely,</div>
<div>Neha Kapoor</div>
<div>Head of Talent Acquisition</div>
</div></body></html>`;

const chatHtml = `<!doctype html><html><body style="margin:0;background:#e5ddd5;font-family:Arial,sans-serif">
<div style="width:900px;padding:40px;font-size:26px">
<div style="background:#075e54;color:#fff;padding:20px;font-weight:bold">Recruiter (Northwind Labs HR)</div>
<div style="background:#fff;margin:24px 200px 0 0;padding:18px;border-radius:10px">Congratulations Aarav, your offer is ready. Please pay the refundable onboarding deposit of INR 25,000 today to block your joining date.</div>
<div style="background:#dcf8c6;margin:24px 0 0 200px;padding:18px;border-radius:10px">Is this deposit mentioned on the official Northwind website?</div>
<div style="background:#fff;margin:24px 200px 0 0;padding:18px;border-radius:10px">Offer will be cancelled if payment is not received within 24 hours. Send to UPI handle provided.</div>
</div></body></html>`;

async function renderPng(html: string, width: number): Promise<Buffer> {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? undefined, channel: process.env.CHROME_PATH ? undefined : 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width, height: 800 }, deviceScaleFactor: 1 });
    await page.setContent(html);
    return await page.screenshot({ fullPage: true, type: 'png' });
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(resolve(OUT, 'legit-offer-aarav-mehta.pdf'), await textPdf(legitLines, { producer: 'Northwind HRMS Document Service', creator: 'Northwind HRMS' }));
  writeFileSync(
    resolve(OUT, 'suspicious-offer-aarav-mehta.pdf'),
    await textPdf(suspiciousLines, { producer: 'Canva', creator: 'Canva', modified: new Date('2026-11-09T18:00:00Z') }),
  );
  writeFileSync(
    resolve(OUT, 'company-registration-certificate.pdf'),
    await textPdf(
      ['# Certificate of Incorporation (Demo)', '', 'This fictional certificate is for OfferTrust demonstrations only.', '',
        'Company: Fabrikam Systems Private Limited', 'Registration Number: DEMO-U72900PN2019PTC000001', 'Registered Office: Pune'],
      { producer: 'Registry Demo Generator', creator: 'OfferTrust demo' },
    ),
  );
  writeFileSync(resolve(OUT, 'legit-offer-isha-nair.png'), await renderPng(imageOfferHtml, 1260));
  writeFileSync(resolve(OUT, 'evidence-recruiter-chat.png'), await renderPng(chatHtml, 980));
  console.warn(`Demo documents written to ${OUT}`);
}

if (process.argv[1]?.includes('generate-demo-documents')) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
