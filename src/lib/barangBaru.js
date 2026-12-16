// Barang baru untuk Olsera: baris Master Pricelist New yang kolom SKU -G (AC) masih kosong.
//
// Port dari Kerja\Olsera\_script\buat_impor_olsera.mjs (alat .bat di laptop). Bedanya
// cuma sumber "SKU yang pernah dipakai": .bat membaca sku_terpakai.txt di laptop, web
// membaca tabel `products` Supabase (termasuk yang sudah nonaktif), jadi nomor milik
// baris yang sudah dihapus dari Master tetap tidak dipakai ulang. Fungsi di sini murni
// (tanpa jaringan) supaya bisa diuji.
import { bentuk, HEADER_PRODUK, HEADER_RESEP } from './olseraFormat'

// Nama barang yang SENGAJA tidak dibuatkan impor walau SKU-nya kosong.
// KEMBARAN: Kerja\Olsera\_script\lewati.txt (keputusan Sopian 12 Nov 2026).
export const LEWATI = [
  'Gula Putih Rose Brand',
  'Keju Diamond Cheddar Gold 2kg',
  'Maestro Premium Mayo Pouch 1Kg',
]

const s = (v) => (v === undefined || v === null ? '' : String(v).trim())
const POLA_SKU = /^([A-Z]{3})-(\d{4})-/

// Kolom SKU dicari dari judul "SKU Grosir" di baris 2 (Des 2026 bergeser AC:AF -> AB:AE),
// lalu baris dinormalkan supaya SKU di indeks 28..31 -- olseraFormat.js memakai indeks itu.
export function kolomSku(rows) {
  const i = (rows[1] || []).findIndex((v) => s(v).toLowerCase() === 'sku grosir')
  if (i < 20) throw new Error('Judul "SKU Grosir" tidak ketemu di baris 2 Master — susunan kolom berubah?')
  return i
}
function normalkan(rows) {
  const k = kolomSku(rows)
  return rows.map((r) => {
    const x = [...(r || [])].slice(0, 28)
    while (x.length < 28) x.push('')
    for (let j = 0; j < 4; j++) x.push((r || [])[k + j] ?? '')
    return x
  })
}

// rows = isi 'Master Pricelist New'!A1:AL (UNFORMATTED_VALUE), baris 1-2 judul.
// skuLain = SKU dari tempat lain yang nomornya tidak boleh dipakai ulang.
export function cariBarangBaru(rowsMentah, skuLain = [], lewati = LEWATI) {
  const rows = normalkan(rowsMentah)
  const lewatiSet = new Set(lewati.map((x) => x.trim().toLowerCase()))

  // prefix SKU per kategori (mayoritas) + nomor terbesar per prefix
  const prefixKategori = new Map()
  const maxNo = new Map()
  const catat = (sku) => {
    const m = POLA_SKU.exec(s(sku))
    if (m) maxNo.set(m[1], Math.max(maxNo.get(m[1]) || 0, Number(m[2])))
  }
  rows.forEach((r, i) => {
    if (i < 2) return
    const m = /^([A-Z]{3})-\d{4}-G$/.exec(s(r[28]))
    if (m && s(r[0])) {
      const k = s(r[0]).toLowerCase()
      if (!prefixKategori.has(k)) prefixKategori.set(k, new Map())
      const c = prefixKategori.get(k)
      c.set(m[1], (c.get(m[1]) || 0) + 1)
    }
    for (const x of r.slice(28, 32)) catat(x)
  })
  skuLain.forEach(catat)
  const prefixDari = (kat) => {
    const c = prefixKategori.get(kat.toLowerCase())
    return c ? [...c].sort((a, b) => b[1] - a[1])[0][0] : null
  }

  const siap = []
  const gagal = []
  const dilewati = []
  rows.forEach((raw, i) => {
    if (i < 2) return
    if (!s(raw[3]) || s(raw[0]).startsWith('===') || s(raw[28])) return
    const baris = i + 1
    const nama = s(raw[3])
    if (lewatiSet.has(nama.toLowerCase())) { dilewati.push({ baris, nama }); return }

    const r = [...raw]
    while (r.length < 32) r.push('')
    const kat = s(r[0])
    const pre = kat && prefixDari(kat)
    if (!pre) {
      gagal.push({ baris, nama, alasan: `kategori "${kat}" belum punya kode SKU — isi SKU-nya sekali secara manual (mis. ABC-0001-G)` })
      return
    }
    const no = String((maxNo.get(pre) || 0) + 1).padStart(4, '0')
    const dasar = `${pre}-${no}`
    r[28] = `${dasar}-G`
    const h = bentuk(r)
    if (h.error) { gagal.push({ baris, nama, alasan: h.error }); return }
    maxNo.set(pre, Number(no))
    siap.push({ baris, nama, kategori: kat, sku: ['G', '1', '2', '3'].map((x) => `${dasar}-${x}`), h })
  })
  return { siap, gagal, dilewati }
}

// Unduh ulang file impor untuk barang yang SUDAH ber-SKU (setara `--baris` di .bat).
// Tidak menulis apa pun ke Master. `kata` boleh nomor baris (pisah koma/spasi), awalan
// SKU (LNL-0033 / LNL-0033-G), atau potongan nama. Maksimal 20 barang.
export function cariUlang(rowsMentah, kata) {
  const rows = normalkan(rowsMentah)
  const q = s(kata)
  if (!q) return { siap: [], gagal: [] }
  const angka = /^[\d\s,]+$/.test(q) ? q.split(/[\s,]+/).filter(Boolean).map(Number) : null
  const skuQ = /^[A-Za-z]{3}-\d{4}/.test(q) ? q.toUpperCase().slice(0, 8) : null
  const cocok = []
  rows.forEach((r, i) => {
    if (i < 2 || !s(r[3]) || s(r[0]).startsWith('===')) return
    const baris = i + 1
    const ok = angka ? angka.includes(baris)
      : skuQ ? s(r[28]).startsWith(skuQ)
        : s(r[3]).toLowerCase().includes(q.toLowerCase())
    if (ok) cocok.push(baris)
  })
  const siap = []
  const gagal = []
  for (const baris of cocok.slice(0, 20)) {
    const r = [...rows[baris - 1]]
    while (r.length < 32) r.push('')
    const nama = s(r[3])
    const m = /^([A-Z]{3}-\d{4})-G$/.exec(s(r[28]))
    if (!m) { gagal.push({ baris, nama, alasan: 'belum punya SKU — pakai Refresh di atas untuk barang baru' }); continue }
    const h = bentuk(r)
    if (h.error) { gagal.push({ baris, nama, alasan: h.error }); continue }
    siap.push({ baris, nama, kategori: s(r[0]), sku: ['G', '1', '2', '3'].map((x) => `${m[1]}-${x}`), h })
  }
  return { siap, gagal, lebih: Math.max(0, cocok.length - 20) }
}

// Ringkasan varian untuk layar: [{ nama, harga, sku }]
export function ringkasVarian(h) {
  return h.varian.map((r) => ({ nama: r[5], harga: Number(r[17]), sku: r[12] }))
}

// Tabel file impor: per barang STOK dulu, baru varian (urutan yang diminta Sopian).
export function tabelImpor(barang) {
  const produk = [HEADER_PRODUK]
  const resep = [HEADER_RESEP]
  for (const x of barang) {
    produk.push(x.h.stok, ...x.h.varian)
    resep.push(...x.h.resep)
  }
  return { produk, resep }
}

// CSV impor Olsera (produk DAN bahan resep): UTF-8 BOM + CRLF + koma. Tiap baris
// dipenuhi sampai jumlah kolom judul -- baris pendek bikin kolom bergeser di importer.
// Sejak 16 Des 2026 file produk juga CSV (xlsx dari web ditolak Olsera; xlsxTeks.js
// tetap ada kalau perlu kembali ke xlsx).
export function csvOlsera(rows) {
  const nc = Math.max(...rows.map((r) => r.length))
  const q = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const sel = (v) => (v === undefined || v === null ? '' : String(v))
  return '﻿' + rows.map((r) => Array.from({ length: nc }, (_, i) => q(sel(r[i]))).join(',')).join('\r\n') + '\r\n'
}
export const csvResep = csvOlsera

// Judul template impor produk RESMI Olsera (olsera_product_import_template.csv, diunduh
// 16 Des 2026): 44 kolom -- TIDAK ada `expired_date` yang masih dibuat olseraFormat (45).
// Kolom yang lebih itu menggeser rack/uom_* satu posisi, sebab impor ditolak.
export const TEMPLATE_PRODUK_OLSERA = [
  'name', 'alternative_name', 'classification_id', 'category', 'variant_column_labels',
  'variant_names', 'alternative_variant_name', 'variant_view_order', 'collections', 'brand',
  'condition_id', 'uom', 'sku', 'barcode', 'serial_nos', 'description', 'buy_price',
  'sell_price', 'pos_sell_price', 'market_price', 'wholesale_group', 'wholesale_price',
  'pos_sell_price_dynamic', 'track_inventory', 'stock_qty', 'low_stock_alert', 'is_out_stock',
  'weight_kg', 'loyalty_points', 'comission', 'published', 'hidden_in_pos', 'qty_fast_moving',
  'rack', 'uom_name', 'uom_converter', 'uom_buy_price', 'uom_sell_price', 'uom_sell_price_pos',
  'is_always_available', 'non_taxable', 'customer_comission', 'is_customer_comission_percentage',
  'non_service_charge',
]
const YA_TIDAK = new Set(['non_taxable', 'non_service_charge']) // template pakai 0/1, bukan No/Yes

// CSV produk persis bentuk template resmi: kolom diurutkan ulang MENURUT NAMA judul
// (kolom yang tak ada di template dibuang), SEMUA nilai dikutip, tanpa BOM, baris LF.
export function csvProdukOlsera(produk) {
  const [judul, ...isi] = produk
  const pos = TEMPLATE_PRODUK_OLSERA.map((k) => {
    const i = judul.indexOf(k)
    if (i < 0) throw new Error(`Kolom "${k}" tidak ada di data produk`)
    return i
  })
  const nilai = (r, i, k) => {
    let v = r[i] === undefined || r[i] === null ? '' : String(r[i])
    if (YA_TIDAK.has(k)) v = { no: '0', yes: '1' }[v.toLowerCase()] ?? v
    return `"${v.replace(/"/g, '""')}"`
  }
  const baris = [
    TEMPLATE_PRODUK_OLSERA.map((k) => `"${k}"`).join(','),
    ...isi.map((r) => TEMPLATE_PRODUK_OLSERA.map((k, j) => nilai(r, pos[j], k)).join(',')),
  ]
  return baris.join('\n') + '\n'
}

export function namaBerkas(barang, tgl) {
  const bersih = (x) => x.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 60)
  const label = barang.length === 1 ? bersih(barang[0].nama) : `${barang.length} barang`
  return {
    produk: `Produk ${label} ${tgl}.csv`,
    resep: `Bahan Resep ${label} ${tgl}.csv`,
  }
}
