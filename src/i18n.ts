import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import si from './si.json'
import ta from './ta.json'
i18n
  .use(initReactI18next)
  .init({
    lng: localStorage.getItem('language') || 'en',
    fallbackLng: 'en',
    resources: { en: { translation: {} }, si: { translation: si }, ta: { translation: ta } },
    keySeparator: false,
    interpolation: { escapeValue: false },
  })
i18n.on('languageChanged', (lang) => {
  document.documentElement.lang = lang
  localStorage.setItem('language', lang)
})
document.documentElement.lang = i18n.language
export const t = (s: string) => i18n.t(s)
