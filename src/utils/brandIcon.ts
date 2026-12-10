import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import * as Brands from '@fortawesome/free-brands-svg-icons'
import { faLink } from '@fortawesome/free-solid-svg-icons'

// site.config links name a brand ("github", "twitter"); map the name to its definition so the
// component never asks the (per-bundle, unshared) Font Awesome library to resolve a string.
export function getBrandIcon(name: string): IconDefinition {
  const key = `fa${name.replace(/(^|-)([a-z])/g, (_, __, letter: string) => letter.toUpperCase())}`
  return (Brands as unknown as Record<string, IconDefinition>)[key] ?? faLink
}
