import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import {
  rackProgress, staffActivity, latestEntries, mutasiRingkas, latestMoves,
  perHari, seringDiisi, saringEntri,
} from '../lib/adminStats'
import { parsePenjualan } from '../lib/parsePenjualan'
import BarangBaruOlsera from '../components/BarangBaruOlsera'

// Dashboard admin (dirombak 16 Des 2026). Dulu semua kartu menumpuk satu kolom dan
// harus di-scroll; sekarang dipecah per halaman. PC: menu di kiri, tiap halaman
// berbentuk grid. HP: tab bar di bawah, halaman pendek. Logika data TIDAK berubah --
// yang dipindah cuma letak kartunya. Gambaran awal: Kerja\Desain Tampilan SO.

const jam = (iso) =>
  iso
    ? new Date(iso).toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta', year: 'numeric', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
      })
    : '—'
const jamPendek = (iso) => {
  if (!iso) return '—'
  const tz = { timeZone: 'Asia/Jakarta' }
  const d = new Date(iso)
  const hariIni = new Date().toLocaleDateString('sv-SE', tz) === d.toLocaleDateString('sv-SE', tz)
  return hariIni
    ? d.toLocaleTimeString('id-ID', { ...tz, hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString('id-ID', { ...tz, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}
const angka = (n) => Number(n || 0).toLocaleString('id-ID')
const tglPanjang = () =>
  new Date().toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

// Job malam jam 03:00 WIB gagal secara diam-diam kalau seluruh sync_runs kosong
// atau baris terbarunya sudah lama -- 36 jam kasih jeda lebih dari 24 jam supaya
// satu malam yang telat/gagal-lalu-berhasil-manual besoknya tidak langsung merah,
// tapi dua malam berturut-turut gagal pasti kelewat 36 jam.
const SYNC_STALE_MS = 36 * 3600e3
const syncStale = (s) => !s || Date.now() - new Date(s.ran_at).getTime() > SYNC_STALE_MS

const rupiah = (n) => 'Rp ' + Math.round(n || 0).toLocaleString('id-ID')
const rupiahRingkas = (n) => {
  const v = Math.round(n || 0)
  if (v >= 1e9) return `Rp ${(v / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 1 })} M`
  if (v >= 1e6) return `Rp ${(v / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`
  return rupiah(v)
}

const HALAMAN = [
  { id: 'ring', ic: '🏠', judul: 'Ringkasan', tab: 'Ringkasan' },
  { id: 'so', ic: '📋', judul: 'Stok Opname', tab: 'SO' },
  { id: 'mut', ic: '🚚', judul: 'Mutasi Barang', tab: 'Mutasi' },
  { id: 'prod', ic: '📦', judul: 'Produk & Olsera', tab: 'Produk' },
  { id: 'jual', ic: '💰', judul: 'Penjualan' },
  { id: 'akun', ic: '👥', judul: 'Kelola Akun' },
]
// HP cuma muat 5 tab: Penjualan + Kelola Akun masuk ke "Lainnya".
const TAB_HP = [...HALAMAN.slice(0, 4), { id: 'lain', ic: '☰', judul: 'Lainnya', tab: 'Lainnya' }]
const DI_LAINNYA = new Set(['jual', 'akun', 'lain'])
const KUNCI_HAL = 'so-admin-halaman-v1'

const BADGE_JENIS = { Datang: 'blue', 'Isi Ulang': 'green', Pindah: 'gray', Rusak: 'red' }
const IKON_JENIS = { Datang: '📥', 'Isi Ulang': '🛒', Pindah: '🔀', Rusak: '⚠️' }
const NAMA_JENIS = { Datang: 'Barang Datang', 'Isi Ulang': 'Isi Ulang Display', Pindah: 'Pindah Antar Gudang', Rusak: 'Barang Rusak' }

async function fetchAllEntries() {
  const all = []
  const since = new Date(Date.now() - 30 * 86400e3).toISOString()
  for (let page = 0; page < 10; page++) {
    const { data, error } = await supabase
      .from('count_entries')
      .select('username, rack, product_name, qty_total, created_at, updated_at, uploaded_at')
      // Entri terbuka lama (belum di-upload) tidak boleh hilang dari dashboard cuma karena
      // umurnya lewat 30 hari — kalau begitu, "siapa yang belum upload" jadi tidak terjawab.
      .or(`created_at.gte.${since},uploaded_at.is.null`)
      .order('created_at', { ascending: false })
      .range(page * 1000, page * 1000 + 999)
    if (error) throw error
    all.push(...data)
    if (data.length < 1000) break
  }
  return all
}

// Sejajar dengan fetchAllEntries: 30 hari terakhir, tapi surat jalan yang belum
// ter-upload tidak pernah dibuang berapa pun umurnya -- kalau dibuang, "siapa yang
// belum kirim" jadi tidak terjawab, persis alasan yang sama seperti di entri SO.
async function fetchAllMoves() {
  const all = []
  const since = new Date(Date.now() - 30 * 86400e3).toISOString()
  for (let page = 0; page < 10; page++) {
    const { data, error } = await supabase
      .from('movements')
      .select('username, jenis, from_loc, to_loc, sebab, product_name, qty_total, created_at, updated_at, uploaded_at')
      .or(`created_at.gte.${since},uploaded_at.is.null`)
      .order('created_at', { ascending: false })
      .range(page * 1000, page * 1000 + 999)
    if (error) throw error
    all.push(...data)
    if (data.length < 1000) break
  }
  return all
}

// Ringkasan penjualan 7 hari terakhir YANG ADA DATANYA (bukan 7 hari kalender: export
// diunggah tidak tiap hari). Null kalau tabelnya belum ada / gagal -- dashboard tetap
// jalan, cuma kotak penjualannya yang hilang.
async function fetchJualRingkas() {
  const { data: akhir, error } = await supabase
    .from('penjualan_harian').select('tanggal').order('tanggal', { ascending: false }).limit(1)
  if (error) return null
  if (!akhir?.length) return { terakhir: null, omzet: 0, tempo: 0, hari: [] }
  const terakhir = akhir[0].tanggal
  const awal = new Date(new Date(`${terakhir}T00:00:00Z`).getTime() - 6 * 86400e3).toISOString().slice(0, 10)
  const rows = []
  for (let page = 0; page < 20; page++) {
    const { data, error: e2 } = await supabase
      .from('penjualan_harian').select('tanggal, omzet, lunas')
      .gte('tanggal', awal).lte('tanggal', terakhir)
      .range(page * 1000, page * 1000 + 999)
    if (e2) return null
    rows.push(...data)
    if (data.length < 1000) break
  }
  const per = new Map()
  for (let i = 0; i < 7; i++) {
    per.set(new Date(new Date(`${awal}T00:00:00Z`).getTime() + i * 86400e3).toISOString().slice(0, 10), 0)
  }
  let omzet = 0
  let tempo = 0
  for (const r of rows) {
    const v = Number(r.omzet) || 0
    omzet += v
    if (!r.lunas) tempo += v
    per.set(r.tanggal, (per.get(r.tanggal) || 0) + v)
  }
  return { terakhir, awal, omzet, tempo, hari: [...per].map(([tanggal, n]) => ({ tanggal, n })) }
}

// ── Potongan tampilan kecil ─────────────────────────────────────────────────

function Kpi({ ic, label, nilai, sub, nada }) {
  return (
    <div className={`adm-kpi${nada ? ` ${nada}` : ''}`}>
      <span className="ic" aria-hidden="true">{ic}</span>
      <div className="l">{label}</div>
      <div className="n">{nilai}</div>
      {sub && <div className="s">{sub}</div>}
    </div>
  )
}

function Kartu({ judul, kanan, children, className = '' }) {
  return (
    <section className={`adm-card ${className}`}>
      <h3 className="adm-h">
        <span>{judul}</span>
        {kanan && <span className="r">{kanan}</span>}
      </h3>
      {children}
    </section>
  )
}

function Pesan({ m, style }) {
  if (!m) return null
  return <p className={m.startsWith('ok:') ? 'ok' : 'error'} style={style}>{m.slice(m.indexOf(':') + 1)}</p>
}

function Grafik({ hari, format = angka }) {
  const maks = Math.max(1, ...hari.map((h) => h.n))
  const nmHari = (t) => new Date(`${t}T00:00:00Z`).toLocaleDateString('id-ID', { weekday: 'short', timeZone: 'UTC' })
  return (
    <div className="adm-grafik">
      {hari.map((h, i) => (
        <div className="kol" key={h.tanggal} title={`${h.tanggal}: ${format(h.n)}`}>
          <span className="v">{h.n ? format(h.n) : ''}</span>
          <div className={`b${i === hari.length - 1 ? ' akhir' : ''}`} style={{ height: `${(h.n / maks) * 100}%` }} />
          <span className="t">{nmHari(h.tanggal)}</span>
        </div>
      ))}
    </div>
  )
}

export default function Admin({ onKeluar, tema, onGantiTema }) {
  const [hal, setHalRaw] = useState(() => {
    // ?hal=so membuka halaman tertentu langsung (tautan/bookmark); else halaman terakhir.
    const h = new URLSearchParams(window.location.search).get('hal') || localStorage.getItem(KUNCI_HAL)
    return HALAMAN.some((x) => x.id === h) || h === 'lain' ? h : 'ring'
  })
  const setHal = (h) => {
    setHalRaw(h)
    try { localStorage.setItem(KUNCI_HAL, h) } catch { /* penuh/diblokir: tidak penting */ }
    window.scrollTo(0, 0)
  }

  const [entries, setEntries] = useState(null)
  const [racks, setRacks] = useState([])
  const [moves, setMoves] = useState(null)
  const [loadErr, setLoadErr] = useState(false)
  const [dimuat, setDimuat] = useState(null)

  const [accounts, setAccounts] = useState([])
  const [acctErr, setAcctErr] = useState(false)
  const [acctBusy, setAcctBusy] = useState('')
  const [newUser, setNewUser] = useState('')
  const [newPass, setNewPass] = useState('')
  // Akun yang sedang diganti passwordnya ({ uname, email }), plus isian barunya.
  const [gantiPass, setGantiPass] = useState(null)
  const [passBaru, setPassBaru] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const [sync, setSync] = useState(null)
  const [syncErr, setSyncErr] = useState(false)
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncMsg, setSyncMsg] = useState('')
  const [saldoBusy, setSaldoBusy] = useState(false)
  const [saldoMsg, setSaldoMsg] = useState('')

  // Upload penjualan dua langkah: baca berkas dulu, tampilkan isinya, baru kirim
  // kalau Sopian setuju. Bukan basa-basi -- kiriman ini MENGGANTI seluruh baris
  // untuk tanggal yang ada di dalamnya, jadi berkas yang salah pilih bisa
  // menghapus penjualan sebulan. Angkanya harus kelihatan sebelum ditekan.
  const [jualSiap, setJualSiap] = useState(null)   // { baris, ringkas, namaFile }
  const [jualBusy, setJualBusy] = useState(false)
  const [jualMsg, setJualMsg] = useState('')
  const [jual, setJual] = useState(undefined)      // undefined = memuat, null = tidak tersedia

  const [cariSO, setCariSO] = useState('')
  const [jenisMut, setJenisMut] = useState('')

  async function load() {
    setLoadErr(false)
    setEntries(null)
    try {
      const [ents, rk, mv] = await Promise.all([
        fetchAllEntries(),
        supabase.from('racks').select('name').eq('active', true).order('sort'),
        fetchAllMoves(),
      ])
      if (rk.error) throw rk.error
      setEntries(ents)
      setRacks((rk.data || []).map((r) => r.name))
      setMoves(mv)
      setDimuat(new Date().toISOString())
    } catch {
      setLoadErr(true)
    }
  }

  async function loadAccounts() {
    const { data, error } = await supabase.functions.invoke('admin-create-user', { body: { action: 'list' } })
    if (error || !data?.ok) { setAcctErr(true); setAccounts([]) }
    else { setAcctErr(false); setAccounts(data.users) }
  }

  async function loadSync() {
    setSyncErr(false)
    try {
      const { data, error } = await supabase
        .from('sync_runs').select('*').order('ran_at', { ascending: false }).limit(1)
      if (error) throw error
      setSync(data?.[0] ?? null)
    } catch {
      setSyncErr(true)
    }
  }

  async function loadJual() {
    try { setJual(await fetchJualRingkas()) } catch { setJual(null) }
  }

  function muatSemua() { load(); loadAccounts(); loadSync(); loadJual() }
  useEffect(() => { muatSemua() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const racksView = useMemo(() => (entries ? rackProgress(entries, racks) : []), [entries, racks])
  const staff = useMemo(() => (entries ? staffActivity(entries) : []), [entries])
  const mutasi = useMemo(() => (moves ? mutasiRingkas(moves) : []), [moves])
  const mutasiBaru = useMemo(
    () => (moves ? latestMoves(jenisMut ? moves.filter((m) => m.jenis === jenisMut) : moves, 100) : []),
    [moves, jenisMut],
  )
  const entriCari = useMemo(
    () => (entries ? latestEntries(saringEntri(entries, cariSO), 100) : []),
    [entries, cariSO],
  )
  const grafikIsi = useMemo(() => (moves ? perHari(moves, 7, (m) => m.jenis === 'Isi Ulang') : []), [moves])
  const sering = useMemo(() => (moves ? seringDiisi(moves, 6) : []), [moves])
  const total = useMemo(() => {
    const belum = staff.filter((a) => a.open > 0)
    return {
      hariIni: staff.reduce((n, a) => n + a.today, 0),
      aktifHariIni: staff.filter((a) => a.today > 0).length,
      terbuka: staff.reduce((n, a) => n + a.open, 0),
      siapaBelum: belum.map((a) => `${a.username} (${a.open})`).join(', '),
      mutHariIni: mutasi.reduce((n, m) => n + m.today, 0),
      mutTerbuka: mutasi.reduce((n, m) => n + m.open, 0),
      mut30: mutasi.reduce((n, m) => n + m.total, 0),
      rakDihitung: racksView.filter((r) => r.open + r.uploaded > 0).length,
      rakBelum: racksView.filter((r) => r.open + r.uploaded === 0).map((r) => r.rack),
    }
  }, [staff, mutasi, racksView])

  async function createAccount(e) {
    e.preventDefault()
    if (newPass.length < 8) { setMsg('err:Password minimal 8 karakter'); return }
    setBusy(true)
    setMsg('')
    try {
      const { data, error } = await supabase.functions.invoke('admin-create-user', {
        body: { action: 'create', username: newUser, password: newPass },
      })
      if (error || !data?.ok) setMsg(`err:${data?.error || 'Gagal membuat akun — coba lagi'}`)
      else {
        setMsg(`ok:Akun ${data.username} jadi — login pakai username '${data.username}'`)
        setNewUser(''); setNewPass('')
        loadAccounts()
      }
    } finally {
      setBusy(false)
    }
  }

  async function ubahAkun(uname, email, action) {
    if (
      action === 'deactivate' &&
      !window.confirm(
        `Hapus akun "${uname}"?\n\n` +
          'Kalau akun ini belum pernah input SO, akun dihapus permanen.\n' +
          'Kalau sudah pernah input, akun hanya dinonaktifkan — entri SO-nya tetap tersimpan.',
      )
    ) return
    setAcctBusy(uname)
    setMsg('')
    try {
      const { data, error } = await supabase.functions.invoke('admin-create-user', {
        body: { action, email },
      })
      if (error || !data?.ok) setMsg(`err:${data?.error || 'Gagal mengubah akun — coba lagi'}`)
      else if (data.mode === 'deleted') setMsg(`ok:Akun ${uname} dihapus permanen (belum pernah input SO)`)
      else if (data.mode === 'banned') setMsg(`ok:Akun ${uname} dinonaktifkan — ${data.entries} entri SO tetap tersimpan`)
      else setMsg(`ok:Akun ${uname} diaktifkan lagi`)
      await loadAccounts()
    } finally {
      setAcctBusy('')
    }
  }

  async function simpanPassBaru(e) {
    e.preventDefault()
    if (passBaru.length < 8) { setMsg('err:Password minimal 8 karakter'); return }
    setAcctBusy(gantiPass.uname)
    setMsg('')
    try {
      const { data, error } = await supabase.functions.invoke('admin-create-user', {
        body: { action: 'resetpassword', email: gantiPass.email, password: passBaru },
      })
      if (error || !data?.ok) setMsg(`err:${data?.error || 'Gagal ganti password — coba lagi'}`)
      else {
        // Passwordnya ditampilkan sekali di sini supaya admin bisa membacakannya ke
        // karyawan. Tidak disimpan ke mana pun, dan hilang begitu halaman dimuat ulang.
        setMsg(`ok:Password ${data.username} diganti jadi "${passBaru}" — catat/kirim sekarang, tidak bisa dilihat lagi`)
        setGantiPass(null)
        setPassBaru('')
      }
    } finally {
      setAcctBusy('')
    }
  }

  // Tombol ini cuma MEMINTA perhitungan: Edge Function memicu workflow GitHub
  // yang menjalankan skrip Python asli, dan itu butuh sekitar semenit. Jadi
  // pesannya sengaja bilang "diminta", bukan "selesai" -- menjanjikan angka yang
  // belum tentu sudah ada di sheet cuma bikin orang bolak-balik mengecek.
  async function hitungSaldo() {
    setSaldoBusy(true)
    setSaldoMsg('')
    try {
      const { data, error } = await supabase.functions.invoke('hitung-saldo', { body: {} })
      if (error || !data?.ok) setSaldoMsg(`err:${data?.error || 'Gagal meminta perhitungan — coba lagi'}`)
      else setSaldoMsg(`ok:${data.pesan}`)
    } finally {
      setSaldoBusy(false)
    }
  }

  async function syncProduk() {
    setSyncBusy(true)
    setSyncMsg('')
    try {
      const { data, error } = await supabase.functions.invoke('sync-produk', { body: {} })
      if (error || !data?.ok) setSyncMsg(`err:${data?.error || 'Sync gagal — coba lagi'}`)
      else setSyncMsg(`ok:${data.total} produk — ${data.added} baru, ${data.deactivated} dinonaktifkan`)
    } finally {
      await loadSync()
      setSyncBusy(false)
    }
  }

  // Berkas dibaca di HP/laptop, bukan dikirim mentah: dari 69 kolom export, yang
  // dipakai cuma 9. Email karyawan, nomor HP pelanggan, HPP, profit, dan komisi
  // tidak pernah meninggalkan perangkat ini.
  async function pilihBerkasJual(e) {
    const file = e.target.files?.[0]
    e.target.value = ''            // supaya berkas yang sama bisa dipilih lagi
    if (!file) return
    setJualMsg('')
    setJualSiap(null)
    setJualBusy(true)
    try {
      const buf = new Uint8Array(await file.arrayBuffer())
      const { baris, ringkas } = parsePenjualan(buf)
      setJualSiap({ baris, ringkas, namaFile: file.name })
    } catch (err) {
      setJualMsg(`err:${err.message || 'Berkas tidak bisa dibaca'}`)
    } finally {
      setJualBusy(false)
    }
  }

  async function kirimJual() {
    if (!jualSiap) return
    setJualBusy(true)
    setJualMsg('')
    try {
      // Satu fungsi = satu transaksi di Postgres: hapus tanggal lama dan isi yang
      // baru tidak bisa terpisah. Gagal di tengah tidak meninggalkan tanggal kosong.
      const { data, error } = await supabase.rpc('ganti_penjualan', { p_baris: jualSiap.baris })
      if (error) {
        setJualMsg(`err:${error.message}`)
        return
      }
      setJualMsg(
        `ok:${data.ditulis} baris tersimpan untuk ${data.jumlah_tanggal} tanggal ` +
        `(${data.tanggal_awal} s/d ${data.tanggal_akhir}). ` +
        'Tekan "Hitung saldo stok" supaya tab Stok ikut terbarui, atau tunggu jam 03.30.'
      )
      setJualSiap(null)
      loadJual()
    } finally {
      setJualBusy(false)
    }
  }

  // ── Kartu-kartu (dipakai di beberapa halaman) ──────────────────────────────

  const kartuRak = (
    <Kartu
      judul="Progress hitung rak"
      kanan={<><span className="badge green">terupload</span> <span className="badge soft">belum upload</span></>}
      className="c-rak"
    >
      <div className="adm-scroll">
        {racksView.map((r) => {
          const jml = r.open + r.uploaded
          // Bar dua warna: hijau = sudah terupload, oranye = masih terbuka.
          const pUp = jml ? (r.uploaded / jml) * 100 : 0
          const pOpen = jml ? (r.open / jml) * 100 : 0
          return (
            <div className="rack-stat" key={r.rack}>
              <div className="top">
                <span className="nm">{r.rack}</span>
                <span className="muted">{jml === 0 ? 'belum dihitung' : `${jml} entri · ${jamPendek(r.lastAt)}`}</span>
              </div>
              <div className="bar">
                <i className="up" style={{ width: `${pUp}%` }} />
                <i className="open" style={{ width: `${pOpen}%` }} />
              </div>
              {r.open > 0 && <span className="muted">{r.uploaded} terupload · <b className="oranye">{r.open} belum upload</b></span>}
            </div>
          )
        })}
      </div>
    </Kartu>
  )

  const kartuStaff = (batas, lagiSesudah = batas) => (
    <Kartu judul="Aktivitas karyawan" kanan="30 hari" className="c-staff">
      <div className="adm-scroll">
        {staff.length === 0 && <p className="muted">Belum ada entri</p>}
        {staff.slice(0, batas).map((a) => (
          <div className="adm-who" key={a.username}>
            <span className="av" aria-hidden="true">{a.username.slice(0, 1).toUpperCase()}</span>
            <span className="nm">{a.username}</span>
            {a.open > 0 && <span className="badge soft">{a.open} belum upload</span>}
            <span className="v">{a.today} hari ini · {a.total} total · {jamPendek(a.lastAt)}</span>
          </div>
        ))}
        {staff.length > lagiSesudah && (
          <button className="link adm-lagi" onClick={() => setHal('so')}>lihat semua ({staff.length}) ›</button>
        )}
      </div>
    </Kartu>
  )

  const tabelEntri = (rows, ringkas) => (
    <div className="adm-scroll">
      <table className="adm-table">
        <thead>
          <tr>
            <th>Produk</th><th className="num">Qty</th>
            {!ringkas && <><th className="sm-hide">Rak</th><th className="sm-hide">Staff</th></>}
            <th className="num">Waktu</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e, i) => (
            <tr key={i}>
              <td>
                {e.product_name}
                {!e.uploaded_at && <span className="badge soft mini">belum upload</span>}
                <span className="sm-show muted"> · {e.rack} · {e.username}</span>
              </td>
              <td className="num">{angka(e.qty_total)}</td>
              {!ringkas && <><td className="sm-hide">{e.rack}</td><td className="sm-hide">{e.username}</td></>}
              <td className="num muted">{jamPendek(e.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="muted" style={{ marginTop: 10 }}>Tidak ada entri</p>}
    </div>
  )

  const tabelMutasi = (rows) => (
    <div className="adm-scroll">
      <table className="adm-table">
        <thead>
          <tr>
            <th>Jenis</th><th>Produk</th><th className="num">Qty</th>
            <th className="sm-hide">Dari → Ke</th><th className="sm-hide">Staff</th><th className="num">Waktu</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m, i) => (
            <tr key={i}>
              <td>
                <span className={`badge ${BADGE_JENIS[m.jenis] || 'gray'}`}>{m.jenis}</span>
                {!m.uploaded_at && <span className="badge soft mini">belum kirim</span>}
              </td>
              <td>
                {m.product_name}
                {m.sebab && <span className="muted"> ({m.sebab})</span>}
                <span className="sm-show muted"> · {m.from_loc} → {m.to_loc}</span>
              </td>
              <td className="num">{angka(m.qty_total)}</td>
              <td className="sm-hide">{m.from_loc} → {m.to_loc}</td>
              <td className="sm-hide">{m.username}</td>
              <td className="num muted">{jamPendek(m.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="muted" style={{ marginTop: 10 }}>Belum ada surat jalan 30 hari terakhir</p>}
    </div>
  )

  const syncTeks = syncErr
    ? 'Gagal memuat riwayat sync'
    : sync
      ? `${jam(sync.ran_at)} (${sync.source}) · ${
          sync.ok ? `${angka(sync.total)} produk, ${sync.added} baru, ${sync.deactivated} dinonaktifkan` : `GAGAL — ${sync.error}`
        }`
      : 'belum pernah sync'
  const syncBuruk = syncErr || syncStale(sync) || (sync && !sync.ok)

  const perhatian = []
  if (total.terbuka > 0) {
    perhatian.push({ ic: '⏳', t: `${total.terbuka} entri SO belum di-upload`, s: total.siapaBelum, aksi: 'Lihat', ke: 'so' })
  }
  if (total.mutTerbuka > 0) {
    perhatian.push({ ic: '🚚', t: `${total.mutTerbuka} surat jalan belum terkirim`, s: 'masih di HP karyawan', aksi: 'Lihat', ke: 'mut' })
  }
  perhatian.push(syncBuruk
    ? { ic: '⚠️', t: 'Sync produk bermasalah', s: syncTeks, aksi: 'Buka', ke: 'prod', buruk: true }
    : { ic: '✅', t: 'Sync produk OK', s: syncTeks, ke: 'prod' })
  if (jual) {
    perhatian.push(jual.terakhir
      ? { ic: '📊', t: `Penjualan tersimpan s/d ${jual.terakhir}`, s: 'upload export Olsera terbaru', aksi: 'Upload', ke: 'jual' }
      : { ic: '📊', t: 'Belum ada data penjualan', s: 'upload export Olsera', aksi: 'Upload', ke: 'jual' })
  }
  if (total.terbuka === 0 && total.mutTerbuka === 0) {
    perhatian.unshift({ ic: '👍', t: 'Semua entri & surat jalan sudah terkirim', s: 'tidak ada yang tertahan di HP' })
  }

  const kartuPerhatian = (
    <Kartu judul="Perlu perhatian">
      <div className="adm-scroll">
        {perhatian.map((p) => (
          <div className={`adm-alert${p.buruk ? ' buruk' : ''}`} key={p.t} title={p.s || undefined}>
            <span className="ic" aria-hidden="true">{p.ic}</span>
            <div className="tx"><b>{p.t}</b>{p.s && <small>{p.s}</small>}</div>
            {p.aksi && <button className="secondary kecil" onClick={() => setHal(p.ke)}>{p.aksi}</button>}
          </div>
        ))}
      </div>
    </Kartu>
  )

  const memuat = !loadErr && entries === null
  const gagalMuat = loadErr && (
    <div className="adm-card">
      <p className="error">Gagal memuat data — coba lagi</p>
      <button className="secondary" onClick={load}>Ulangi</button>
    </div>
  )

  // ── Halaman ────────────────────────────────────────────────────────────────

  function halRingkasan() {
    if (gagalMuat) return gagalMuat
    if (memuat) return <p className="center">Memuat…</p>
    return (
      <>
        <div className="adm-kpis">
          <Kpi ic="📋" label="Entri SO hari ini" nilai={angka(total.hariIni)} sub={`${total.aktifHariIni} karyawan aktif hari ini`} />
          <Kpi ic="⏳" label="Belum di-upload" nilai={angka(total.terbuka)} sub={total.terbuka ? total.siapaBelum : 'semua sudah terkirim'} nada={total.terbuka ? 'warn' : 'ok'} />
          <Kpi ic="🚚" label="Mutasi hari ini" nilai={angka(total.mutHariIni)} sub={total.mutTerbuka ? `${total.mutTerbuka} belum terkirim` : 'semua terkirim'} nada={total.mutTerbuka ? 'warn' : ''} />
          <Kpi ic="🏬" label="Rak dihitung (30 hari)" nilai={`${total.rakDihitung}/${racksView.length}`} sub={total.rakBelum.length ? `belum: ${total.rakBelum.join(', ')}` : 'semua rak sudah'} nada={total.rakBelum.length ? '' : 'ok'} />
        </div>
        <div className="adm-grid g-ring">
          {kartuRak}
          {kartuPerhatian}
          {kartuStaff(6, 4)}
          <Kartu judul="Entri SO terbaru" kanan={<button className="link" onClick={() => setHal('so')}>lihat semua ›</button>} className="c-lebar">
            {tabelEntri(latestEntries(entries, 12), false)}
          </Kartu>
          <Kartu judul="Mutasi terbaru" kanan={<button className="link" onClick={() => setHal('mut')}>lihat semua ›</button>} className="pc-only">
            <div className="adm-scroll">
              {moves && latestMoves(moves, 10).map((m, i) => (
                <div className="adm-who" key={i}>
                  <span className={`badge ${BADGE_JENIS[m.jenis] || 'gray'}`}>{m.jenis}</span>
                  <span className="nm potong">{m.product_name}</span>
                  <span className="v">{angka(m.qty_total)} · {jamPendek(m.created_at)}</span>
                </div>
              ))}
              {moves && moves.length === 0 && <p className="muted">Belum ada surat jalan</p>}
            </div>
          </Kartu>
        </div>
      </>
    )
  }

  function halSO() {
    if (gagalMuat) return gagalMuat
    if (memuat) return <p className="center">Memuat…</p>
    return (
      <>
        <div className="adm-kpis">
          <Kpi ic="📋" label="Entri 30 hari" nilai={angka(entries.length)} sub={`${angka(total.hariIni)} hari ini`} />
          <Kpi ic="⏳" label="Belum di-upload" nilai={angka(total.terbuka)} sub={total.terbuka ? total.siapaBelum : 'semua sudah terkirim'} nada={total.terbuka ? 'warn' : 'ok'} />
          <Kpi ic="🏬" label="Rak belum dihitung" nilai={angka(total.rakBelum.length)} sub={total.rakBelum.join(', ') || 'semua rak sudah'} nada={total.rakBelum.length ? '' : 'ok'} />
          <Kpi ic="👥" label="Karyawan menghitung" nilai={angka(staff.length)} sub={`${total.aktifHariIni} aktif hari ini`} />
        </div>
        <div className="adm-grid g-dua">
          {kartuRak}
          {kartuStaff(50)}
          <Kartu judul="Semua entri" kanan={`${angka(saringEntri(entries, cariSO).length)} entri`} className="c-penuh">
            <div className="search adm-cari">
              <span className="search-ico" aria-hidden="true">🔎</span>
              <input
                type="search"
                placeholder="Cari produk / rak / staff…"
                value={cariSO}
                onChange={(e) => setCariSO(e.target.value)}
              />
            </div>
            {tabelEntri(entriCari, false)}
            {saringEntri(entries, cariSO).length > 100 && (
              <p className="muted" style={{ marginTop: 8 }}>Menampilkan 100 terbaru — ketik untuk mencari yang lain.</p>
            )}
          </Kartu>
        </div>
      </>
    )
  }

  function halMutasi() {
    if (gagalMuat) return gagalMuat
    if (memuat) return <p className="center">Memuat…</p>
    return (
      <>
        <div className="adm-kpis">
          {mutasi.slice(0, 4).map((m) => (
            <Kpi
              key={m.jenis}
              ic={IKON_JENIS[m.jenis] || '📦'}
              label={NAMA_JENIS[m.jenis] || m.jenis}
              nilai={angka(m.total)}
              sub={m.open ? `${m.open} belum terkirim` : `${m.today} hari ini · 30 hari`}
              nada={m.open ? 'warn' : ''}
            />
          ))}
        </div>
        <div className="adm-grid g-mut">
          <Kartu
            judul="Surat jalan"
            kanan={`${angka(mutasiBaru.length)}${mutasiBaru.length === 100 ? '+' : ''} baris`}
            className="c-penuh"
          >
            <div className="adm-chips">
              {['', 'Datang', 'Isi Ulang', 'Pindah', 'Rusak'].map((j) => (
                <button key={j || 'semua'} className={`chip${jenisMut === j ? ' on' : ''}`} onClick={() => setJenisMut(j)}>
                  {j || 'Semua'}
                </button>
              ))}
            </div>
            {tabelMutasi(mutasiBaru)}
          </Kartu>
          <Kartu judul="Isi ulang display 7 hari" kanan={`${angka(grafikIsi.reduce((n, h) => n + h.n, 0))} surat jalan`}>
            <Grafik hari={grafikIsi} />
          </Kartu>
          <Kartu judul="Sering diisi ulang" kanan="30 hari">
            <div className="adm-scroll">
              {sering.length === 0 && <p className="muted">Belum ada isi ulang</p>}
              {sering.map((s) => (
                <div className="adm-who" key={s.produk}>
                  <span className="nm potong">{s.produk}</span>
                  <span className="v">{s.kali}× · {angka(s.qty)} qty</span>
                </div>
              ))}
            </div>
          </Kartu>
        </div>
      </>
    )
  }

  function halProduk() {
    return (
      <>
        <div className="adm-kpis">
          <Kpi ic="📦" label="Produk di aplikasi" nilai={sync?.ok ? angka(sync.total) : '—'} sub="dari Master Pricelist" />
          <Kpi
            ic="🔄"
            label="Sync terakhir"
            nilai={sync ? jamPendek(sync.ran_at) : '—'}
            sub={syncBuruk ? 'cek job malam / sync manual' : 'otomatis tiap malam 03.00'}
            nada={syncBuruk ? 'warn' : 'ok'}
          />
          <Kpi ic="➕" label="Sync: baru / nonaktif" nilai={sync?.ok ? `${sync.added} / ${sync.deactivated}` : '—'} sub="perubahan sync terakhir" />
          <Kpi ic="🧮" label="Hitung saldo stok" nilai="03.30" sub="otomatis tiap malam" />
        </div>
        <div className="adm-grid g-produk">
          <BarangBaruOlsera />
          <div className="adm-tumpuk">
            <Kartu judul="Sync produk">
              <p className={syncBuruk ? 'error' : 'muted'} style={{ marginBottom: 12 }}>
                Terakhir: {syncTeks}{syncStale(sync) && !syncErr ? ' — cek job malam' : ''}
              </p>
              <Pesan m={syncMsg} />
              <button className="secondary" disabled={syncBusy} onClick={syncProduk}>
                {syncBusy ? 'Menarik data…' : '🔄 Sync produk sekarang'}
              </button>
            </Kartu>
            <Kartu judul="Stok">
              <p className="muted" style={{ marginBottom: 12 }}>
                Hitung ulang sisa stok tiap gudang dan Area Display, lalu tulis ke tab Stok dan
                Selisih SO. Berjalan sendiri tiap malam jam 03.30.
              </p>
              <Pesan m={saldoMsg} />
              <button className="secondary" disabled={saldoBusy} onClick={hitungSaldo}>
                {saldoBusy ? 'Meminta…' : '🧮 Hitung saldo stok'}
              </button>
            </Kartu>
          </div>
        </div>
      </>
    )
  }

  function halPenjualan() {
    return (
      <>
        {jual && (
          <div className="adm-kpis">
            <Kpi ic="💰" label="Omzet 7 hari data" nilai={rupiahRingkas(jual.omzet)} sub={jual.terakhir ? `${jual.awal} s/d ${jual.terakhir}` : 'belum ada data'} />
            <Kpi ic="🧾" label="Belum dibayar (tempo)" nilai={rupiahRingkas(jual.tempo)} sub="dari 7 hari itu" nada={jual.tempo ? 'warn' : ''} />
            <Kpi ic="📅" label="Data terakhir" nilai={jual.terakhir || '—'} sub="tanggal penjualan tersimpan" />
            <Kpi ic="📈" label="Rata-rata per hari" nilai={rupiahRingkas(jual.omzet / 7)} sub="7 hari data" />
          </div>
        )}
        <div className="adm-grid g-dua">
          <Kartu judul="Upload penjualan POS">
            <p className="muted" style={{ marginBottom: 12 }}>
              Upload export POS <b>Item Penjualan berdasarkan Tanggal</b>. Penjualan mengurangi
              stok Area Display. Sehari sekali sudah cukup; sekali sebulan pilih rentang sebulan
              supaya tempo yang sudah dibayar ikut terbarui.
            </p>

            {!jualSiap && (
              <label className="adm-drop">
                {jualBusy ? 'Membaca berkas…' : '📂 Pilih berkas export (.xlsx)'}
                <input
                  type="file"
                  accept=".xlsx"
                  disabled={jualBusy}
                  onChange={pilihBerkasJual}
                  style={{ display: 'none' }}
                />
              </label>
            )}

            {jualSiap && (
              <>
                <p className="muted" style={{ marginBottom: 6 }}>{jualSiap.namaFile}</p>
                <div className="rows" style={{ marginBottom: 12 }}>
                  <div className="data-row">
                    <span className="k">Tanggal</span>
                    <span className="v">
                      {jualSiap.ringkas.tanggalAwal === jualSiap.ringkas.tanggalAkhir
                        ? jualSiap.ringkas.tanggalAwal
                        : `${jualSiap.ringkas.tanggalAwal} s/d ${jualSiap.ringkas.tanggalAkhir}`}
                    </span>
                  </div>
                  <div className="data-row">
                    <span className="k">Baris penjualan</span>
                    <span className="v">{jualSiap.ringkas.dipakai}</span>
                  </div>
                  <div className="data-row">
                    <span className="k">Omzet</span>
                    <span className="v">{rupiah(jualSiap.ringkas.omzet)}</span>
                  </div>
                  <div className="data-row">
                    <span className="k">Belum dibayar (tempo)</span>
                    <span className="v" style={jualSiap.ringkas.piutang ? { color: 'var(--orange)' } : undefined}>
                      {rupiah(jualSiap.ringkas.piutang)}
                    </span>
                  </div>
                  {jualSiap.ringkas.tanpaSku > 0 && (
                    <div className="data-row">
                      <span className="k">Barang tanpa SKU</span>
                      <span className="v" style={{ color: 'var(--orange)' }}>
                        {jualSiap.ringkas.tanpaSku} baris
                      </span>
                    </div>
                  )}
                  {jualSiap.ringkas.tanpaTanggal > 0 && (
                    <div className="data-row">
                      <span className="k">Baris tanpa tanggal (dilewat)</span>
                      <span className="v" style={{ color: 'var(--orange)' }}>
                        {jualSiap.ringkas.tanpaTanggal}
                      </span>
                    </div>
                  )}
                </div>
                <p className="muted" style={{ marginBottom: 12 }}>
                  Penjualan yang sudah tersimpan untuk tanggal di atas akan <b>diganti</b> oleh isi
                  berkas ini. Tanggal lain tidak disentuh.
                </p>
                <button className="primary" disabled={jualBusy} onClick={kirimJual}>
                  {jualBusy ? 'Menyimpan…' : 'Simpan penjualan'}
                </button>
                <button
                  className="secondary"
                  disabled={jualBusy}
                  style={{ marginTop: 8, width: '100%' }}
                  onClick={() => { setJualSiap(null); setJualMsg('') }}
                >
                  Batal
                </button>
              </>
            )}

            <Pesan m={jualMsg} style={{ marginTop: 12 }} />
          </Kartu>
          {jual && jual.hari.length > 0 && (
            <Kartu judul="Omzet per hari" kanan={`${jual.awal} s/d ${jual.terakhir}`}>
              <Grafik hari={jual.hari} format={rupiahRingkas} />
            </Kartu>
          )}
          {jual === null && (
            <Kartu judul="Ringkasan penjualan">
              <p className="muted">Ringkasan belum bisa dibaca (tabel penjualan belum siap). Upload tetap bisa dicoba.</p>
            </Kartu>
          )}
        </div>
      </>
    )
  }

  function halAkun() {
    return (
      <>
        <Pesan m={msg} />
        <div className="adm-grid g-akun">
          <Kartu judul="Akun terdaftar" kanan={`${accounts.length} akun`}>
            {acctErr && <p className="error">Gagal memuat daftar akun — coba muat ulang</p>}
            {!acctErr && accounts.length === 0 && <p className="muted">Belum ada akun</p>}
            <div className="adm-scroll">
              {accounts.map((u) => {
                const uname = u.email.split('@')[0]
                const barisAdmin = u.email === 'admin@tokokartini.app'
                const akt = staff.find((a) => a.username === uname)
                return (
                  <div className="adm-who akun" key={u.email}>
                    <span className="av" aria-hidden="true">{uname.slice(0, 1).toUpperCase()}</span>
                    <span className="nm">
                      {uname}
                      {u.banned
                        ? <span className="badge red mini">nonaktif</span>
                        : <span className="badge green mini">aktif</span>}
                      <small className="muted blok">
                        {akt ? `${akt.total} entri 30 hari · ${jamPendek(akt.lastAt)}` : barisAdmin ? 'akun admin' : 'belum ada entri 30 hari'}
                      </small>
                    </span>
                    {!barisAdmin && (
                      <span className="akun-aksi">
                        <button
                          className="secondary"
                          disabled={!!acctBusy}
                          onClick={() => { setGantiPass({ uname, email: u.email }); setPassBaru(''); setMsg('') }}
                        >
                          🔑 Password
                        </button>
                        <button
                          className="secondary"
                          disabled={!!acctBusy}
                          onClick={() => ubahAkun(uname, u.email, u.banned ? 'reactivate' : 'deactivate')}
                        >
                          {acctBusy === uname ? '…' : u.banned ? 'Aktifkan' : 'Hapus'}
                        </button>
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          </Kartu>
          <div className="adm-tumpuk">
            {gantiPass && (
              <Kartu judul={`Ganti password ${gantiPass.uname}`}>
                <form onSubmit={simpanPassBaru}>
                  <label>Password baru (min 8 karakter)</label>
                  <input
                    type="text"
                    value={passBaru}
                    onChange={(e) => setPassBaru(e.target.value)}
                    autoComplete="off"
                    autoFocus
                    required
                  />
                  <button className="primary" disabled={!!acctBusy || passBaru.length < 8}>
                    {acctBusy ? 'Menyimpan…' : `Ganti password ${gantiPass.uname}`}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    style={{ marginTop: 8, width: '100%' }}
                    onClick={() => { setGantiPass(null); setPassBaru('') }}
                  >
                    Batal
                  </button>
                </form>
              </Kartu>
            )}
            <Kartu judul="Tambah akun">
              <form onSubmit={createAccount}>
                <label>Username</label>
                <input value={newUser} onChange={(e) => setNewUser(e.target.value)} required />
                <label>Password (min 8 karakter)</label>
                <input type="text" value={newPass} onChange={(e) => setNewPass(e.target.value)} required />
                <button className="primary" disabled={busy || !newUser || !newPass}>
                  {busy ? 'Membuat…' : 'Buat akun'}
                </button>
              </form>
              <p className="muted" style={{ marginTop: 14, marginBottom: 0 }}>
                Password admin sendiri tetap diganti lewat <code>GANTI PASSWORD.sh</code> — kalau
                salah ketik dari sini, tidak ada lagi yang bisa masuk untuk membetulkannya.
              </p>
            </Kartu>
          </div>
        </div>
      </>
    )
  }

  function halLainnya() {
    return (
      <div className="adm-card">
        <button className="menu-opt" onClick={() => setHal('jual')}>
          <span className="ico">💰</span>
          <span><span className="t">Penjualan</span><span className="s">Upload export Olsera, omzet & tempo</span></span>
          <span className="arw">›</span>
        </button>
        <button className="menu-opt" onClick={() => setHal('akun')}>
          <span className="ico">👥</span>
          <span><span className="t">Kelola akun</span><span className="s">{accounts.length} akun · tambah, nonaktifkan, ganti password</span></span>
          <span className="arw">›</span>
        </button>
        {onKeluar && (
          <button className="menu-opt" onClick={onKeluar}>
            <span className="ico">🚪</span>
            <span><span className="t">Keluar</span><span className="s">Logout dari akun admin</span></span>
            <span className="arw">›</span>
          </button>
        )}
      </div>
    )
  }

  const isi = {
    ring: halRingkasan, so: halSO, mut: halMutasi, prod: halProduk, jual: halPenjualan, akun: halAkun, lain: halLainnya,
  }[hal] || halRingkasan
  const info = HALAMAN.find((h) => h.id === hal) || TAB_HP[4]
  const jumlah = { so: total.terbuka, mut: total.mutTerbuka, prod: syncBuruk ? '!' : 0 }

  return (
    <div className="adm">
      <aside className="adm-side">
        <div className="adm-brand">
          <span className="logo" aria-hidden="true">📦</span>
          <div><b>Stok Opname</b><small>Dashboard admin</small></div>
        </div>
        <nav className="adm-nav">
          {HALAMAN.map((h) => (
            <button key={h.id} className={hal === h.id ? 'on' : ''} onClick={() => setHal(h.id)}>
              <span aria-hidden="true">{h.ic}</span>{h.judul}
              {!!jumlah[h.id] && <span className="cnt">{jumlah[h.id]}</span>}
            </button>
          ))}
        </nav>
        {onGantiTema && (
          <button className="adm-tema" onClick={onGantiTema}>
            <span aria-hidden="true">{tema === 'malam' ? '☀️' : '🌙'}</span>
            {tema === 'malam' ? 'Mode siang' : 'Mode malam'}
            <small>{tema === 'malam' ? 'putih' : 'hitam'}</small>
          </button>
        )}
        {onKeluar && (
          <button className="adm-out" onClick={onKeluar}>
            <span aria-hidden="true">🚪</span> Keluar <small>admin</small>
          </button>
        )}
      </aside>

      <section className={`adm-main hal-${hal}`}>
        <div className="adm-top">
          {DI_LAINNYA.has(hal) && hal !== 'lain' && (
            <button className="link sm-show-inline" onClick={() => setHal('lain')}>‹ Lainnya</button>
          )}
          <h2>{info.judul}</h2>
          <span className="muted sm-hide">
            {tglPanjang()}{dimuat ? ` · diperbarui ${jamPendek(dimuat)}` : ''}
          </span>
          <button className="secondary kecil kanan" onClick={muatSemua}>🔄 <span className="sm-hide">Muat ulang</span></button>
        </div>
        {isi()}
      </section>

      <nav className="adm-tabs" aria-label="Menu admin">
        {TAB_HP.map((h) => {
          const aktif = h.id === 'lain' ? DI_LAINNYA.has(hal) : hal === h.id
          return (
            <button key={h.id} className={aktif ? 'on' : ''} onClick={() => setHal(h.id)}>
              <span className="ic" aria-hidden="true">{h.ic}</span>
              {h.tab}
              {!!jumlah[h.id] && <span className="dot">{jumlah[h.id]}</span>}
            </button>
          )
        })}
      </nav>
    </div>
  )
}
