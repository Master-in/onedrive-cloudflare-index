import config from '../../config/site.config'

export default function Footer() {
  return <footer className="mi-footer" dangerouslySetInnerHTML={{ __html: config.footer }} />
}
