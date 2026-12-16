import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { cariBarangBaru, cariUlang, ringkasVarian, tabelImpor, csvOlsera, csvProdukOlsera, namaBerkas } from '../lib/barangBaru'

// Kartu admin "Barang baru Olsera": pengganti Buat Impor Olsera.bat di laptop.
// Barang baru = baris Master Pricelist New yang SKU -G (kolom AC) masih kosong.
// Alurnya dua langkah dan sengaja tidak bisa sekali tekan: Refresh menampilkan apa yang
// AKAN dibuat (SKU + varian + harga), baru tombol kedua menulis SKU ke Master. Menulis
// SKU tidak bisa dibatalkan dari sini -- barisnya langsung dianggap "sudah ber-SKU".

const rp = (n) => Number(n || 0).toLocaleString('id-ID')

const tanggalWib = () =>
  new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }) // yyyy-mm-dd

function unduh(isi, nama, type) {
  const url = URL.createObjectURL(new Blob([isi], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = nama
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

// invoke() menaruh balasan non-2xx (400/409 dari function) di error.context, bukan di data.
async function panggil(body) {
  const { data, error } = await supabase.functions.invoke('barang-baru-olsera', { body })
  if (!error && data?.ok) return { data }
  let pesan = data?.error
  if (!pesan && error?.context?.json) pesan = (await error.context.json().catch(() => null))?.error
  return { pesan: pesan || '' }
}

export default function BarangBaruOlsera() {
  const [hasil, setHasil] = useState(null) // { siap, gagal, dilewati, waktu }
  const [pilih, setPilih] = useState(new Set())
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [berkas, setBerkas] = useState(null) // file impor batch terakhir
  const [kataUlang, setKataUlang] = useState('')

  function susunBerkas(barang) {
    const { produk, resep } = tabelImpor(barang)
    const nama = namaBerkas(barang, tanggalWib())
    return {
      produk: { isi: csvProdukOlsera(produk), nama: nama.produk },
      resep: { isi: csvOlsera(resep), nama: nama.resep },
      daftar: barang.map((x) => `${x.nama} (${x.sku[0]})`),
    }
  }

  // Barang yang sudah ber-SKU: baca Master, susun file lagi, TIDAK menulis apa pun.
  async function unduhUlang() {
    setBusy('ulang')
    setMsg('')
    setBerkas(null)
    try {
      const { data, pesan } = await panggil({ action: 'baca' })
      if (!data) { setMsg(`err:${pesan || 'Gagal membaca Master — coba lagi'}`); return }
      const h = cariUlang(data.rows, kataUlang)
      const catatan = [
        ...h.gagal.map((x) => `${x.nama} (baris ${x.baris}): ${x.alasan}`),
        ...(h.lebih ? [`${h.lebih} barang lain cocok tapi tidak diambil (maks 20) — ketik lebih spesifik`] : []),
      ]
      if (!h.siap.length) {
        setMsg(`err:${catatan.join(' · ') || `Tidak ada barang ber-SKU yang cocok dengan "${kataUlang}"`}`)
        return
      }
      setBerkas(susunBerkas(h.siap))
      setMsg(`ok:File dibuat ulang untuk ${h.siap.length} barang (Master tidak diubah). Unduh dua file CSV di bawah.` +
        (catatan.length ? ` Catatan: ${catatan.join(' · ')}` : ''))
    } catch (e) {
      setMsg(`err:${e.message || 'Gagal membuat file'}`)
    } finally {
      setBusy('')
    }
  }

  async function refresh() {
    setBusy('baca')
    setMsg('')
    try {
      const { data, pesan } = await panggil({ action: 'baca' })
      if (!data) { setMsg(`err:${pesan || 'Gagal membaca Master — coba lagi'}`); return }
      const h = cariBarangBaru(data.rows, data.skuLain)
      setHasil({ ...h, waktu: new Date() })
      setPilih(new Set(h.siap.map((x) => x.baris)))
    } catch (e) {
      setMsg(`err:${e.message || 'Gagal membaca Master'}`)
    } finally {
      setBusy('')
    }
  }

  function toggle(baris) {
    setPilih((lama) => {
      const baru = new Set(lama)
      if (baru.has(baris)) baru.delete(baris)
      else baru.add(baris)
      return baru
    })
  }

  async function buat() {
    const barang = hasil.siap.filter((x) => pilih.has(x.baris))
    if (!barang.length) return
    if (!window.confirm(
      `Isi SKU di Master untuk ${barang.length} barang?\n\n` +
        barang.map((x) => `• ${x.nama} = ${x.sku[0]}`).join('\n') +
        '\n\nSesudah ini barangnya dianggap sudah ber-SKU dan tidak muncul lagi di daftar.',
    )) return

    // File disusun DULU (di HP/laptop), baru SKU ditulis -- supaya kalau penyusunan
    // gagal, Master belum tersentuh.
    const fileBaru = susunBerkas(barang)

    setBusy('tulis')
    setMsg('')
    try {
      const { data, pesan } = await panggil({
        action: 'tulis',
        items: barang.map((x) => ({ baris: x.baris, nama: x.nama, sku: x.sku })),
      })
      if (!data) { setMsg(`err:${pesan || 'Gagal menulis SKU — coba lagi'}`); return }
      setBerkas(fileBaru)
      setHasil(null)
      setMsg(`ok:SKU tertulis di Master untuk ${data.ditulis} barang. Unduh dua file di bawah, lalu impor ke Olsera: file Produk dulu, baru file Bahan Resep.`)
    } catch (e) {
      setMsg(`err:${e.message || 'Gagal menulis SKU'}`)
    } finally {
      setBusy('')
    }
  }

  const jumlahPilih = hasil ? hasil.siap.filter((x) => pilih.has(x.baris)).length : 0

  return (
    <div className="card">
      <p className="section-title">
        <span>Barang baru Olsera</span>
        <span className="spacer" />
        <button className="secondary" disabled={!!busy} onClick={refresh}>
          {busy === 'baca' ? 'Membaca…' : '🔄 Refresh'}
        </button>
      </p>
      <p className="muted" style={{ marginBottom: 12 }}>
        Ketik barang baru di Master Pricelist New dengan kolom SKU dikosongkan, lalu tekan
        Refresh. Barang yang siap dibuatkan SKU dan file impor Olsera muncul di sini.
      </p>

      <div className="bb-ulang">
        <input
          type="text"
          placeholder="Unduh ulang: nama / SKU / no. baris barang ber-SKU"
          value={kataUlang}
          disabled={!!busy}
          onChange={(e) => setKataUlang(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && kataUlang.trim()) unduhUlang() }}
        />
        <button className="secondary" disabled={!!busy || !kataUlang.trim()} onClick={unduhUlang}>
          {busy === 'ulang' ? 'Membuat…' : '📄 Buat CSV'}
        </button>
      </div>

      {msg && <p className={msg.startsWith('ok:') ? 'ok' : 'error'}>{msg.slice(msg.indexOf(':') + 1)}</p>}

      {berkas && (
        <div style={{ marginBottom: 14 }}>
          <p className="muted" style={{ marginBottom: 8 }}>{berkas.daftar.join(' · ')}</p>
          <div className="bb-unduh">
            <button
              className="secondary"
              onClick={() => unduh(berkas.produk.isi, berkas.produk.nama, 'text/csv;charset=utf-8')}
            >
              ⬇️ 1. File Produk (.csv)
            </button>
            <button
              className="secondary"
              onClick={() => unduh(berkas.resep.isi, berkas.resep.nama, 'text/csv;charset=utf-8')}
            >
              ⬇️ 2. File Bahan Resep (.csv)
            </button>
          </div>
        </div>
      )}

      {hasil && (
        <>
          <p className="muted" style={{ marginBottom: 8 }}>
            Dibaca {hasil.waktu.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
          </p>

          {hasil.siap.length === 0 && hasil.gagal.length === 0 && (
            <p className="ok">Tidak ada barang baru — semua baris Master sudah ber-SKU.</p>
          )}

          {hasil.siap.length > 0 && (
            <>
              <p className="section-title" style={{ marginTop: 6 }}>Siap dibuat ({hasil.siap.length})</p>
              {hasil.siap.map((x) => (
                <label className="bb-item" key={x.baris}>
                  <input
                    type="checkbox"
                    checked={pilih.has(x.baris)}
                    disabled={!!busy}
                    onChange={() => toggle(x.baris)}
                  />
                  <span className="bb-isi">
                    <span className="bb-nama">{x.nama}</span>
                    <span className="muted">
                      baris {x.baris} · {x.kategori} · <b>{x.sku[0]}</b>
                    </span>
                    {ringkasVarian(x.h).map((v) => (
                      <span className="muted" key={v.sku}>
                        {v.nama} = Rp {rp(v.harga)} <span style={{ opacity: 0.7 }}>[{v.sku}]</span>
                      </span>
                    ))}
                    {x.h.peringatan.map((p) => (
                      <span className="bb-warn" key={p}>⚠️ {p}</span>
                    ))}
                  </span>
                </label>
              ))}
              <button
                className="primary"
                style={{ marginTop: 12 }}
                disabled={!!busy || jumlahPilih === 0}
                onClick={buat}
              >
                {busy === 'tulis' ? 'Menulis SKU…' : `Isi SKU + buat file impor (${jumlahPilih} barang)`}
              </button>
            </>
          )}

          {hasil.gagal.length > 0 && (
            <>
              <p className="section-title" style={{ marginTop: 18 }}>
                Perlu dibetulkan di Master ({hasil.gagal.length})
              </p>
              {hasil.gagal.map((x) => (
                <div className="data-row" key={x.baris}>
                  <span className="k">{x.nama}</span>
                  <span className="v">baris {x.baris}</span>
                  <span className="bb-warn" style={{ width: '100%' }}>{x.alasan}</span>
                </div>
              ))}
            </>
          )}

          {hasil.dilewati.length > 0 && (
            <p className="muted" style={{ marginTop: 14, marginBottom: 0 }}>
              Sengaja dilewati (tanpa SKU tapi tidak dimasukkan ke Olsera):{' '}
              {hasil.dilewati.map((x) => x.nama).join(', ')}
            </p>
          )}
        </>
      )}
    </div>
  )
}
