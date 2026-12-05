import { posix } from 'path'
import siteConfig from '../../config/site.config'

/** Resolve a Graph itemReference (percent-encoded parent + literal item name) inside our published root. */
export function publishedItemPath(item: { name?: string; parentReference?: { path?: string } }): string | null {
  const match = item.parentReference?.path?.match(/^\/(?:drive|drives\/[^/]+)\/root:(\/.*)?$/i)
  if (!match || !item.name || /[/\\]/.test(item.name)) return null
  try {
    const parts = (match[1] || '').split('/').filter(Boolean).map(decodeURIComponent)
    parts.push(item.name)
    if (parts.some(part => part === '.' || part === '..' || /[/\\]/.test(part))) return null
    const base = posix.resolve('/', siteConfig.baseDirectory).split('/').filter(Boolean)
    if (!base.every((part, i) => part.toLowerCase() === parts[i]?.toLowerCase())) return null
    return '/' + parts.slice(base.length).join('/')
  } catch {
    return null
  }
}

export function validItemId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id !== '.' && id !== '..' && !/[/\\?#]/.test(id)
}
