import { Component, type ReactNode } from 'react'
import { t } from './i18n'
export function Skeleton() {
  return (
    <div role="status" className="panel stack">
      {t('Loading')}
      <div aria-hidden="true" className="animate-pulse grid gap-3">
        {[85, 60, 95].map((width) => (
          <div
            key={width}
            style={{ height: 16, borderRadius: 6, width: width + '%', background: '#edf3f6' }}
          />
        ))}
      </div>
    </div>
  )
}
export class PageBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed)
      return (
        <div className="notice" role="alert">
          {t('Unable to display this page.')}{' '}
          <button className="btn outline" onClick={() => this.setState({ failed: false })}>
            {t('Retry')}
          </button>
        </div>
      )
    return this.props.children
  }
}
