import { describe, it, expect } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { cariBarangBaru, cariUlang, tabelImpor, csvResep, csvOlsera, csvProdukOlsera, TEMPLATE_PRODUK_OLSERA, namaBerkas } from './barangBaru'
import { xlsxTeks } from './xlsxTeks'

// Baris Master: A kategori, B collections, C brand, D nama, F HPP grosir, G satuan grosir,
// H/I, J/K, L/M isi+satuan, Q-T harga jual, AC-AF SKU.
function baris({ kat = 'Bahan Kue', nama, F, G, L, M, J = '', K = '', Q = '', S = '', T = '', sku = '' }) {
  const r = Array(32).fill('')
  Object.assign(r, { 0: kat, 3: nama, 5: F, 6: G, 9: J, 10: K, 11: L, 12: M, 16: Q, 18: S, 19: T, 28: sku })
  return r
}
const judul = [['judul'], Object.assign(Array(32).fill(''), { 28: 'SKU Grosir' })]

describe('cariBarangBaru', () => {
  const master = [
    ...judul,
    baris({ nama: 'Lama A', F: 1000, G: 'Pcs', L: 1, M: 'Pcs', Q: 1500, sku: 'BHK-0010-G' }),
    baris({ nama: 'Lama B', F: 1000, G: 'Pcs', L: 1, M: 'Pcs', Q: 1500, sku: 'BHK-0012-G' }),
    baris({ nama: 'Tepung Baru', F: 200000, G: 'Bal (10 Kg)', J: 10, K: 'Kg', L: 20, M: '500gr', Q: 220000, S: 22000, T: 11500 }),
    baris({ nama: 'Gula Putih Rose Brand', F: 1, G: 'Pcs', L: 1, M: 'Pcs', Q: 2 }),
    baris({ kat: 'Kategori Asing', nama: 'Barang Asing', F: 1, G: 'Pcs', L: 1, M: 'Pcs', Q: 2 }),
    baris({ kat: '=== FNB ===', nama: 'pemisah' }),
  ]

  it('nomor lanjut dari SKU terbesar, kategori baru ditolak, daftar lewati dihormati', () => {
    const h = cariBarangBaru(master)
    expect(h.siap.map((x) => [x.baris, x.sku[0]])).toEqual([[5, 'BHK-0013-G']])
    expect(h.gagal.map((x) => x.baris)).toEqual([7])
    expect(h.dilewati.map((x) => x.nama)).toEqual(['Gula Putih Rose Brand'])
  })

  it('SKU dari tabel products (baris Master yang sudah dihapus) tidak dipakai ulang', () => {
    const h = cariBarangBaru(master, ['BHK-0020-3'])
    expect(h.siap[0].sku).toEqual(['BHK-0021-G', 'BHK-0021-1', 'BHK-0021-2', 'BHK-0021-3'])
  })

  it('file impor: STOK dulu baru varian, resep CSV ber-BOM + CRLF', () => {
    const h = cariBarangBaru(master)
    const { produk, resep } = tabelImpor(h.siap)
    expect(produk.map((r) => r[0])).toEqual(['name', 'STOK Tepung Baru', 'Tepung Baru', 'Tepung Baru', 'Tepung Baru'])
    expect(produk.slice(2).map((r) => r[5])).toEqual(['500gr', 'Kg', 'Bal (10 Kg)'])
    const csv = csvResep(resep)
    expect(csv.startsWith('﻿to_all_store_id,')).toBe(true)
    expect(csv.split('\r\n')).toHaveLength(resep.length + 1)
    expect(namaBerkas(h.siap, '2026-12-09').produk).toBe('Produk Tepung Baru 2026-12-09.csv')
  })

  it('CSV produk = template resmi Olsera: 44 kolom, tanpa expired_date, semua dikutip, No->0', () => {
    const h = cariBarangBaru(master)
    const { produk } = tabelImpor(h.siap)
    const csv = csvProdukOlsera(produk)
    const baris = csv.trimEnd().split('\n')
    expect(csv.charCodeAt(0)).toBe(34) // tanpa BOM, langsung tanda kutip
    expect(csv).not.toContain('\r')
    expect(baris[0]).toBe(TEMPLATE_PRODUK_OLSERA.map((k) => `"${k}"`).join(','))
    expect(baris[0]).not.toContain('expired_date')
    expect(baris).toHaveLength(produk.length)
    // tiap baris 44 sel; rack (indeks 33) dan uom_name (34) di posisi template
    const sel = baris[1].slice(1, -1).split('","')
    expect(sel).toHaveLength(44)
    expect(sel[0]).toBe('STOK Tepung Baru')
    expect(sel[34]).toBe(produk[1][produk[0].indexOf('uom_name')])
    expect(sel[40]).toBe('0') // non_taxable
    expect(sel[43]).toBe('0') // non_service_charge
  })

  it('cariUlang: barang ber-SKU dibuat ulang lewat baris/SKU/nama, tanpa SKU ditolak', () => {
    expect(cariUlang(master, '3').siap.map((x) => x.sku[0])).toEqual(['BHK-0010-G'])
    expect(cariUlang(master, 'bhk-0012').siap.map((x) => x.nama)).toEqual(['Lama B'])
    expect(cariUlang(master, 'lama').siap).toHaveLength(2)
    const t = cariUlang(master, 'tepung baru')
    expect(t.siap).toHaveLength(0)
    expect(t.gagal[0].alasan).toMatch(/belum punya SKU/)
    const { produk } = tabelImpor(cariUlang(master, '3').siap)
    expect(produk.map((r) => r[0])).toEqual(['name', 'STOK Lama A', 'Lama A'])
  })

  it('CSV produk: semua baris selebar judul, nama berkoma dikutip', () => {
    const csv = csvOlsera([['a', 'b', 'c'], ['Mika 1,5 L', '"x"'], ['z']])
    expect(csv).toBe('﻿a,b,c\r\n"Mika 1,5 L","""x""",\r\nz,,\r\n')
  })
})

describe('xlsxTeks', () => {
  it('semua sel jadi teks (shared string bergaya @), urutan kolom benar', () => {
    const z = unzipSync(xlsxTeks([['a', '', '0.00#1.5'], ['<b&>', 'x']]))
    const sheet = strFromU8(z['xl/worksheets/sheet1.xml'])
    const ss = strFromU8(z['xl/sharedStrings.xml'])
    expect(sheet).toContain('<c r="C1" s="1" t="s"><v>2</v></c>')
    expect(ss).toContain('&lt;b&amp;&gt;')
    expect(strFromU8(z['xl/styles.xml'])).toContain('numFmtId="49"')
  })

  it('meniru Excel: semua kolom ditulis tiap baris (kosong = <t/>), part lengkap', () => {
    const z = unzipSync(xlsxTeks([['a', '', 'c'], ['x']]))
    const sheet = strFromU8(z['xl/worksheets/sheet1.xml'])
    const ss = strFromU8(z['xl/sharedStrings.xml'])
    // baris pendek tetap diisi sampai kolom terakhir judul
    expect(sheet).toContain('<c r="B1" s="1" t="s"><v>1</v></c>')
    expect(sheet).toContain('<c r="B2" s="1" t="s"><v>1</v></c><c r="C2" s="1" t="s"><v>1</v></c>')
    expect(sheet).toContain('<row r="2" spans="1:3">')
    expect(ss).toContain('<si><t/></si>')
    expect(ss).toContain('count="6" uniqueCount="4"')
    expect(Object.keys(z)).toEqual([
      '[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels',
      'xl/worksheets/sheet1.xml', 'xl/theme/theme1.xml', 'xl/styles.xml', 'xl/sharedStrings.xml',
      'docProps/core.xml', 'docProps/app.xml',
    ])
  })
})
