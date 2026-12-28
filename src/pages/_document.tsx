import Document, { Head, Html, Main, NextScript } from 'next/document'
import siteConfig from '../../config/site.config'
import { THEME_INIT_SCRIPT } from '../utils/theme'

class MyDocument extends Document {
  render() {
    return (
      <Html>
        <Head>
          {/* Runs before first paint so the stored (or system) theme is on <html> before anything
              renders, which is what stops a flash of the wrong theme. */}
          <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
          <meta name="description" content="OneDrive Vercel Index" />
          <link rel="icon" href="/favicon.ico" />
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
          {siteConfig.googleFontLinks.map(link => (
            <link key={link} rel="stylesheet" href={link} />
          ))}
        </Head>
        <body>
          <Main />
          <NextScript />
        </body>
      </Html>
    )
  }
}

export default MyDocument
