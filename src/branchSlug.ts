// Keep the original branch name intact. Only the URL needs a Latin spelling.
const letters: Record<string, string> = {
  අ: 'a',
  ආ: 'aa',
  ඇ: 'ae',
  ඈ: 'aae',
  ඉ: 'i',
  ඊ: 'ii',
  උ: 'u',
  ඌ: 'uu',
  ඍ: 'ri',
  එ: 'e',
  ඒ: 'ee',
  ඓ: 'ai',
  ඔ: 'o',
  ඕ: 'oo',
  ඖ: 'au',
  'ං': 'n',
  'ඃ': 'h',
  அ: 'a',
  ஆ: 'aa',
  இ: 'i',
  ஈ: 'ii',
  உ: 'u',
  ஊ: 'uu',
  எ: 'e',
  ஏ: 'ee',
  ஐ: 'ai',
  ஒ: 'o',
  ஓ: 'oo',
  ஔ: 'au',
}
const consonants: Record<string, string> = {
  ක: 'k',
  ඛ: 'kh',
  ග: 'g',
  ඝ: 'gh',
  ඞ: 'ng',
  ඟ: 'ng',
  ච: 'ch',
  ඡ: 'ch',
  ජ: 'j',
  ඣ: 'jh',
  ඤ: 'ny',
  ඥ: 'gn',
  ඦ: 'nj',
  ට: 't',
  ඨ: 'th',
  ඩ: 'd',
  ඪ: 'dh',
  ණ: 'n',
  ඬ: 'nd',
  ත: 'th',
  ථ: 'th',
  ද: 'd',
  ධ: 'dh',
  න: 'n',
  ඳ: 'nd',
  ප: 'p',
  ඵ: 'ph',
  බ: 'b',
  භ: 'bh',
  ම: 'm',
  ඹ: 'mb',
  ය: 'y',
  ර: 'r',
  ල: 'l',
  ව: 'w',
  ශ: 'sh',
  ෂ: 'sh',
  ස: 's',
  හ: 'h',
  ළ: 'l',
  ෆ: 'f',
  க: 'k',
  ங: 'ng',
  ச: 'ch',
  ஞ: 'ny',
  ட: 't',
  ண: 'n',
  த: 'th',
  ந: 'n',
  ப: 'p',
  ம: 'm',
  ய: 'y',
  ர: 'r',
  ல: 'l',
  வ: 'v',
  ழ: 'zh',
  ள: 'l',
  ற: 'r',
  ன: 'n',
  ஜ: 'j',
  ஷ: 'sh',
  ஸ: 's',
  ஹ: 'h',
  ஶ: 'sh',
}
const signs: Record<string, string> = {
  '්': '',
  'ා': 'aa',
  'ැ': 'ae',
  'ෑ': 'aae',
  'ි': 'i',
  'ී': 'ii',
  'ු': 'u',
  'ූ': 'uu',
  'ෘ': 'ri',
  'ෙ': 'e',
  'ේ': 'ee',
  'ෛ': 'ai',
  'ො': 'o',
  'ෝ': 'oo',
  'ෞ': 'au',
  '்': '',
  'ா': 'aa',
  'ி': 'i',
  'ீ': 'ii',
  'ு': 'u',
  'ூ': 'uu',
  'ெ': 'e',
  'ே': 'ee',
  'ை': 'ai',
  'ொ': 'o',
  'ோ': 'oo',
  'ௌ': 'au',
}

function latinName(name: string) {
  const chars = Array.from(name.normalize('NFC').replace(/[\u200c\u200d]/g, ''))
  let result = ''
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]
    if (consonants[ch]) {
      const vowel = signs[chars[i + 1]]
      result += consonants[ch] + (vowel ?? 'a')
      if (vowel !== undefined) i++
    } else result += letters[ch] ?? ch
  }
  return result
}

export function branchSlug(name: string, taken: ReadonlySet<string>) {
  if (!name.trim()) return ''
  const normalized = latinName(name)
    .normalize('NFKD')
    .replace(/\p{M}|['’]/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  const base = normalized.length >= 2 ? normalized : normalized ? 'branch-' + normalized : 'branch'
  let slug = base.slice(0, 60).replace(/-$/, '')
  for (let n = 2; taken.has(slug); n++) {
    const suffix = '-' + n
    slug = base.slice(0, 60 - suffix.length).replace(/-$/, '') + suffix
  }
  return slug
}
