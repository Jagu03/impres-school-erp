/*
 * Admission application forms that parents fill in and the school imports:
 *   - a fillable PDF (one student per file): parents type into it on a phone or computer (Chrome, Edge, Adobe Reader)
 *     and send the saved file back; it can also be printed and filled by hand
 *   - an Excel template (many students, one per row) for the office to collect applications in bulk
 * Both are read in the browser and turned into Student Application rows.
 */
import { fmtDate, isoDate, parseDmy } from '../format.js';

export const FORM_MARK = 'SchoolERP-Application-1';

/** The fields of an application, in form order. key = API field (camelCase of MergeAdmissionApplication). */
export const APP_FIELDS = [
  { key: 'acadYear', label: 'Academic year', kind: 'year', required: true },
  { key: 'className', label: 'Class applied for', kind: 'class', required: true },
  { key: 'firstName', label: 'First name', required: true, max: 100 },
  { key: 'middleName', label: 'Middle name', max: 100 },
  { key: 'lastName', label: 'Last name / initial', max: 100 },
  { key: 'dob', label: 'Date of birth (DD/MM/YYYY)', kind: 'date', required: true },
  { key: 'gender', label: 'Gender', kind: 'gender', required: true },
  { key: 'fatherName', label: "Father's name", max: 100 },
  { key: 'fatherMobileNo', label: "Father's mobile", max: 15 },
  { key: 'motherName', label: "Mother's name", max: 100 },
  { key: 'motherMobileNo', label: "Mother's mobile", max: 15 },
  { key: 'email', label: 'Email', max: 150 },
  { key: 'previousSchool', label: 'Previous school (if any)', max: 200 },
  { key: 'address', label: 'Address', kind: 'multiline', max: 500 },
];
const GENDERS = ['Male', 'Female', 'Other'];

function download(bytes, name, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const safeName = (s) => String(s).replace(/[^\w.-]+/g, '_');

/* ------------------------------------------------------------------ fillable PDF */

/** Downloads the fillable application form (A4). */
export async function downloadApplicationPdf({ schoolName, schoolCode, profile, classes, years, defaultYear }) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle(`${schoolName} - Admission Application Form`);
  doc.setSubject(FORM_MARK);
  doc.setKeywords([FORM_MARK, schoolCode]);
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const form = doc.getForm();
  const W = 595.28; const M = 40;
  const blue = rgb(0.14, 0.34, 0.77); const grey = rgb(0.4, 0.43, 0.5);
  let y = 800;

  // letterhead: logo (PNG / JPG only) + name + address
  let textX = M;
  const logo = profile?.logoData;
  if (logo && /^data:image\/(png|jpe?g);base64,/.test(logo)) {
    try {
      const bytes = Uint8Array.from(atob(logo.split(',')[1]), (c) => c.charCodeAt(0));
      const img = logo.includes('image/png') ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      const s = 54 / Math.max(img.width, img.height);
      page.drawImage(img, { x: M, y: y - 50, width: img.width * s, height: img.height * s });
      textX = M + 66;
    } catch { /* logo cannot be embedded: leave it out */ }
  }
  page.drawText(schoolName.toUpperCase(), { x: textX, y: y - 14, size: 17, font: bold, color: blue });
  const sub = [profile?.address, [profile?.phone, profile?.email].filter(Boolean).join('  |  ')].filter(Boolean);
  sub.forEach((t, i) => page.drawText(t.slice(0, 95), { x: textX, y: y - 30 - i * 12, size: 9, font, color: grey }));
  y -= 64;
  page.drawRectangle({ x: M, y: y - 4, width: W - 2 * M, height: 2, color: blue });
  y -= 28;
  page.drawText('ADMISSION APPLICATION FORM', { x: M, y, size: 14, font: bold });
  page.drawText(`School Code: ${schoolCode}`, { x: W - M - 120, y, size: 9, font, color: grey });
  y -= 16;
  page.drawText('Type into the boxes on a phone or computer (Chrome, Edge, Adobe Reader), save the file and send it back to the school.',
    { x: M, y, size: 8.5, font, color: grey });
  y -= 11;
  page.drawText('You can also print this form and fill it in by hand. Fields marked * are required. Dates as DD/MM/YYYY.',
    { x: M, y, size: 8.5, font, color: grey });
  y -= 22;

  const labelW = 170; const boxX = M + labelW; const boxW = W - M - boxX;
  for (const f of APP_FIELDS) {
    const h = f.kind === 'multiline' ? 58 : 22;
    page.drawText(`${f.label}${f.required ? ' *' : ''}`, { x: M, y: y - 15, size: 10, font: f.required ? bold : font });
    const rect = { x: boxX, y: y - h, width: f.kind === 'date' || f.kind === 'gender' || f.kind === 'year' ? 170 : boxW, height: h,
      borderColor: rgb(0.7, 0.73, 0.8), borderWidth: 1, backgroundColor: rgb(0.97, 0.98, 1) };
    if (f.kind === 'gender' || f.kind === 'class' || f.kind === 'year') {
      const dd = form.createDropdown(f.key);
      const opts = f.kind === 'gender' ? GENDERS : f.kind === 'class' ? classes : years;
      dd.addOptions(opts);
      if (f.kind === 'year' && defaultYear && opts.includes(defaultYear)) dd.select(defaultYear);
      dd.addToPage(page, { ...rect, font });
    } else {
      const tf = form.createTextField(f.key);
      if (f.kind === 'multiline') tf.enableMultiline();
      if (f.max) tf.setMaxLength(f.max);
      tf.addToPage(page, { ...rect, font });
    }
    if (f.kind === 'date') page.drawText('e.g. 17/02/2020', { x: boxX + 180, y: y - 15, size: 8.5, font, color: grey });
    y -= h + 9;
  }

  // declaration + signature
  y -= 8;
  page.drawText('I declare that the details given above are true.', { x: M, y, size: 9.5, font });
  y -= 40;
  page.drawLine({ start: { x: M, y }, end: { x: M + 170, y }, thickness: 0.8, color: grey });
  page.drawLine({ start: { x: W - M - 170, y }, end: { x: W - M, y }, thickness: 0.8, color: grey });
  page.drawText('Date', { x: M, y: y - 12, size: 9, font, color: grey });
  page.drawText('Signature of parent / guardian', { x: W - M - 170, y: y - 12, size: 9, font, color: grey });
  page.drawText(`For office use: Application no ____________   Received on ____________   Generated by School ERP (${FORM_MARK})`,
    { x: M, y: 30, size: 7.5, font, color: grey });

  // a hidden field tells the importer this is our form
  const mark = form.createTextField('erp_form');
  mark.setText(`${FORM_MARK}|${schoolCode}`);
  mark.addToPage(page, { x: 0, y: 0, width: 1, height: 1, borderWidth: 0, hidden: true });
  mark.enableReadOnly();

  form.updateFieldAppearances(font);
  download(await doc.save(), `Application_Form_${safeName(schoolCode)}.pdf`, 'application/pdf');
}

/** Reads a filled application PDF. Returns { values, ours, schoolCode }. */
export async function readApplicationPdf(file) {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const form = doc.getForm();
  const values = {};
  let mark = '';
  for (const field of form.getFields()) {
    const name = field.getName();
    let v = '';
    if (typeof field.getText === 'function') v = field.getText() ?? '';
    else if (typeof field.getSelected === 'function') v = (field.getSelected() ?? [])[0] ?? '';
    if (name === 'erp_form') mark = v; else values[name] = String(v).trim();
  }
  const [tag, schoolCode] = mark.split('|');
  return { values, ours: tag === FORM_MARK, schoolCode };
}

/* ------------------------------------------------------------------ Excel template */

/** Downloads the Excel template: one application per row, with drop-down lists. */
export async function downloadApplicationExcel({ schoolName, schoolCode, classes, years, defaultYear }) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'School ERP';
  const ws = wb.addWorksheet('Applications', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = APP_FIELDS.map((f) => ({ header: `${f.label}${f.required ? ' *' : ''}`, key: f.key, width: f.kind === 'multiline' ? 40 : Math.max(16, f.label.length + 4) }));
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2457C5' } };
  ws.getRow(1).height = 22;

  // lists live on a hidden sheet so the drop-downs work for any number of classes
  const lists = wb.addWorksheet('Lists', { state: 'veryHidden' });
  classes.forEach((c, i) => { lists.getCell(i + 1, 1).value = c; });
  years.forEach((c, i) => { lists.getCell(i + 1, 2).value = c; });
  GENDERS.forEach((c, i) => { lists.getCell(i + 1, 3).value = c; });
  const col = (key) => APP_FIELDS.findIndex((f) => f.key === key) + 1;
  for (let r = 2; r <= 501; r++) {
    ws.getCell(r, col('className')).dataValidation = { type: 'list', allowBlank: true, formulae: [`Lists!$A$1:$A$${Math.max(1, classes.length)}`] };
    ws.getCell(r, col('acadYear')).dataValidation = { type: 'list', allowBlank: true, formulae: [`Lists!$B$1:$B$${Math.max(1, years.length)}`] };
    ws.getCell(r, col('gender')).dataValidation = { type: 'list', allowBlank: true, formulae: ['Lists!$C$1:$C$3'] };
    ws.getCell(r, col('dob')).numFmt = '@';               // keep DD/MM/YYYY as typed
    ws.getCell(r, col('fatherMobileNo')).numFmt = '@';
    ws.getCell(r, col('motherMobileNo')).numFmt = '@';
  }
  // one example row the office overwrites
  const example = { acadYear: defaultYear ?? years[0], className: classes[0], firstName: 'Example', lastName: 'S', dob: '17/02/2020', gender: 'Female',
    fatherName: 'Example Father', fatherMobileNo: '9876543210', address: 'Delete this example row' };
  Object.entries(example).forEach(([k, v]) => { ws.getCell(2, col(k)).value = v; });   // row 2, right under the headings
  ws.getRow(2).font = { italic: true, color: { argb: 'FF98A2B3' } };

  const help = wb.addWorksheet('How to fill');
  [[`${schoolName} (${schoolCode}) - admission applications`], [''],
    ['One student per row on the "Applications" sheet. Columns with * are required.'],
    ['Pick Class, Academic year and Gender from the drop-down lists.'],
    ['Type the date of birth as DD/MM/YYYY, e.g. 17/02/2020.'],
    ['Delete the grey example row, save the file, then import it in Student Application Form -> Import.'],
  ].forEach((r) => help.addRow(r));
  help.getColumn(1).width = 100;
  help.getRow(1).font = { bold: true, size: 13 };

  download(await wb.xlsx.writeBuffer(), `Application_Template_${safeName(schoolCode)}.xlsx`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

/** Reads the filled Excel template. Returns an array of value objects (one per non-empty row). */
export async function readApplicationExcel(file) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.getWorksheet('Applications') ?? wb.worksheets[0];
  if (!ws) return [];
  // map header text -> field key (tolerates a missing "*" or different case)
  const norm = (s) => String(s ?? '').replace(/\*/g, '').trim().toLowerCase();
  const byHeader = new Map(APP_FIELDS.map((f) => [norm(f.label), f.key]));
  const cols = {};
  ws.getRow(1).eachCell((cell, c) => { const k = byHeader.get(norm(cell.text)); if (k) cols[c] = k; });
  const out = [];
  ws.eachRow((row, r) => {
    if (r === 1) return;
    const v = {};
    Object.entries(cols).forEach(([c, key]) => {
      const cell = row.getCell(Number(c));
      let val = cell.value;
      if (val instanceof Date) val = fmtDate(isoDate(new Date(val.getUTCFullYear(), val.getUTCMonth(), val.getUTCDate())));
      else if (val && typeof val === 'object') val = cell.text;
      v[key] = String(val ?? '').trim();
    });
    if (Object.values(v).some(Boolean)) out.push({ ...v, _row: r });
  });
  return out;
}

/* ------------------------------------------------------------------ validation */

/**
 * Turns form values into a Student Application body, or a list of problems.
 * lookups: { classes: [{id,name}], 'academic-years': [{id,name}] }
 */
export function toApplication(values, lookups) {
  const problems = [];
  const find = (list, name) => (list ?? []).find((o) => o.name.trim().toLowerCase() === String(name ?? '').trim().toLowerCase());
  const cls = find(lookups.classes, values.className);
  const year = find(lookups['academic-years'], values.acadYear);
  const dob = parseDmy(values.dob) ?? (/^\d{4}-\d{2}-\d{2}$/.test(values.dob ?? '') ? values.dob : null);
  const gender = GENDERS.find((g) => g.toLowerCase() === String(values.gender ?? '').trim().toLowerCase()
    || (values.gender?.trim().toUpperCase() === g[0] && values.gender.trim().length === 1));

  if (!values.firstName) problems.push('first name missing');
  if (!cls) problems.push(values.className ? `class "${values.className}" not found` : 'class missing');
  if (!year) problems.push(values.acadYear ? `year "${values.acadYear}" not found` : 'academic year missing');
  if (!dob) problems.push(values.dob ? `date of birth "${values.dob}" is not DD/MM/YYYY` : 'date of birth missing');
  else if (dob > isoDate()) problems.push('date of birth is in the future');
  if (!gender) problems.push('gender missing');
  for (const k of ['fatherMobileNo', 'motherMobileNo']) {
    if (values[k] && !/^[+\d][\d\s-]{6,14}$/.test(values[k])) problems.push(`${k === 'fatherMobileNo' ? "father's" : "mother's"} mobile looks wrong`);
  }
  if (values.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.email)) problems.push('email looks wrong');

  const body = {
    applicationId: 0, acadYearId: year?.id, applyingClassId: cls?.id,
    firstName: values.firstName, middleName: values.middleName || null, lastName: values.lastName || null,
    dob, gender, fatherName: values.fatherName || null, fatherMobileNo: values.fatherMobileNo?.replace(/\s|-/g, '') || null,
    motherName: values.motherName || null, motherMobileNo: values.motherMobileNo?.replace(/\s|-/g, '') || null,
    email: values.email || null, previousSchool: values.previousSchool || null, address: values.address || null,
  };
  return { body, problems };
}
