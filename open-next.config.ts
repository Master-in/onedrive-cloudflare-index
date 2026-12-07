import { defineCloudflareConfig } from '@opennextjs/cloudflare'

// No incremental cache is configured: every page is rendered on demand and nothing is
// persisted between requests. Add an R2 incremental cache only once a bucket exists.
export default defineCloudflareConfig()
