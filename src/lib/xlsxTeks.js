// Tulis tabel (array of array) jadi berkas XLSX, SEMUA sel sebagai teks -- setara
// tulis_xlsx.ps1 di laptop (Excel COM, NumberFormat '@'). Teks dipaksa supaya angka
// seperti "0.00#0.00" atau SKU tidak diubah Excel/Olsera jadi angka/tanggal.
// Pakai fflate yang sudah jadi dependensi (bukan SheetJS: berat untuk PWA).
//
// Struktur SENGAJA meniru berkas buatan Excel yang terbukti diterima importer Olsera
// (versi minimal ditolak, 16 Des 2026): tiap baris menulis SEMUA kolom sampai kolom
// terakhir judul -- sel kosong ditulis sebagai shared string kosong <t/>, persis Excel --
// plus theme, docProps, sheetViews, cols, pageMargins, dan styles salinan Excel.
import { zipSync, strToU8 } from 'fflate'
import { TEMA, GAYA } from './xlsxTemplateExcel'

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

const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PR = 'http://schemas.openxmlformats.org/package/2006/relationships'
const T = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

// Shared string: Excel menulis <t/> untuk kosong, xml:space hanya kalau ada spasi di tepi.
function si(v) {
  if (v === '') return '<si><t/></si>'
  const sp = /^\s|\s$/.test(v) ? ' xml:space="preserve"' : ''
  return `<si><t${sp}>${esc(v)}</t></si>`
}

export function xlsxTeks(rows, namaSheet = 'Sheet1', waktu = new Date()) {
  const strings = []
  const indeks = new Map()
  let jumlahRef = 0
  const idx = (v) => {
    jumlahRef++
    if (!indeks.has(v)) { indeks.set(v, strings.length); strings.push(v) }
    return indeks.get(v)
  }
  const nc = Math.max(1, ...rows.map((r) => r.length))
  const nr = Math.max(1, rows.length)
  const baris = rows.map((r, ri) => {
    const sel = []
    for (let ci = 0; ci < nc; ci++) {
      const v = r[ci] === undefined || r[ci] === null ? '' : String(r[ci])
      sel.push(`<c r="${kolom(ci)}${ri + 1}" s="1" t="s"><v>${idx(v)}</v></c>`)
    }
    return `<row r="${ri + 1}" spans="1:${nc}">${sel.join('')}</row>`
  })
  const ref = `A1:${kolom(nc - 1)}${nr}`
  const iso = waktu.toISOString().replace(/\.\d{3}Z$/, 'Z')
  const nama = esc(namaSheet)

  // Urutan entri zip = urutan Excel.
  const files = {
    '[Content_Types].xml': H +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      '</Types>',
    '_rels/.rels': H +
      `<Relationships xmlns="${PR}">` +
      `<Relationship Id="rId3" Type="${T}/extended-properties" Target="docProps/app.xml"/>` +
      `<Relationship Id="rId2" Type="${PR}/metadata/core-properties" Target="docProps/core.xml"/>` +
      `<Relationship Id="rId1" Type="${T}/officeDocument" Target="xl/workbook.xml"/>` +
      '</Relationships>',
    'xl/workbook.xml': H +
      `<workbook xmlns="${NS}" xmlns:r="${R}">` +
      '<fileVersion appName="xl" lastEdited="7" lowestEdited="7" rupBuild="24334"/>' +
      '<workbookPr defaultThemeVersion="166925"/>' +
      '<bookViews><workbookView xWindow="-110" yWindow="-110" windowWidth="19420" windowHeight="12220"/></bookViews>' +
      `<sheets><sheet name="${nama}" sheetId="1" r:id="rId1"/></sheets>` +
      '<calcPr calcId="191029"/>' +
      '</workbook>',
    'xl/_rels/workbook.xml.rels': H +
      `<Relationships xmlns="${PR}">` +
      `<Relationship Id="rId3" Type="${T}/styles" Target="styles.xml"/>` +
      `<Relationship Id="rId2" Type="${T}/theme" Target="theme/theme1.xml"/>` +
      `<Relationship Id="rId1" Type="${T}/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId4" Type="${T}/sharedStrings" Target="sharedStrings.xml"/>` +
      '</Relationships>',
    'xl/worksheets/sheet1.xml': H +
      `<worksheet xmlns="${NS}" xmlns:r="${R}">` +
      `<dimension ref="${ref}"/>` +
      '<sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="14.5"/>' +
      '<cols><col min="1" max="16384" width="8.7265625" style="1"/></cols>' +
      `<sheetData>${baris.join('')}</sheetData>` +
      '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>' +
      '</worksheet>',
    'xl/theme/theme1.xml': H + TEMA,
    'xl/styles.xml': H + GAYA,
    'xl/sharedStrings.xml': H +
      `<sst xmlns="${NS}" count="${jumlahRef}" uniqueCount="${strings.length}">` +
      strings.map(si).join('') +
      '</sst>',
    'docProps/core.xml': H +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:creator>Toko Kartini</dc:creator><cp:lastModifiedBy>Toko Kartini</cp:lastModifiedBy>' +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created>` +
      `<dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified>` +
      '</cp:coreProperties>',
    'docProps/app.xml': H +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
      '<Application>Microsoft Excel</Application><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop>' +
      '<HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant><vt:variant><vt:i4>1</vt:i4></vt:variant></vt:vector></HeadingPairs>' +
      `<TitlesOfParts><vt:vector size="1" baseType="lpstr"><vt:lpstr>${nama}</vt:lpstr></vt:vector></TitlesOfParts>` +
      '<Company></Company><LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc><HyperlinksChanged>false</HyperlinksChanged><AppVersion>16.0300</AppVersion>' +
      '</Properties>',
  }
  const zip = {}
  for (const [k, v] of Object.entries(files)) zip[k] = strToU8(v)
  return zipSync(zip, { level: 6 })
}
