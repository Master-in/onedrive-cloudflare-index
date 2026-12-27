import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

import './helpers/typescriptLoader.mjs'

// Node 22.15+/24: run the application's TS handlers against in-process doubles; no sockets or Redis.
const http = {}, counters = {}, db = new Map()
const config = { driveApi: 'https://graph.invalid/v1.0/me/drive', authApi: 'https://login.invalid/token',
  cacheControlHeader: 's-maxage=60', listingCacheControlHeader: 's-maxage=300', lyricsCacheControlHeader: 's-maxage=86400', clientId: 'fixture', redirectUri: 'http://localhost', scope: 'User.Read Files.Read offline_access' }
const site = { baseDirectory: '/Shared root', maxItems: 100, kvPrefix: 'test:', protectedRoutes: ['/private'], userPrincipalName: 'owner@example.invalid' }
class FakeRedis {
  async mget(...keys) { counters.reads++; return keys.map(k => db.get(k) ?? null) }
  multi() { return this }
  set(k, v) { db.set(k, v); return this }
  async exec() { counters.writes++; return [[null,'OK'],[null,'OK']] }
}
Object.assign(globalThis, { graphFixtures: { http, FakeRedis, config, site } })
const modules = {
  axios: 'export default globalThis.graphFixtures.http', ioredis: 'export default globalThis.graphFixtures.FakeRedis',
  cors: 'export default () => (_req, _res, next) => next()',
}
registerHooks({ resolve(id, ctx, next) {
  let code = modules[id]
  // The hasher is identity here so a fixture password reads as itself; the real implementation
  // has its own suite (tests/sha256.test.mjs).
  if (id.endsWith('/sha256')) code = 'export const sha256Hex = x => String(x)'
  if (id.endsWith('/api.config')) code = 'export default globalThis.graphFixtures.config; export const {driveApi, cacheControlHeader, listingCacheControlHeader, lyricsCacheControlHeader}=globalThis.graphFixtures.config'
  if (id.endsWith('/site.config')) code = 'export default globalThis.graphFixtures.site'
  if (code) return { url: 'data:text/javascript,' + encodeURIComponent(code), shortCircuit: true }
  if (id === '.') id = './index.ts'
  else if (id.startsWith('.') && !id.endsWith('.ts')) id += '.ts'
  return next(id, ctx)
} })
const oauth = await import('../src/pages/api/oauth.ts')
const index = await import('../src/pages/api/index.ts')
const raw = await import('../src/pages/api/raw.ts')
const search = await import('../src/pages/api/search.ts')
const item = await import('../src/pages/api/item.ts')
const thumb = await import('../src/pages/api/thumbnail.ts')
const graphOAuth = await import('../src/utils/graphOAuth.ts')
async function call(module, query = {}, headers = {}, body, cookies = {}) {
  const res = { headers: {}, code: 200, setHeader(k,v) { this.headers[k.toLowerCase()] = v },
    status(n) { this.code = n; return this }, json(x) { this.body = x }, send(x) { this.body = x }, end() {}, redirect(code, url) { this.location = url ?? code; this.code = url ? code : 307 } }
  await module.default({ method: body ? 'POST' : 'GET', query, headers, body, cookies }, res)
  return res
}
let calls, replies
beforeEach(() => {
  calls = []; replies = []; db.clear(); db.set('test:access_token', 'test-access'); counters.reads = counters.writes = 0
  process.env.REDIS_URL = 'redis://unused.invalid'; process.env.MS_CLIENT_SECRET = 'test-only'; process.env.NEXT_PUBLIC_USER_PRINCIPLE_NAME = site.userPrincipalName
  for (const method of ['get','post']) http[method] = async (...args) => {
    calls.push([method, ...args]); assert.ok(replies.length, 'Unexpected HTTP call'); const reply = replies.shift()
    if (reply instanceof Error) throw reply
    return typeof reply === 'function' ? reply(...args) : {data:reply}
  }
})
test('root listing uses one Redis command and one Graph call, path segments retain their separators', async () => {
  replies.push({value:[]}); const r = await call(index)
  assert.deepEqual(r.body, {folder:{value:[]}}); assert.equal(counters.reads,1); assert.equal(calls.length,1)
  assert.match(calls[0][1], /root:\/Shared%20root:\/children$/); assert.equal(r.headers['cache-control'], config.listingCacheControlHeader)
  assert.equal(index.encodePath('/one/#x'), ':/Shared%20root/one/%23x')
})
test('Personal Vault never reaches a listing and cannot be deep-linked as a file', async () => {
  // The shape a consumer tenant actually returns for the vault, captured from the live API: no
  // 'folder', no 'file', and specialFolder null - while its sibling 'documents' and 'attachments'
  // do carry specialFolder. A marker-only check therefore hides nothing on that tenant.
  const vault = { id: 'v', name: '个人保管库', size: 0, specialFolder: null }
  const documents = { id: 'd', name: '文档', size: 0, folder: { childCount: 1 }, specialFolder: { name: 'documents' } }
  const normal = { id: 'f', name: 'notes.txt', size: 12, file: { mimeType: 'text/plain' } }
  replies.push({ value: [vault, documents, normal] })
  const r = await call(index, { path: '/' })
  assert.equal(r.code, 200)
  assert.deepEqual(
    r.body.folder.value.map((x) => x.name),
    ['文档', 'notes.txt'],
    'the facet-less vault row must be dropped while ordinary folders and files stay'
  )
  assert.match(calls[0][2].params.$select, /specialFolder/, 'the marker has to be requested or it is invisible')

  // A tenant that does publish the documented marker must be handled too.
  assert.equal(index.isPersonalVault({ name: 'Personal Vault', specialFolder: { name: 'vault' } }), true)
  assert.equal(index.isPersonalVault({ name: 'notes.txt', size: 1, file: { mimeType: 'text/plain' } }), false)
  assert.equal(index.isPersonalVault({ name: '文档', folder: { childCount: 0 } }), false)

  // A deep link still reaches the vault item itself, which has neither facet.
  replies.push({ id: 'v', name: '个人保管库', size: 0, specialFolder: null })
  const deep = await call(index, { path: '/个人保管库' })
  assert.equal(deep.code, 403)
  assert.equal(deep.body.code, 'vault-forbidden')
  assert.equal(deep.headers['cache-control'], 'private, no-store')
})

test('nested first page distinguishes file/folder; opaque continuation makes one authorized list call', async () => {
  replies.push({folder:{}},{value:[], '@odata.nextLink':'https://graph.invalid/path?$skiptoken=a%2Bb%3D%26&$top=100'})
  const first = await call(index,{path:'/dir'}); assert.equal(calls.length,2); assert.equal(first.body.next,'a%2Bb%3D%26')
  const next = new URLSearchParams('next=' + first.body.next).get('next'); calls.length=0; replies.push({value:[]})
  const second = await call(index,{path:'/dir',next}); assert.equal(calls.length,1); assert.equal(calls[0][2].params.$skipToken,'a+b=&')
  assert.deepEqual(second.body,{folder:{value:[]}}); replies.push({file:{}}); assert.deepEqual((await call(index,{path:'/file'})).body,{file:{file:{}}})
})
test('protected continuation and raw/thumbnail denials never fetch content or permit shared caching', async () => {
  for (const mod of [index,raw,thumb]) { const r=await call(mod,{path:'/PRIVATE/item',next:'next'}); assert.equal(r.code,401); assert.equal(r.headers['cache-control'],'private, no-store') }
  assert.equal(calls.length,0)
})
test('protected proxy cannot inherit upstream public cache directives', async () => {
  replies.push({'@microsoft.graph.downloadUrl':'https://download.invalid/auth'},'test-password',{'@microsoft.graph.downloadUrl':'https://download.invalid/file',size:5},
    () => ({headers:{'cache-control':'public','cdn-cache-control':'public','content-type':'text/plain'},data:{pipe(){}}}))
  const r=await call(raw,{path:'/private/file',proxy:'true',odpt:'test-password'}); assert.equal(calls.length,4); assert.equal(r.headers['cache-control'],'private, no-store'); assert.equal(r.headers['cdn-cache-control'],undefined)
})
test('search suppresses protected and external metadata; missing business paths resolved in batches of 20', async () => {
  const rows=Array.from({length:21},(_,i)=>({id:String(i),name:'doc',parentReference:{}})); replies.push({value:rows})
  for(const size of [20,1]) replies.push((url, body) => { assert.equal(url,'https://graph.invalid/v1.0/$batch'); assert.equal(body.requests.length,size)
    return {data:{responses:body.requests.map((req,i)=>({id:req.id,status:200,body:{id:req.url.split('/').pop().split('?')[0],parentReference:{path:i===1?'/drive/root:/Shared%20root/private':'/drive/root:/Shared%20root'}}})).reverse()}} })
  const r=await call(search,{q:'doc'}); assert.equal(r.code,200); assert.equal(calls.length,3); assert.equal(r.body.length,20); assert.ok(r.body.every(x=>x.parentReference.path.endsWith('root')))
})
test('item metadata enforces publish root and password policy before public caching', async () => {
  for (const [path,status] of [['/drive/root:/Shared%20root2',404],['/drive/root:/Shared%20root/private',401],['/drive/root:/Shared%20root',200]]) {
    replies.push({id:'x',name:'name',parentReference:{path}}); const r=await call(item,{id:'x'}); assert.equal(r.code,status); assert.equal(r.headers['cache-control'],status===200?config.cacheControlHeader:'private, no-store')
  }
})
test('thumbnail missing size and not-found metadata have defined HTTP statuses', async () => {
  replies.push({value:[{}]}); assert.equal((await call(thumb,{path:'/file'})).code,400)
  replies.push(Object.assign(new Error(),{response:{status:404,data:{}}})); assert.equal((await call(index,{path:'/missing'})).code,404)
})

test('refresh stores both keys once, respects rotation or missing replacement, handles invalid grant', async () => {
  db.delete('test:access_token'); db.set('test:refresh_token','prior-refresh')
  replies.push({expires_in:3600,access_token:'new-access',refresh_token:'new-refresh'})
  assert.equal(await index.getAccessToken(),'new-access'); assert.equal(counters.writes,1); assert.equal(db.get('test:refresh_token'),'new-refresh')
  db.delete('test:access_token'); replies.push({expires_in:3600,access_token:'second-access'})
  assert.equal(await index.getAccessToken(),'second-access'); assert.equal(db.get('test:refresh_token'),'new-refresh')
  db.delete('test:access_token'); replies.push(Object.assign(new Error(),{response:{data:{error:'invalid_grant'}}}))
  // A rejected grant is a typed, non-retryable state now: callers answer 403 instead of an empty token.
  await assert.rejects(() => index.getAccessToken(), (e) => e.code === 'token-refresh-rejected'); assert.equal(counters.writes,2)
})

test('setup uses PKCE/state, verifies the exact grant owner, and never serializes tokens', async () => {
  assert.equal((await call(index,{}, {}, {accessToken:'not-accepted'})).code,405)
  for(const owner of ['other@example.invalid','OWNER@example.invalid']) {
    const start=await call(oauth); assert.equal(start.code,302); assert.equal(start.headers['cache-control'],'private, no-store')
    const url=new URL(start.location); assert.equal(url.searchParams.get('code_challenge_method'),'S256'); assert.ok(url.searchParams.get('code_challenge'))
    const [name,stamp]=start.headers['set-cookie'].split(';')[0].split('='); assert.match(start.headers['set-cookie'],/HttpOnly/)
    const state=url.searchParams.get('state'), cookies={[name]:stamp}; const before=calls.length
    assert.equal((await call(oauth,{}, {},{redirectUrl:'http://localhost/?code=fixture&state=wrong'},cookies)).code,400); assert.equal(calls.length,before)
    replies.push({expires_in:3600,access_token:'access-fixture',refresh_token:'refresh-fixture'}, {userPrincipalName:owner})
    const completed=await call(oauth,{}, {},{redirectUrl:'http://localhost/?code=fixture&state='+state},cookies)
    assert.equal(calls.length,before+2); assert.equal(calls[before][2].get('code_verifier'),stamp.split('.')[1])
    assert.equal(completed.code,owner.startsWith('other')?403:204); assert.equal(counters.writes,owner.startsWith('other')?0:1)
    if (owner.startsWith('other')) {
      // A rejected owner names its reason so the wizard can explain it: the account authorised with
      // the wrong identity, not a generic failure.
      assert.equal(completed.body.code,'owner-mismatch')
    } else {
      // A successful exchange is 204 with no body, as before.
      assert.equal(completed.body,undefined)
    }
  }
})

test('owner check tolerates surrounding whitespace and never accepts a missing principal', async () => {
  const tokens = { accessToken: 'a', accessTokenExpiry: 3600, refreshToken: 'r' }
  replies.push({ userPrincipalName: '  OWNER@example.invalid ' })
  assert.equal(await graphOAuth.storeOwnerTokens(tokens), true); assert.equal(counters.writes, 1)
  for (const body of [{}, { userPrincipalName: '' }, { userPrincipalName: '   ' }, { userPrincipalName: 'other@example.invalid' }]) {
    replies.push(body); assert.equal(await graphOAuth.storeOwnerTokens(tokens), false)
  }
  assert.equal(counters.writes, 1, 'a rejected identity must not write tokens')
})

test('a callback on another origin is rejected before Microsoft is contacted', async () => {
  const start = await call(oauth); const [name, stamp] = start.headers['set-cookie'].split(';')[0].split('=')
  const state = new URL(start.location).searchParams.get('state'); calls.length = 0
  for (const redirectUrl of [`https://evil.invalid/?code=c&state=${state}`, `http://localhost/?code=c&state=${state}`.replace('localhost', 'localhost:8080')]) {
    assert.equal((await call(oauth, {}, {}, { redirectUrl }, { [name]: stamp })).code, 400)
  }
  assert.equal(calls.length, 0)
})

