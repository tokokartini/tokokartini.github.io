import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'
import { bacaTema, terapkanTema } from './lib/tema'

// Sebelum render pertama, supaya tidak berkedip putih saat dibuka malam hari.
terapkanTema(bacaTema())

ReactDOM.createRoot(document.getElementById('root')).render(<App />)
