// KEMBARAN: salinan APA ADANYA dari Kerja\Olsera\_script\olsera_format.mjs di laptop
// (dipakai Buat Impor Olsera.bat). Ubah keduanya bersamaan -- kalau beda, file impor
// dari web dan dari .bat ikut beda. olseraFormat.test.js mengunci beberapa contoh.
// Aturan format impor Olsera dari 1 baris Master Pricelist New.
// Ditiru dari tab `template baru (auto)` + `Bahan Resep (auto)` (generator Linux lama).

export const HEADER_PRODUK = "name|alternative_name|classification_id|category|variant_column_labels|variant_names|alternative_variant_name|variant_view_order|collections|brand|condition_id|uom|sku|barcode|serial_nos|description|buy_price|sell_price|pos_sell_price|market_price|wholesale_group|wholesale_price|pos_sell_price_dynamic|track_inventory|stock_qty|low_stock_alert|is_out_stock|weight_kg|loyalty_points|comission|published|hidden_in_pos|qty_fast_moving|expired_date|rack|uom_name|uom_converter|uom_buy_price|uom_sell_price|uom_sell_price_pos|is_always_available|non_taxable|customer_comission|is_customer_comission_percentage|non_service_charge".split("|");
export const HEADER_RESEP = ["to_all_store_id", "to_store_url_id", "product_name", "product_variant_name", "material_product_name", "material_variant_name", "qty", "uom", "uom_conversion"];

// Olsera menolak nama satuan > 5 huruf.
const SINGKAT = { renceng: "Rcg", karung: "Krg", toples: "Tpls", cincin: "Ccn", kaleng: "Klg", sachet: "Scht", jerigen: "Jrgn", karton: "Krtn", lusin: "Lsn", bungkus: "Bks" };

const kosong = (v) => v === undefined || v === null || String(v).trim() === "";

// Angka dari sel Master: number apa adanya; teks "4.000" = 4000, "6,6" = 6.6
export function angka(v) {
  if (kosong(v)) return null;
  if (typeof v === "number") return v;
  let s = String(v).trim().replace(/^Rp\s*/i, "");
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function satuanPendek(nama) {
  let s = String(nama).split("(")[0].trim();
  if (SINGKAT[s.toLowerCase()]) s = SINGKAT[s.toLowerCase()];
  if (s.length > 5) s = s.replace(/\s+/g, "");
  return s;
}

const r2 = (x) => Math.round(x * 100) / 100;
export function uang(x) {
  const v = r2(x);
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

// Hasil: { stok:[45], varian:[[45]...], resep:[[9]...], peringatan:[] } atau { error }
export function bentuk(row) {
  const g = (i) => (row[i] === undefined ? "" : row[i]);
  const nama = String(g(3)).trim();
  const kategori = String(g(0)).trim();
  const F = angka(g(5));
  // SKU varian diturunkan dari SKU -G (kolom -1/-2/-3 kadang diisi barcode)
  const skuG = String(g(28)).trim();
  const skuDasar = skuG.replace(/-G$/i, "");
  const peringatan = [];
  if (!nama) return { error: "nama kosong" };
  if (F === null || Number.isNaN(F) || F <= 0) return { error: "HPP Grosir (F) kosong/bukan angka" };

  const L = angka(g(11));
  const M = String(g(12)).trim();
  if (L === null || Number.isNaN(L) || L <= 0 || !M) return { error: "isi/satuan terkecil (L/M) kosong" };

  const harga = { G: angka(g(16)), H: angka(g(17)), J: angka(g(18)), L: angka(g(19)) };
  for (const [k, v] of Object.entries(harga)) if (Number.isNaN(v)) return { error: `harga jual tier ${k} bukan angka` };

  // Tingkat satuan: conv = berapa satuan terkecil dalam 1 tingkat
  const tingkat = [];
  const Gn = String(g(6)).trim();
  if (L === 1) {
    // Grosir = satuan terkecil -> 1 tingkat saja
    if (!kosong(g(9)) || !kosong(g(7))) return { error: "isi terkecil 1 tapi ada tier H/J — cek manual" };
    if (!Gn || satuanPendek(Gn) === satuanPendek(M)) {
      tingkat.push(Gn ? { kode: "G", nama: Gn, conv: 1, harga: harga.G ?? harga.L, dasar: true } : { kode: "3", nama: M, conv: 1, harga: harga.L, dasar: true });
    } else if (harga.G !== null) {
      // grosir & eceran isinya sama (1): cukup 1 varian grosir
      tingkat.push({ kode: "G", nama: Gn, conv: 1, harga: harga.G, dasar: true });
      if (harga.L !== null && harga.L !== harga.G) peringatan.push(`harga ${M} (${harga.L}) diabaikan, isi sama dengan ${Gn}`);
    } else {
      tingkat.push({ kode: "G", nama: Gn, conv: 1, harga: null });
      tingkat.push({ kode: "3", nama: M, conv: 1, harga: harga.L, dasar: true });
    }
  } else {
    tingkat.push({ kode: "3", nama: M, conv: 1, harga: harga.L, dasar: true });
    const J = angka(g(9)), K = String(g(10)).trim();
    if (J !== null && K) {
      if (Number.isNaN(J) || J <= 0) return { error: "isi tier J bukan angka" };
      tingkat.push({ kode: "2", nama: K, conv: L / J, harga: harga.J });
    }
    const H = angka(g(7)), I = String(g(8)).trim();
    if (H !== null && I) {
      if (Number.isNaN(H) || H <= 0) return { error: "isi tier H bukan angka" };
      tingkat.push({ kode: "1", nama: I, conv: L / H, harga: harga.H });
    }
    if (Gn) tingkat.push({ kode: "G", nama: Gn, conv: L, harga: harga.G });
    // Kresek: stok dipegang per Pack, tapi bisa dijual eceran per Pcs (harga HJ1)
    if (/^kresek$/i.test(kategori) && kosong(g(7))) {
      const n = /\((\d+)\s*pcs\)/i.exec(M);
      tingkat.push({ kode: "1", nama: "Pcs", conv: n ? 1 / Number(n[1]) : 0.01, harga: harga.H });
    }
  }
  tingkat.sort((a, b) => a.conv - b.conv);
  if (!skuDasar || skuDasar === skuG) return { error: "SKU -G (kolom AC) kosong/tidak berakhiran -G" };
  for (const t of tingkat) {
    if (Math.abs(t.conv - Math.round(t.conv)) > 1e-9 && t.conv > 1) peringatan.push(`isi ${t.nama} tidak bulat (${t.conv})`);
    t.pendek = satuanPendek(t.nama);
    if (t.pendek.length > 5) return { error: `nama satuan "${t.pendek}" lebih dari 5 huruf (Olsera menolak) — singkat di Master` };
  }
  const pendekDobel = new Set(tingkat.map((t) => t.pendek));
  if (pendekDobel.size !== tingkat.length) return { error: "dua tingkat satuan bernama sama — cek manual" };

  const varian = tingkat.filter((t) => t.harga !== null && t.harga !== undefined);
  if (!varian.length) return { error: "tidak ada harga jual" };
  for (const v of varian) v.sku = `${skuDasar}-${v.kode}`;

  const dasar = tingkat.find((t) => t.dasar);
  const hppDasar = F / L;
  const ub = tingkat.map((t) => (Math.abs(t.conv - L) < 1e-9 ? uang(F) : uang(hppDasar * t.conv)));
  const nol = tingkat.map(() => "0.00").join("#");

  const stok = Array(45).fill("");
  Object.assign(stok, {
    0: `STOK ${nama}`, 2: "9901", 3: `STOK ${kategori}`, 11: dasar.pendek, 16: uang(hppDasar),
    17: "0", 18: "0", 19: "0", 23: "1", 24: "0", 25: "0", 26: "0", 27: "0", 28: "0", 30: "0", 31: "1", 32: "0",
    35: tingkat.map((t) => t.pendek).join("#"), 36: tingkat.map((t) => t.conv.toFixed(6)).join("#"),
    37: ub.join("#"), 38: nol, 39: nol, 41: "No", 44: "No",
  });

  const barisVarian = varian.map((v, i) => {
    const r = Array(45).fill("");
    Object.assign(r, {
      0: nama, 2: "9901", 3: kategori, 4: "varian", 5: v.nama, 7: String(i + 1), 8: String(g(1)).trim(), 9: String(g(2)).trim(),
      12: v.sku, 16: "0", 17: uang(v.harga), 18: uang(v.harga), 19: "0", 23: "0", 24: "0", 26: "0", 30: "1", 31: "0", 41: "No", 44: "No",
    });
    return r;
  });

  const resep = varian.map((v) => ["", "", nama, v.nama, `STOK ${nama}`, "", String(+v.conv.toFixed(6)), dasar.pendek, "1"]);
  return { stok, varian: barisVarian, resep, peringatan };
}
