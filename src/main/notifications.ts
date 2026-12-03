import { Notification } from 'electron'
import { localizeGeneratedText } from '../shared/i18n'

export function showSystemNotification(
  title: string,
  body: string,
  onClick?: () => void
): void {
  try {
    if (!Notification.isSupported()) return
    const notification = new Notification({ title: localizeGeneratedText(title), body: localizeGeneratedText(body), silent: false })
    if (onClick) notification.on('click', onClick)
    notification.show()
  } catch {
    // Notifications are a best-effort enhancement; the pet bubble is primary.
  }
}
