import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const ADMIN_EMAIL = 'admin@tokokartini.app'
const TAB = 'Master Pricelist New'

// pemToDer + googleToken disalin apa adanya dari supabase/functions/upload-rak/index.ts:8-38.
function pemToDer(pem: string): Uint8Array {
  const b64 = pem.replace(/-----[^-]+-----/g, '').replace(/\\n/g, '').replace(/\s/g, '')
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

async function googleToken(email: string, key: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const enc = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({
    iss: email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8', pemToDer(key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'],
  )
  const sig = new Uint8Array(
    await crypto.subtle.sign('RSASSA-PKCS1-v1_5', cryptoKey, new TextEncoder().encode(unsigned)),
  )
  const jwt = `${unsigned}.${btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
  })
  if (!r.ok) throw new Error(`google token: ${r.status}`)
  return (await r.json()).access_token
}

// Parsing Master Pricelist -> daftar produk.
// KEMBARAN: src/lib/parseMaster.js memuat fungsi murni yang sama, diuji dengan
// Vitest di src/lib/parseMaster.test.js (Edge Function ini tidak bisa
// mengimpor dari src/). Ubah keduanya bersamaan.

// (geser dari kolom 'SKU Grosir', kolom satuan, kolom isi) — isi null = grosir (isi 1).
// Kolom SKU dicari dari judulnya di baris 2, bukan dipatok: Des 2026 satu kolom profit
// dihapus dan SKU bergeser AC:AF -> AB:AE, sync lama diam-diam membaca SKU -1 sebagai grosir.
const UNIT_SLOTS: [number, number, number | null][] = [[0, 6, null], [1, 8, 7], [2, 10, 9], [3, 12, 11]]

function parseIsi(raw: unknown): number | null {
  const s = String(raw ?? '').trim()
  if (!s || s === '-') return null
  const cleaned = s.replace(/\./g, '').replace(',', '.')
  // Python's float("") raises ValueError -> None; JS's Number("") is 0 (finite),
  // so an all-dot input like "." (thousands-sep stripped to "") must be rejected
  // explicitly or it would wrongly parse as 0 instead of null.
  if (!cleaned) return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

function parseMaster(rows: string[][]): { products: Record<string, unknown>[]; skipped: number; dupes: number } {
  const products: Record<string, unknown>[] = []
  const seen = new Set<string>()
  let skipped = 0
  let dupes = 0
  const skuCol = (rows[1] ?? []).findIndex((v) => String(v ?? '').trim().toLowerCase() === 'sku grosir')
  if (skuCol < 20) throw new Error('Judul "SKU Grosir" tidak ketemu di baris 2 Master Pricelist — susunan kolom berubah?')
  for (const raw of rows.slice(2)) {
    const row = [...raw]
    // Mirrors scripts/sync_products.py:34 (`row = list(raw) + [""] * (32 - len(raw))`),
    // where the padding is load-bearing: Python raises IndexError on a short list.
    // In JS every field read below goes through `row[i] ?? ''`, so an out-of-bounds
    // read already returns '' and this loop is defensive-only (dead for behavior)
    // here. Keep it anyway so this stays a faithful mirror of the Python authority.
    while (row.length < skuCol + 4) row.push('')
    const name = String(row[3] ?? '').trim()
    if (!name || String(row[0] ?? '').trim().startsWith('===')) continue
    const units: { sku: string; satuan: string; isi: number | null; order: number }[] = []
    UNIT_SLOTS.forEach(([skuI, satI, isiI], order) => {
      const sku = String(row[skuCol + skuI] ?? '').trim()
      if (!sku) return
      const satuan = String(row[satI] ?? '').trim()
      if (!satuan) { skipped++; return }
      const isi = isiI === null ? 1 : parseIsi(row[isiI])
      units.push({ sku, satuan, isi, order })
    })
    if (!units.length) continue
    // filter(Boolean) mirrors scripts/sync_products.py:51's `if u["isi"]` truthy
    // filter. It is provably unobservable in this algorithm: a null isi only
    // appears when broken=true (every mult below gets forced to 1, so base is
    // never used), and 0 can only win Math.max when every isi in the row is 0 --
    // in which case every unit takes the `!u.isi` branch anyway, again bypassing
    // base. Kept for exact fidelity with the Python reference, not because
    // removing it would change any output.
    const isis = units.map((u) => u.isi).filter(Boolean) as number[]
    const base = isis.length ? Math.max(...isis) : 1
    const broken = units.some((u) => u.isi === null)
    for (const u of units) {
      if (seen.has(u.sku)) { dupes++; continue }
      seen.add(u.sku)
      const mult = broken || !u.isi ? 1 : base / u.isi
      products.push({
        sku: u.sku,
        product_name: name,
        variant: u.satuan,
        // Half-up vs Python round()'s half-to-even: of all integer base/isi pairs up
        // to 1000, 1.096 disagree by 1 unit in the 4th decimal (e.g. 33/32 -> Python
        // 1.0312, JS 1.0313; isi is always a multiple of 32 in those cases). Known,
        // accepted +/-0.0001 divergence from scripts/sync_products.py -- not a bug.
        mult: Math.round(mult * 10000) / 10000,
        unit_order: u.order,
        category: String(row[0] ?? '').trim(),
        brand: String(row[2] ?? '').trim(),
        active: true,
      })
    }
  }
  return { products, skipped, dupes }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  // 'tidak dikenal' (bukan '') supaya crash SEBELUM autentikasi (env var hilang,
  // createClient lempar, dst) tetap kebaca di sync_runs -- bukan hilang tanpa jejak.
  let source = 'tidak dikenal'
  // Dideklarasikan di luar try supaya blok catch bisa mencatat ke sync_runs,
  // tapi DIBUAT di dalam try (bukan sebelum try) supaya env var yang hilang
  // ikut lempar ke catch (CORS + JSON + log), bukan 500 mentah tanpa CORS.
  let admin: ReturnType<typeof createClient> | undefined

  try {
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    admin = createClient(Deno.env.get('SUPABASE_URL')!, service)
    // Alias non-undefined: hindari mengandalkan TS control-flow narrowing di
    // seluruh try block (tidak bisa dicek dengan `deno check` di lingkungan ini).
    const db = admin

    // --- autentikasi dua jalur ---
    const auth = req.headers.get('Authorization') ?? ''
    const token = auth.replace(/^Bearer\s+/i, '')
    if (token && token === service) {
      source = 'jadwal'
    } else {
      const userClient = createClient(
        Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
        { global: { headers: { Authorization: auth } } },
      )
      const { data: { user } } = await userClient.auth.getUser()
      if (!user) return json({ ok: false, error: 'Unauthorized' }, 401)
      if (user.email !== ADMIN_EMAIL) return json({ ok: false, error: 'Forbidden' }, 403)
      source = 'manual'
    }

    // --- baca Master Pricelist ---
    const gToken = await googleToken(Deno.env.get('GOOGLE_SA_EMAIL')!, Deno.env.get('GOOGLE_SA_KEY')!)
    const sheetId = Deno.env.get('MASTER_SHEET_ID')!
    const r = await fetch(
      // Single-quote the tab title in the A1 range per Google's recommendation
      // for sheet titles containing spaces.
      `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(`'${TAB}'`)}`,
      { headers: { Authorization: `Bearer ${gToken}` } },
    )
    if (!r.ok) throw new Error(`sheets read: ${r.status} ${await r.text()}`)
    const rows: string[][] = (await r.json()).values ?? []

    const { products, skipped } = parseMaster(rows)

    // --- SKU yang sudah ada, untuk hitung "baru" dan menentukan yang dinonaktifkan ---
    // .order('sku') wajib: LIMIT/OFFSET tanpa urutan tetap bisa melompati atau
    // mengulang baris kalau ada tulisan lain di antara pengambilan halaman (tombol
    // manual dan jadwal malam bisa tumpang tindih) — SKU aktif yang terlompati
    // tidak akan pernah dinonaktifkan dan salah dihitung sebagai "added".
    const existing: { sku: string; active: boolean }[] = []
    let habisTerbaca = false
    for (let page = 0; page < 20; page++) {
      const { data, error } = await db.from('products')
        .select('sku, active').order('sku').range(page * 1000, page * 1000 + 999)
      if (error) throw new Error(error.message)
      existing.push(...data)
      if (data.length < 1000) { habisTerbaca = true; break }
    }
    // Kalau 20 halaman penuh habis tanpa pernah menemukan halaman terakhir yang
    // kurang dari 1000 baris, daftar SKU yang ada kemungkinan terpotong diam-diam
    // — lebih baik gagal jelas daripada under-deactivate tanpa sinyal.
    if (!habisTerbaca) throw new Error('Terlalu banyak produk (>20000): halaman SKU kemungkinan terpotong')
    const adaSku = new Set(existing.map((p) => p.sku))
    const aktifSekarang = existing.filter((p) => p.active).length

    // --- pengaman: jangan pernah menonaktifkan massal karena pembacaan gagal ---
    if (aktifSekarang > 0 && products.length < aktifSekarang / 2) {
      const error = `Dibatalkan: sheet hanya menghasilkan ${products.length} produk, sedangkan sekarang ada ${aktifSekarang} produk aktif. Cek Master Pricelist.`
      await db.from('sync_runs').insert({ source, ok: false, total: products.length, skipped, error })
      return json({ ok: false, error })
    }

    const added = products.filter((p) => !adaSku.has(p.sku as string)).length

    // --- upsert bertahap ---
    for (let i = 0; i < products.length; i += 500) {
      const { error } = await db.from('products')
        .upsert(products.slice(i, i + 500), { onConflict: 'sku' })
      if (error) throw new Error(error.message)
    }

    // --- nonaktifkan SKU aktif yang hilang dari sheet ---
    const diSheet = new Set(products.map((p) => p.sku as string))
    const hilang = existing.filter((p) => p.active && !diSheet.has(p.sku)).map((p) => p.sku)

    // --- pengaman kedua: penonaktifan massal karena sheet berubah manusia ---
    // Guard di atas (products.length < aktifSekarang / 2) menyasar sheet yang gagal
    // terbaca separuh -- kegagalan yang realistis hampir tidak pernah terjadi karena
    // values.get sekali panggil (baik mengembalikan seluruh range atau error). Yang
    // realistis: pemilik lagi mengedit Master Pricelist, hapus satu blok kategori,
    // atau sortir ulang baris, sehingga sheet "berhasil" terbaca tapi kekurangan
    // ratusan SKU. Guard di atas tidak menangkap ini. Asimetri jadwal vs manual:
    // jadwal jalan jam 3 pagi tanpa yang menunggui -- kalau nonaktif massal salah,
    // tidak ada yang menyadari sampai besok siang, jadi batalkan langkah ini demi
    // aman. manual ditekan oleh admin yang melihat hasilnya langsung di layar, jadi
    // biarkan jalan seperti biasa (respons sudah melaporkan `deactivated`). Upsert di
    // atas SUDAH jalan di kedua jalur dan sengaja TIDAK di-rollback -- menambah/
    // memperbarui produk itu tidak berbahaya, cuma nonaktif massal yang berisiko.
    if (aktifSekarang > 0 && hilang.length > aktifSekarang * 0.1 && source === 'jadwal') {
      const error = `Dibatalkan: ${hilang.length} produk akan dinonaktifkan (lebih dari 10% dari ${aktifSekarang} aktif). Jalankan Sync produk dari halaman admin kalau memang disengaja.`
      await db.from('sync_runs').insert({ source, ok: false, total: products.length, added, skipped, error })
      return json({ ok: false, error })
    }

    for (let i = 0; i < hilang.length; i += 100) {
      const { error } = await db.from('products')
        .update({ active: false }).in('sku', hilang.slice(i, i + 100))
      if (error) throw new Error(error.message)
    }

    await db.from('sync_runs').insert({
      source, ok: true, total: products.length, added, deactivated: hilang.length, skipped,
    })
    return json({ ok: true, total: products.length, added, deactivated: hilang.length, skipped })
  } catch (e) {
    const pesan = String(e)
    console.error(e)
    // Penolakan 401/403 biasa `return` langsung di atas (bukan `throw`), jadi tidak
    // pernah masuk sini -- sengaja tidak dicatat supaya sync_runs tidak kebanjiran.
    // Tanpa `admin` (createClient sendiri yang gagal) tidak ada cara menulis baris,
    // jadi itu tetap syarat di sini.
    if (admin) await admin.from('sync_runs').insert({ source, ok: false, error: pesan })
    return json({ ok: false, error: pesan })
  }
})
