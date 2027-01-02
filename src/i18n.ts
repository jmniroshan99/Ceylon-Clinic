import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import type { BackendModule } from 'i18next'
const languages: BackendModule = {
  type: 'backend',
  init() {},
  read(language, _, done) {
    if (language !== 'si' && language !== 'ta') {
      done(null, {})
      return
    }
    const bundle = language === 'si' ? import('./si.json') : import('./ta.json')
    bundle.then(
      (m) => done(null, m.default),
      (error) => done(error, false),
    )
  },
}
i18n
  .use(languages)
  .use(initReactI18next)
  .init({
    lng: localStorage.getItem('language') || 'en',
    fallbackLng: 'en',
    partialBundledLanguages: true,
    resources: { en: { translation: {} } },
    keySeparator: false,
    interpolation: { escapeValue: false },
  })
i18n.on('languageChanged', (lang) => {
  document.documentElement.lang = lang
  localStorage.setItem('language', lang)
})
document.documentElement.lang = i18n.language || 'en'
export const t = (s: string) => i18n.t(s)
