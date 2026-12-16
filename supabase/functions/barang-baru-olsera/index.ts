// Barang baru untuk Olsera (halaman admin).
//
// Pembagian kerja: function ini cuma TUKANG ANGKUT -- membaca Master Pricelist + daftar
// SKU tabel products, dan menulis SKU yang sudah dihitung browser ke kolom SKU Master.
// Penentuan barang baru, nomor SKU, dan isi file impor ada di src/lib/barangBaru.js +
// src/lib/olseraFormat.js (diuji Vitest), supaya aturannya tidak punya kembaran ketiga.
// Karena browser yang menghitung, aksi 'tulis' memeriksa ulang semuanya di sini sebelum
// menulis: baris belum bergeser, SKU -G masih kosong, nomor SKU belum dipakai siapa pun.
//
// action 'baca'  -> { ok, rows, skuLain }
// action 'tulis' -> body { items: [{ baris, nama, sku: [G, 1, 2, 3] }] } -> { ok, ditulis }
// Kolom SKU tidak dipatok: dicari dari judul "SKU Grosir" di baris 2.
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const ADMIN_EMAIL = 'admin@tokokartini.app'
const TAB = 'Master Pricelist New'
const RANGE = `'${TAB}'!A1:AL`

// pemToDer + googleToken disalin apa adanya dari supabase/functions/sync-produk/index.ts.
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

const s = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim())

// Google kadang balas 503 untuk sheet yang sehat (tercatat Agustus) -- baca diulang.
// Tulis TIDAK diulang: batchUpdate ke rentang tetap memang aman diulang, tapi lebih
// jelas kalau admin yang menekan lagi sesudah melihat pesannya.
async function bacaMaster(gToken: string, sheetId: string): Promise<unknown[][]> {
  let akhir = ''
  for (let i = 0; i < 3; i++) {
    const r = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(RANGE)}?valueRenderOption=UNFORMATTED_VALUE`,
      { headers: { Authorization: `Bearer ${gToken}` } },
    )
    if (r.ok) return (await r.json()).values ?? []
    akhir = `sheets read: ${r.status} ${await r.text()}`
    if (![429, 500, 502, 503, 504].includes(r.status)) break
    await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)))
  }
  throw new Error(akhir)
}

async function skuProducts(db: ReturnType<typeof createClient>): Promise<string[]> {
  const semua: string[] = []
  for (let page = 0; page < 20; page++) {
    const { data, error } = await db.from('products')
      .select('sku').order('sku').range(page * 1000, page * 1000 + 999)
    if (error) throw new Error(error.message)
    semua.push(...data.map((p: { sku: string }) => p.sku))
    if (data.length < 1000) return semua
  }
  throw new Error('Terlalu banyak produk (>20000): daftar SKU kemungkinan terpotong')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const auth = req.headers.get('Authorization') ?? ''
    const userClient = createClient(
      Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: auth } } },
    )
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) return json({ ok: false, error: 'Unauthorized' }, 401)
    if (user.email !== ADMIN_EMAIL) return json({ ok: false, error: 'Forbidden' }, 403)

    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const sheetId = Deno.env.get('MASTER_SHEET_ID')!
    const gToken = await googleToken(Deno.env.get('GOOGLE_SA_EMAIL')!, Deno.env.get('GOOGLE_SA_KEY')!)
    const body = await req.json().catch(() => ({}))

    if (body.action === 'baca') {
      const [rows, skuLain] = await Promise.all([bacaMaster(gToken, sheetId), skuProducts(db)])
      return json({ ok: true, rows, skuLain })
    }

    if (body.action !== 'tulis') return json({ ok: false, error: 'action tidak dikenal' }, 400)

    const items = Array.isArray(body.items) ? body.items : []
    if (!items.length || items.length > 100) return json({ ok: false, error: 'Jumlah barang harus 1–100' }, 400)

    const [rows, skuLain] = await Promise.all([bacaMaster(gToken, sheetId), skuProducts(db)])
    // Semua awalan SKU (ABC-0001) yang sudah dipakai di Master atau tabel products.
    const dasarTerpakai = new Set<string>()
    const tandai = (sku: unknown) => {
      const m = /^([A-Z]{3}-\d{4})-/.exec(s(sku))
      if (m) dasarTerpakai.add(m[1])
    }
    // Kolom SKU dari judul "SKU Grosir" baris 2 (Des 2026 bergeser AC:AF -> AB:AE).
    const K = ((rows[1] ?? []) as unknown[]).findIndex((v) => s(v).toLowerCase() === 'sku grosir')
    if (K < 20) throw new Error('Judul "SKU Grosir" tidak ketemu di baris 2 Master')
    const huruf = (i: number) => { let h = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) h = String.fromCharCode(65 + ((n - 1) % 26)) + h; return h }
    rows.forEach((r, i) => { if (i >= 2) (r as unknown[]).slice(K, K + 4).forEach(tandai) })
    skuLain.forEach(tandai)

    const data: { range: string; values: string[][] }[] = []
    const dasarBatch = new Set<string>()
    for (const it of items) {
      const baris = Number(it?.baris)
      const nama = s(it?.nama)
      const sku: string[] = Array.isArray(it?.sku) ? it.sku.map(s) : []
      if (!Number.isInteger(baris) || baris < 3) return json({ ok: false, error: `Nomor baris tidak sah: ${it?.baris}` }, 400)
      const m = /^([A-Z]{3}-\d{4})-G$/.exec(sku[0] ?? '')
      if (!m || sku.length !== 4 || sku.some((v, j) => v !== `${m[1]}-${['G', '1', '2', '3'][j]}`)) {
        return json({ ok: false, error: `SKU baris ${baris} tidak sah` }, 400)
      }
      const now = (rows[baris - 1] ?? []) as unknown[]
      if (s(now[3]) !== nama) {
        return json({ ok: false, error: `Baris ${baris} berubah sejak dibaca (sekarang "${s(now[3])}") — tekan Refresh lalu ulangi.` }, 409)
      }
      if (s(now[K])) {
        return json({ ok: false, error: `Baris ${baris} (${nama}) sudah punya SKU ${s(now[K])} — tekan Refresh.` }, 409)
      }
      if (dasarTerpakai.has(m[1]) || dasarBatch.has(m[1])) {
        return json({ ok: false, error: `Nomor ${m[1]} sudah dipakai barang lain — tekan Refresh lalu ulangi.` }, 409)
      }
      dasarBatch.add(m[1])
      // Kolom -1/-2/-3 yang sudah terisi (kadang barcode) tidak ditimpa, sama seperti .bat.
      const isi = sku.map((v, j) => (s(now[K + j]) ? s(now[K + j]) : v))
      data.push({ range: `'${TAB}'!${huruf(K)}${baris}:${huruf(K + 3)}${baris}`, values: [isi] })
    }

    const w = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values:batchUpdate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${gToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ valueInputOption: 'RAW', data }),
    })
    if (!w.ok) throw new Error(`sheets write: ${w.status} ${await w.text()}`)
    return json({ ok: true, ditulis: data.length })
  } catch (e) {
    console.error(e)
    return json({ ok: false, error: String(e) })
  }
})
