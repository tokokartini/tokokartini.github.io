// Tulis tabel (array of array) jadi berkas XLSX, SEMUA sel sebagai teks -- setara
// tulis_xlsx.ps1 di laptop (Excel COM, NumberFormat '@'). Teks dipaksa supaya angka
// seperti "0.00#0.00" atau SKU tidak diubah Excel/Olsera jadi angka/tanggal.
// Pakai fflate yang sudah jadi dependensi (bukan SheetJS: berat untuk PWA).
import { zipSync, strToU8 } from 'fflate'

const esc = (v) =>
  String(v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    // karakter kontrol tidak sah di XML 1.0
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')

function kolom(i) {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

export function xlsxTeks(rows, namaSheet = 'Sheet1') {
  const strings = []
  const indeks = new Map()
  const idx = (v) => {
    if (!indeks.has(v)) { indeks.set(v, strings.length); strings.push(v) }
    return indeks.get(v)
  }
  const nc = Math.max(1, ...rows.map((r) => r.length))
  const baris = rows.map((r, ri) => {
    const sel = []
    for (let ci = 0; ci < r.length; ci++) {
      const v = r[ci] === undefined || r[ci] === null ? '' : String(r[ci])
      if (v === '') continue
      sel.push(`<c r="${kolom(ci)}${ri + 1}" t="s" s="1"><v>${idx(v)}</v></c>`)
    }
    return `<row r="${ri + 1}">${sel.join('')}</row>`
  })
  const ref = `A1:${kolom(nc - 1)}${Math.max(1, rows.length)}`
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const files = {
    '[Content_Types].xml': H +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
      '</Types>',
    '_rels/.rels': H +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>',
    'xl/workbook.xml': H +
      `<workbook xmlns="${NS}" xmlns:r="${R}"><sheets><sheet name="${esc(namaSheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': H +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>' +
      '</Relationships>',
    'xl/styles.xml': H +
      `<styleSheet xmlns="${NS}">` +
      '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
      '</styleSheet>',
    'xl/worksheets/sheet1.xml': H +
      `<worksheet xmlns="${NS}" xmlns:r="${R}"><dimension ref="${ref}"/><sheetData>${baris.join('')}</sheetData></worksheet>`,
    'xl/sharedStrings.xml': H +
      `<sst xmlns="${NS}" count="${strings.length}" uniqueCount="${strings.length}">` +
      strings.map((v) => `<si><t xml:space="preserve">${esc(v)}</t></si>`).join('') +
      '</sst>',
  }
  const zip = {}
  for (const [k, v] of Object.entries(files)) zip[k] = strToU8(v)
  return zipSync(zip, { level: 6 })
}
