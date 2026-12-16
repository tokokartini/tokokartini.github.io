import { describe, it, expect } from 'vitest'
import {
  rackProgress, staffActivity, latestEntries, mutasiRingkas, latestMoves, JENIS_URUT,
  perHari, seringDiisi, saringEntri,
} from './adminStats'

// created_at UTC; 2026-07-28T18:00Z = 2026-07-29 01:00 WIB
// Fixture sengaja TIDAK berurutan by created_at, biar latestEntries beneran harus sort.
// Entri budi juga di-edit belakangan (updated_at > created_at) buat nguji touchedAt.
const entries = [
  { username: 'budi', rack: 'Rak 2', product_name: 'Tepung Segitiga', qty_total: 3, created_at: '2026-07-28T09:00:00Z', updated_at: '2026-07-29T00:30:00Z', uploaded_at: null },
  { username: 'sari', rack: 'Rak 1', product_name: 'Mentega Simas', qty_total: 5, created_at: '2026-07-28T10:00:00Z', updated_at: null, uploaded_at: '2026-07-28T11:00:00Z' },
  { username: 'sari', rack: 'Rak 1', product_name: 'Mika DP 7C', qty_total: 10, created_at: '2026-07-28T18:00:00Z', updated_at: '2026-07-28T18:00:00Z', uploaded_at: null },
]
// "sekarang" = 2026-07-29 08:00 WIB
const now = new Date('2026-07-29T01:00:00Z')

describe('rackProgress', () => {
  it('hitung open/uploaded per rak, rak kosong ikut', () => {
    const p = rackProgress(entries, ['Rak 1', 'Rak 2', 'Rak 3'])
    expect(p).toHaveLength(3)
    expect(p[0]).toEqual({ rack: 'Rak 1', open: 1, uploaded: 1, lastAt: '2026-07-28T18:00:00Z' })
    expect(p[2]).toEqual({ rack: 'Rak 3', open: 0, uploaded: 0, lastAt: null })
  })

  it('lastAt pakai updated_at kalau entri diedit belakangan', () => {
    const p = rackProgress(entries, ['Rak 1', 'Rak 2', 'Rak 3'])
    // entri budi di Rak 2 di-edit di 2026-07-29T00:30Z, lebih baru dari created_at-nya
    expect(p[1]).toEqual({ rack: 'Rak 2', open: 1, uploaded: 0, lastAt: '2026-07-29T00:30:00Z' })
  })
})

describe('staffActivity', () => {
  it('today pakai tanggal WIB, urut lastAt desc', () => {
    const a = staffActivity(entries, now)
    // sari: dua entri, satu di antaranya (Mika DP 7C) jatuh di tanggal WIB hari ini
    const sari = a.find((x) => x.username === 'sari')
    // sari punya 2 entri: Mentega Simas (sudah terupload) + Mika DP 7C (masih terbuka) -> open: 1
    expect(sari).toEqual({ username: 'sari', today: 1, total: 2, open: 1, lastAt: '2026-07-28T18:00:00Z' })
  })

  it('edit (updated_at > created_at) geser lastAt & hitungan today', () => {
    const a = staffActivity(entries, now)
    const budi = a.find((x) => x.username === 'budi')
    // created_at budi (2026-07-28T09:00Z) bukan hari ini, tapi updated_at (2026-07-29T00:30Z) iya
    expect(budi).toEqual({ username: 'budi', today: 1, total: 1, open: 1, lastAt: '2026-07-29T00:30:00Z' })
    // karena lastAt budi (habis diedit) lebih baru dari lastAt sari, budi naik ke urutan pertama
    expect(a[0].username).toBe('budi')
  })

  it('open cuma menghitung entri yang belum di-upload', () => {
    const a = staffActivity(entries, now)
    // budi: 1 entri, belum di-upload -> open 1
    expect(a.find((x) => x.username === 'budi').open).toBe(1)
    // sari: 2 entri, 1 sudah terupload + 1 belum -> open 1 (bukan 2)
    expect(a.find((x) => x.username === 'sari').open).toBe(1)
  })

  it('semua entri sudah terupload -> open 0', () => {
    const semuaUpload = [
      { username: 'joko', rack: 'Rak 1', product_name: 'A', qty_total: 1, created_at: '2026-07-28T10:00:00Z', updated_at: null, uploaded_at: '2026-07-28T11:00:00Z' },
    ]
    const a = staffActivity(semuaUpload, now)
    expect(a.find((x) => x.username === 'joko').open).toBe(0)
  })
})

describe('latestEntries', () => {
  it('urut created_at desc (bukan urutan fixture), maks n', () => {
    const l = latestEntries(entries, 2)
    expect(l).toHaveLength(2)
    expect(l[0].product_name).toBe('Mika DP 7C')
    expect(l[1].product_name).toBe('Mentega Simas')
  })
})

describe('mutasiRingkas', () => {
  const now = new Date('2026-08-25T05:00:00.000Z')   // 12:00 WIB
  const MOVES = [
    { jenis: 'Datang', qty_total: 200, username: 'rian', created_at: '2026-08-25T02:00:00.000Z',
      updated_at: '2026-08-25T02:00:00.000Z', uploaded_at: '2026-08-25T02:05:00.000Z' },
    { jenis: 'Isi Ulang', qty_total: 25, username: 'dewo', created_at: '2026-08-25T03:00:00.000Z',
      updated_at: '2026-08-25T03:00:00.000Z', uploaded_at: null },
    { jenis: 'Rusak', qty_total: 4, username: 'rian', created_at: '2026-08-20T03:00:00.000Z',
      updated_at: '2026-08-20T03:00:00.000Z', uploaded_at: '2026-08-20T03:10:00.000Z' },
  ]

  it('mengelompokkan per jenis dengan urutan tetap', () => {
    const r = mutasiRingkas(MOVES, now)
    expect(r.map((x) => x.jenis)).toEqual(JENIS_URUT)
  })

  it('jenis tanpa baris tetap muncul dengan nol, bukan hilang', () => {
    const r = mutasiRingkas(MOVES, now)
    const pindah = r.find((x) => x.jenis === 'Pindah')
    expect(pindah).toMatchObject({ total: 0, today: 0, open: 0, qty: 0, lastAt: null })
  })

  it('menghitung hari ini, terbuka, dan jumlah qty', () => {
    const r = Object.fromEntries(mutasiRingkas(MOVES, now).map((x) => [x.jenis, x]))
    expect(r.Datang).toMatchObject({ total: 1, today: 1, open: 0, qty: 200 })
    expect(r['Isi Ulang']).toMatchObject({ total: 1, today: 1, open: 1, qty: 25 })
    // Lima hari lalu -> masuk total tapi bukan hari ini.
    expect(r.Rusak).toMatchObject({ total: 1, today: 0, open: 0, qty: 4 })
  })

  it('jenis asing tetap ditampilkan, tidak dibuang diam-diam', () => {
    const r = mutasiRingkas([...MOVES, { jenis: 'Entah', qty_total: 1, username: 'x',
      created_at: '2026-08-25T04:00:00.000Z', updated_at: '2026-08-25T04:00:00.000Z',
      uploaded_at: null }], now)
    expect(r.find((x) => x.jenis === 'Entah')).toMatchObject({ total: 1 })
  })

  it('latestMoves urut terbaru dulu dan dipotong', () => {
    expect(latestMoves(MOVES, 2).map((m) => m.jenis)).toEqual(['Isi Ulang', 'Datang'])
  })
})

describe('dashboard', () => {
  const now = new Date('2026-12-16T05:00:00Z') // 16 Des 12.00 WIB
  const mv = [
    { jenis: 'Isi Ulang', product_name: 'Cup A', qty_total: 10, created_at: '2026-12-16T01:00:00Z' },
    { jenis: 'Isi Ulang', product_name: 'Cup A', qty_total: 5, created_at: '2026-12-15T18:30:00Z' }, // 16 Des 01.30 WIB
    { jenis: 'Isi Ulang', product_name: 'Kresek', qty_total: 50, created_at: '2026-12-14T03:00:00Z' },
    { jenis: 'Datang', product_name: 'Cup A', qty_total: 99, created_at: '2026-12-10T03:00:00Z' },
    { jenis: 'Isi Ulang', product_name: 'Lama', qty_total: 1, created_at: '2026-12-01T03:00:00Z' },
  ]
  it('perHari: 7 hari WIB, hari kosong tetap ada, filter jalan', () => {
    const h = perHari(mv, 7, (m) => m.jenis === 'Isi Ulang', now)
    expect(h.map((x) => x.tanggal)).toEqual(['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16'])
    expect(h.map((x) => x.n)).toEqual([0, 0, 0, 0, 1, 0, 2])
  })
  it('seringDiisi: cuma Isi Ulang, urut kali lalu qty', () => {
    expect(seringDiisi(mv)).toEqual([
      { produk: 'Cup A', kali: 2, qty: 15 }, { produk: 'Kresek', kali: 1, qty: 50 }, { produk: 'Lama', kali: 1, qty: 1 },
    ])
  })
  it('saringEntri: semua kata, urutan bebas, kosong = semua', () => {
    const e = [{ product_name: 'Thinwall DM 200RB', rack: 'Gudang Packaging', username: 'naruto' }, { product_name: 'Cup', rack: 'Area Display', username: 'rian' }]
    expect(saringEntri(e, 'naruto thinwall')).toHaveLength(1)
    expect(saringEntri(e, 'display')).toEqual([e[1]])
    expect(saringEntri(e, '  ')).toHaveLength(2)
  })
})