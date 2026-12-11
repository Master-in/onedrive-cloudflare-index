import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import {
  faBilibili,
  faDiscord,
  faDocker,
  faFacebook,
  faGithub,
  faInstagram,
  faLinkedin,
  faMastodon,
  faNpm,
  faQq,
  faReddit,
  faSoundcloud,
  faSpotify,
  faSteam,
  faTelegram,
  faTiktok,
  faTwitch,
  faTwitter,
  faVimeo,
  faWeibo,
  faWeixin,
  faYoutube,
  faZhihu,
} from '@fortawesome/free-brands-svg-icons'
import { faLink } from '@fortawesome/free-solid-svg-icons'

/**
 * site.config links name a brand ("github", "bilibili"), and the icon to render is derived from
 * that name. The definitions are imported one at a time instead of `import * as Brands`: the
 * barrel re-exports all 465 brand icons together with their glyph paths, so a namespace import
 * put every one of them into the first-load bundle (about 466 KB raw / 180 KB gzip) to render the
 * two links a site actually configures.
 *
 * A name outside this table falls back to the generic link glyph, which is exactly what the old
 * lookup returned for an unknown brand; adding a brand is one import plus one entry here.
 */
const brandIcons: Record<string, IconDefinition> = {
  bilibili: faBilibili,
  discord: faDiscord,
  docker: faDocker,
  facebook: faFacebook,
  github: faGithub,
  instagram: faInstagram,
  linkedin: faLinkedin,
  mastodon: faMastodon,
  npm: faNpm,
  qq: faQq,
  reddit: faReddit,
  soundcloud: faSoundcloud,
  spotify: faSpotify,
  steam: faSteam,
  telegram: faTelegram,
  tiktok: faTiktok,
  twitch: faTwitch,
  twitter: faTwitter,
  vimeo: faVimeo,
  weibo: faWeibo,
  weixin: faWeixin,
  youtube: faYoutube,
  zhihu: faZhihu,
}

export function getBrandIcon(name: string): IconDefinition {
  return brandIcons[name.toLowerCase()] ?? faLink
}
