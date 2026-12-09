import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { setLanguage } from '@shared/i18n'
import './styles/theme.css'
import './styles/app.css'
import './styles/v11.css'
import './styles/v14.css'
import './styles/v142.css'
import './styles/v143.css'
import './styles/v144.css'
import './styles/ai.css'

void window.conteam.app.language().then(setLanguage).catch(() => setLanguage('zh-CN')).finally(() => {
  createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode><App /></React.StrictMode>
  )
})
