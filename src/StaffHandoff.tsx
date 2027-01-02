import { useState } from 'react'
import { CheckCircle2, Copy, Eye, EyeOff, MessageCircle, Share2 } from 'lucide-react'
import { Button, Modal } from './ui'
import { staffAddress, whatsAppDraft, type Handoff } from './staffLogin'
import { t } from './i18n'

export default function StaffHandoff({
  data,
  close,
}: {
  data: Handoff & { mobile: string }
  close: () => void
}) {
  const [visible, reveal] = useState(false),
    [note, setNote] = useState('')
  const named = staffAddress.exec(data.login)
  const id = named ? data.login : data.login.toUpperCase()
  const draft = whatsAppDraft(data.mobile, id, location.origin)
  const localSite = location.protocol !== 'https:'
  async function copy() {
    try {
      await navigator.clipboard.writeText(data.password!)
      setNote('Copied. Share privately with the employee.')
    } catch {
      reveal(true)
      setNote('Select and copy the password manually.')
    }
  }
  return (
    <Modal title={data.password ? 'Staff login ready' : 'Activation incomplete'} close={close}>
      <div className="staff-ready stack">
        <div className="staff-pass">
          <CheckCircle2 size={22} />
          <div>
            {named && (
              <>
                <small>{t('Username')}</small>
                <strong>{named[1]}</strong>
              </>
            )}
            <small>{t(named ? 'Login email' : 'Staff ID')}</small>
            <strong>{id}</strong>
          </div>
        </div>
        {!data.password ? (
          <p role="alert">{t('No password was issued. Remove the pending entry and create a new login.')}</p>
        ) : (
          <>
            <p>
              {t('Show this password only to the employee. They must set their own password on first use.')}
            </p>
            <div className="pass-actions">
              <input
                type={visible ? 'text' : 'password'}
                value={data.password}
                aria-label={t('Temporary password')}
                readOnly
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button
                variant="outline"
                aria-label={t(visible ? 'Hide' : 'Show')}
                onClick={() => reveal(!visible)}
              >
                {visible ? <EyeOff size={17} /> : <Eye size={17} />}
              </Button>
              <Button variant="outline" onClick={copy}>
                <Copy size={16} />
                {t('Copy')}
              </Button>
            </div>
            {localSite && (
              <small>
                {t('This local address only works on this computer. Share the deployed site separately.')}
              </small>
            )}
            <a href={draft} target="_blank" rel="noopener noreferrer" className="btn primary staff-wa">
              <MessageCircle size={18} />
              {t('Open WhatsApp')}
              {data.mobile ? ' · ' + data.mobile : ''}
            </a>
            <small>
              {t('WhatsApp opens a draft with the login details. Send the temporary password separately.')}
            </small>
            {typeof navigator.share === 'function' && (
              <Button
                variant="outline"
                onClick={async () => {
                  try {
                    await navigator.share({
                      text: t('Ceylon Clinic temporary password') + ' ' + data.password,
                    })
                  } catch (err) {
                    if ((err as Error).name !== 'AbortError')
                      setNote('Select and copy the password manually.')
                  }
                }}
              >
                <Share2 size={16} />
                {t('Share temporary password')}
              </Button>
            )}
            {note && <p role="status">{t(note)}</p>}
          </>
        )}
        <Button variant="outline" onClick={close}>
          {t('Done')}
        </Button>
      </div>
    </Modal>
  )
}
