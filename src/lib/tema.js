// Mode siang/malam (16 Des 2026). Pilihan disimpan per perangkat; selama belum pernah
// memilih, tema ikut setelan HP/laptop (prefers-color-scheme) -- CSS yang mengurusnya,
// jadi atribut data-tema cuma dipasang kalau pengguna benar-benar memilih.
import { useEffect, useState } from 'react'

const KUNCI = 'so-tema-v1'
const SAH = new Set(['siang', 'malam'])

export function bacaTema() {
  try {
    const t = localStorage.getItem(KUNCI)
    return SAH.has(t) ? t : null
  } catch {
    return null
  }
}

const temaSistem = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'malam' : 'siang'

export function temaAktif() {
  return bacaTema() || temaSistem()
}

export function terapkanTema(t) {
  const el = document.documentElement
  if (SAH.has(t)) el.dataset.tema = t
  else delete el.dataset.tema
}

export function simpanTema(t) {
  try { localStorage.setItem(KUNCI, t) } catch { /* penuh/diblokir: tetap berlaku sampai tutup */ }
  terapkanTema(t)
}

// Hook untuk tombol: [tema, ganti]. Ikut berubah kalau setelan HP berubah selama
// pengguna belum pernah memilih sendiri.
export function useTema() {
  const [tema, setTema] = useState(temaAktif)
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mq) return undefined
    const ubah = () => { if (!bacaTema()) setTema(temaSistem()) }
    mq.addEventListener?.('change', ubah)
    return () => mq.removeEventListener?.('change', ubah)
  }, [])
  const ganti = () => {
    const baru = tema === 'malam' ? 'siang' : 'malam'
    simpanTema(baru)
    setTema(baru)
  }
  return [tema, ganti]
}
