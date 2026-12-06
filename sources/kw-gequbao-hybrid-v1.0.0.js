/**
 * @name 酷我歌曲宝混合源
 * @description 酷我精准直解+跨平台原唱匹配+增强版歌曲宝双通道自动回退
 * @version 1.0.0
 * @author custom
 * @homepage https://www.gequbao.com
 */

const { EVENT_NAMES, request, on, send, env } = globalThis.lx

const GQB_BASE = 'https://www.gequbao.com'
const GQB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const KW_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

const XH_DOMAINS = ['yy.zddyr.top', 'zrcdy.dpdns.org']
const XH_CLIENT_NAME = 'XingHaiMusicSource'
const XH_CLIENT_VER = 'v3.2.12'
const TOKEN_TTL_MS = 5 * 60 * 1000
const CACHE_TTL_MS = 2 * 60 * 1000
const CACHE_MAX = 200

const QUALITYS = ['128k', '320k', 'flac']
const QUALITY_FALLBACK = {
  flac: ['flac', '320k', '128k'],
  '320k': ['320k', '128k'],
  '128k': ['128k', '320k'],
}

// 酷我 VIP 11秒试听提示音特征（必须过滤，固定为 588957081.mp3 / 181521 bytes）
const KUWO_TRIAL_SIGNATURE = '588957081.mp3'
const KUWO_TRIAL_BYTES = 181521

let deviceId = ''
let userIp = null
let userToken = ''
let tokenTs = 0
let clientHeader = ''

const urlCache = new Map()
const cookieJar = new Map() // hostname -> Map<name, value>

/* ==================== 基础工具 ==================== */

function safeBase64Encode(str) {
  try {
    if (globalThis.lx?.utils?.buffer?.from) {
      const buf = globalThis.lx.utils.buffer.from(str, 'utf-8')
      return globalThis.lx.utils.buffer.bufToString(buf, 'base64')
    }
    if (typeof Buffer !== 'undefined') return Buffer.from(str, 'utf-8').toString('base64')
    if (typeof btoa === 'function') return btoa(unescape(encodeURIComponent(str)))
  } catch (e) {}
  return str
}

function buildClientHeader() {
  let osName = 'Windows'
  try {
    const p = String(env?.platform || env || '').toLowerCase()
    if (p.includes('android')) osName = 'Android'
    else if (p.includes('ios')) osName = 'iOS'
    else if (p.includes('mac') || p.includes('darwin')) osName = 'macOS'
    else if (p.includes('linux')) osName = 'Linux'
  } catch (e) {}
  return `${XH_CLIENT_NAME}/${XH_CLIENT_VER} (${osName})`
}

function ensureToken() {
  if (!deviceId) {
    deviceId = 'lx-online-' + Math.random().toString(36).substring(2, 8) + Date.now().toString(36).slice(-4)
  }
  if (!clientHeader) clientHeader = buildClientHeader()
  if (!userToken || (Date.now() - tokenTs) > TOKEN_TTL_MS) {
    const payload = {
      device_id: deviceId,
      ip: userIp || '0.0.0.0',
      timestamp: Math.floor(Date.now() / 1000),
      random: Math.random().toString(36).substring(2, 12),
    }
    userToken = safeBase64Encode(JSON.stringify(payload))
    tokenTs = Date.now()
  }
  return userToken
}

function getHostname(url) {
  const m = /^https?:\/\/([^/:?#]+)/i.exec(String(url || ''))
  return m ? m[1].toLowerCase() : ''
}

function storeCookies(url, headers) {
  if (!headers) return
  const host = getHostname(url)
  if (!host) return
  const rawSetCookie = headers['set-cookie'] || headers['Set-Cookie']
  if (!rawSetCookie) return
  const list = Array.isArray(rawSetCookie) ? rawSetCookie : [String(rawSetCookie)]
  if (!cookieJar.has(host)) cookieJar.set(host, new Map())
  const jar = cookieJar.get(host)
  for (const entry of list) {
    const first = String(entry).split(';')[0]
    const eq = first.indexOf('=')
    if (eq <= 0) continue
    const k = first.slice(0, eq).trim()
    const v = first.slice(eq + 1).trim()
    if (k) jar.set(k, v)
  }
}

function getCookieHeader(url) {
  const host = getHostname(url)
  const jar = cookieJar.get(host)
  if (!jar || jar.size === 0) return ''
  const parts = []
  for (const [k, v] of jar.entries()) parts.push(`${k}=${v}`)
  return parts.join('; ')
}

function bodyToString(body) {
  if (body == null) return ''
  if (typeof body === 'string') return body
  try {
    if (typeof Buffer !== 'undefined' && Buffer.isBuffer(body)) return body.toString('utf8')
    if (globalThis.lx?.utils?.buffer?.bufToString && body?.constructor?.name === 'Buffer') {
      return globalThis.lx.utils.buffer.bufToString(body, 'utf-8')
    }
  } catch (e) {}
  if (typeof body === 'object') {
    try { return JSON.stringify(body) } catch (e) {}
  }
  return String(body)
}

function safeJson(body) {
  if (body && typeof body === 'object' && !(typeof Buffer !== 'undefined' && Buffer.isBuffer(body))) {
    return body
  }
  const str = bodyToString(body).trim()
  if (!str) return null
  try {
    return JSON.parse(str)
  } catch (e) {
    return null
  }
}

function httpRequest(url, options = {}) {
  return new Promise((resolve, reject) => {
    const headers = Object.assign({}, options.headers || {})
    if (options.useCookies) {
      const ck = getCookieHeader(url)
      if (ck && !headers.Cookie && !headers.cookie) headers.Cookie = ck
    }
    const opts = {
      method: (options.method || 'GET').toUpperCase(),
      headers,
      timeout: options.timeout || 12000,
    }
    if (options.form) opts.form = options.form
    if (options.body !== undefined) opts.body = options.body

    request(url, opts, (err, resp) => {
      if (err) return reject(err)
      if (!resp) return reject(new Error('empty response'))
      if (options.useCookies) storeCookies(url, resp.headers)
      resolve({
        statusCode: resp.statusCode || 0,
        headers: resp.headers || {},
        body: resp.body,
        raw: resp.raw,
      })
    })
  })
}

function getCache(key) {
  const hit = urlCache.get(key)
  if (!hit) return ''
  if (Date.now() - hit.ts > CACHE_TTL_MS) {
    urlCache.delete(key)
    return ''
  }
  return hit.url
}

function setCache(key, url) {
  if (!url) return
  if (urlCache.size >= CACHE_MAX) {
    const firstKey = urlCache.keys().next().value
    if (firstKey !== undefined) urlCache.delete(firstKey)
  }
  urlCache.set(key, { url, ts: Date.now() })
}

/* ==================== 文本清洗与原唱打分 ==================== */

function decodeEntities(s) {
  return String(s || '')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u0022/gi, '"')
    .replace(/\\u0027/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, d) => {
      const n = parseInt(d, 10)
      return Number.isFinite(n) ? String.fromCharCode(n) : ''
    })
    .replace(/\s+/g, ' ')
    .trim()
}

function stripBrackets(title) {
  let s = decodeEntities(title)
  // 去掉括号里的版本/剧集/现场说明
  s = s.replace(/\s*[\(（\[【][^\)）\]】]*[\)）\]】]/g, ' ')
  // 去掉末尾 " - xxx主题曲/影视原声" 或 "feat. xxx"
  s = s.replace(/\s+[-—–]\s+.*$/g, ' ')
  s = s.replace(/\s+(?:feat\.?|ft\.?)\s+.*$/gi, ' ')
  s = s.replace(/\s+/g, ' ').trim()
  return s || decodeEntities(title)
}

function splitSingers(singer) {
  return decodeEntities(singer)
    .split(/[、,&，/;；＆]/)
    .map((x) => x.trim())
    .filter(Boolean)
}

function norm(s) {
  return decodeEntities(s)
    .toLowerCase()
    .replace(/[\s\-_—–.·・,，。!！?？'"“”‘’:：;；()（）\[\]【】《》<>、&＆+/|｜]/g, '')
}

function parseIntervalSec(interval) {
  if (typeof interval === 'number' && Number.isFinite(interval)) return interval
  const s = String(interval || '').trim()
  if (!s) return 0
  if (/^\d+$/.test(s)) return parseInt(s, 10)
  const parts = s.split(':').map((x) => parseInt(x, 10))
  if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
    return parts[0] * 60 + parts[1]
  }
  if (parts.length === 3 && parts.every(Number.isFinite)) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2]
  }
  return 0
}

const BAD_TAGS = [
  'live', '现场', '演唱会', 'dj', '伴奏', 'remix', '翻唱', 'cover', 'ktv',
  '纯音乐', '吉他', '钢琴', '片段', '清唱', '童声', '女声', '男声',
  '饭制', '改编', '串烧', '完整版', '加快版', '降调', '升调', '版',
]

function scoreCandidate(targetName, targetSinger, targetSec, candTitle, candArtist, candSec) {
  const rawTarget = decodeEntities(targetName)
  const cleanTarget = stripBrackets(rawTarget)
  const rawCand = decodeEntities(candTitle)
  const cleanCand = stripBrackets(rawCand)

  const nRawTarget = norm(rawTarget)
  const nCleanTarget = norm(cleanTarget)
  const nRawCand = norm(rawCand)
  const nCleanCand = norm(cleanCand)

  if (!nRawCand) return -100

  let score = 0
  if (nRawCand === nRawTarget) {
    score = 38
  } else if (nCleanCand === nCleanTarget && nCleanTarget.length > 0) {
    score = 32
  } else if (nRawCand.startsWith(nCleanTarget) || nCleanTarget.startsWith(nRawCand)) {
    score = 20
  } else if (nRawCand.includes(nCleanTarget) || nCleanTarget.includes(nRawCand)) {
    score = 12
  } else {
    return -100
  }

  // 歌手匹配
  const targetSingers = splitSingers(targetSinger).map(norm).filter(Boolean)
  const candSingers = splitSingers(candArtist).map(norm).filter(Boolean)
  const nCandArtistAll = norm(candArtist)

  if (targetSingers.length > 0) {
    let singerScore = -22
    for (const ts of targetSingers) {
      if (!nCandArtistAll) break
      if (nCandArtistAll === ts || candSingers.includes(ts)) {
        singerScore = Math.max(singerScore, 32)
      } else if (nCandArtistAll.includes(ts) || ts.includes(nCandArtistAll)) {
        singerScore = Math.max(singerScore, 18)
      } else {
        for (const cs of candSingers) {
          if (cs && (cs.includes(ts) || ts.includes(cs))) {
            singerScore = Math.max(singerScore, 15)
          }
        }
      }
    }
    // 如果目标只有一个歌手，而候选是大量合唱/拼接，略扣分
    if (targetSingers.length === 1 && candSingers.length >= 4) {
      singerScore -= 12
    }
    score += singerScore
  }

  // 版本标签校验：保留目标歌名原本的意图（例如用户专门点 Live），惩罚目标未要求的翻唱/DJ/伴奏
  const tLower = rawTarget.toLowerCase()
  const cLower = rawCand.toLowerCase()
  for (const tag of BAD_TAGS) {
    const inTarget = tLower.includes(tag)
    const inCand = cLower.includes(tag)
    if (inCand && !inTarget) {
      score -= (tag === 'dj' || tag === '伴奏' || tag === 'cover' || tag === '翻唱' || tag === 'ktv' || tag === '片段') ? 24 : 14
    } else if (inCand && inTarget) {
      score += 6
    }
  }

  // 串烧重罚
  if (rawCand.includes('+') && !rawTarget.includes('+')) score -= 30
  if (/\d+\s*秒/.test(rawCand) && !/\d+\s*秒/.test(rawTarget)) score -= 25

  // 时长吻合加权
  if (targetSec > 30 && candSec > 0) {
    const diff = Math.abs(targetSec - candSec)
    if (diff <= 5) score += 12
    else if (diff <= 15) score += 6
    else if (candSec < 45) score -= 30
    else if (diff > 60) score -= 12
  } else if (candSec > 0 && candSec < 45 && (targetSec === 0 || targetSec >= 60)) {
    score -= 25
  }

  return score
}

/* ==================== 通道 1：星海后端酷我直解 ==================== */

async function fetchIpSilently() {
  try {
    ensureToken()
    const r = await httpRequest(`https://${XH_DOMAINS[0]}/ip.php`, {
      headers: { 'User-Agent': 'lx-music', 'X-Token': userToken, 'X-Client': clientHeader },
      timeout: 3000,
    })
    const d = safeJson(r.body)
    if (d && d.ip) {
      userIp = d.ip
      tokenTs = 0
      ensureToken()
    }
  } catch (e) {}
}

async function verifyPlayableUrl(url, targetSec = 0, hops = 0) {
  if (!url || !/^https?:\/\//i.test(url)) return { ok: false, reason: '无效 URL' }
  if (url.includes(KUWO_TRIAL_SIGNATURE)) return { ok: false, reason: '命中酷我VIP试听提示音' }
  if (hops > 3) return { ok: false, reason: '重定向次数过多' }

  const resp = await httpRequest(url, {
    method: 'GET',
    headers: {
      'User-Agent': KW_UA,
      'Range': 'bytes=0-63',
    },
    timeout: 6000,
  })

  if ([301, 302, 303, 307, 308].includes(resp.statusCode)) {
    const loc = resp.headers?.location || resp.headers?.Location
    if (!loc) return { ok: false, reason: `HTTP ${resp.statusCode} 缺少 Location` }
    let nextUrl = String(loc).trim()
    if (nextUrl.startsWith('/')) {
      const m = /^(https?:\/\/[^/]+)/i.exec(url)
      if (m) nextUrl = m[1] + nextUrl
    }
    return verifyPlayableUrl(nextUrl, targetSec, hops + 1)
  }

  if (resp.statusCode !== 200 && resp.statusCode !== 206) {
    return { ok: false, reason: `CDN HTTP ${resp.statusCode}` }
  }

  const ct = String(resp.headers?.['content-type'] || resp.headers?.['Content-Type'] || '').toLowerCase()
  if (ct.includes('text/html') || ct.includes('application/json')) {
    return { ok: false, reason: `非音频响应(${ct})` }
  }

  const cr = String(resp.headers?.['content-range'] || resp.headers?.['Content-Range'] || '')
  const cl = String(resp.headers?.['content-length'] || resp.headers?.['Content-Length'] || '')
  const mTotal = /\/(\d+)/.exec(cr)
  const totalBytes = mTotal ? parseInt(mTotal[1], 10) : (parseInt(cl, 10) || 0)

  if (totalBytes === KUWO_TRIAL_BYTES) {
    return { ok: false, reason: '命中酷我181KB试听提示音' }
  }
  if (totalBytes > 0 && totalBytes < 250000 && (targetSec === 0 || targetSec >= 30)) {
    return { ok: false, reason: `音频过小(${totalBytes}B)` }
  }

  return { ok: true, finalUrl: url }
}

async function resolveKwFromBackend(songmid, musicInfo, requestedQuality) {
  const mid = String(songmid || '').replace(/^MUSIC_/i, '').trim()
  if (!mid) throw new Error('缺少酷我 songmid')

  ensureToken()
  const targetSec = parseIntervalSec(musicInfo?.interval || '')
  const tryQualities = QUALITY_FALLBACK[requestedQuality] || ['128k', '320k']
  let lastErr = ''

  for (const q of tryQualities) {
    for (const domain of XH_DOMAINS) {
      const qs = [
        'source=kw',
        `songmid=${encodeURIComponent(mid)}`,
        `quality=${encodeURIComponent(q)}`,
        `name=${encodeURIComponent(musicInfo?.name || '')}`,
        `singer=${encodeURIComponent(musicInfo?.singer || '')}`,
      ].join('&')
      const apiUrl = `https://${domain}/lx/api/?${qs}`
      try {
        const resp = await httpRequest(apiUrl, {
          headers: {
            'User-Agent': 'lx-music',
            'X-Token': userToken,
            'X-Client': clientHeader,
          },
          timeout: 7000,
        })
        if (resp.statusCode !== 200) {
          lastErr = `后端(${domain}) HTTP ${resp.statusCode}`
          continue
        }
        const data = safeJson(resp.body)
        if (!data || data.code !== 200 || !data.url) {
          lastErr = (data && data.msg) || '后端未返回播放地址'
          continue
        }
        // 拒绝需要解密代理的加密无损格式（mflac/mgg + ekey）
        if (data.ekey || /[?&]ekey=/i.test(data.url) || /\.(mflac|mgg)(\?|$)/i.test(data.url)) {
          lastErr = '加密无损已跳过，自动降级'
          break
        }
        const url = String(data.url).trim()
        const check = await verifyPlayableUrl(url, targetSec)
        if (!check.ok) {
          lastErr = check.reason
          // 主后端已正常返回但音频为试听/403，不必重复请求同源镜像域名
          break
        }
        return check.finalUrl || url
      } catch (e) {
        lastErr = e.message || String(e)
      }
    }
  }
  throw new Error(lastErr || '酷我通道解析失败')
}

/* ==================== 通道 2：酷我全量搜索（跨平台原唱匹配） ==================== */

async function searchKuwo(keyword, limit = 15) {
  const url = `http://search.kuwo.cn/r.s?client=kt&all=${encodeURIComponent(keyword)}&pn=0&rn=${limit}&uid=794762570&ver=kwplayer_ar_9.2.2.1&vipver=1&show_copyright_off=1&newver=1&ft=music&cluster=0&strategy=2012&encoding=utf8&rformat=json&vermerge=1&mobi=1&issubtitle=1`
  const resp = await httpRequest(url, {
    headers: { 'User-Agent': KW_UA, Referer: 'http://www.kuwo.cn/' },
    timeout: 8000,
  })
  let data = safeJson(resp.body)
  if (!data) {
    // 兼容酷我偶发单引号非标准 JSON
    const txt = bodyToString(resp.body).replace(/'/g, '"')
    try { data = JSON.parse(txt) } catch (e) { return [] }
  }
  const list = Array.isArray(data?.abslist) ? data.abslist : []
  return list
    .map((item) => {
      const mid = String(item.MUSICRID || '').replace(/^MUSIC_/i, '').trim()
      const title = decodeEntities(item.SONGNAME || item.NAME || '')
      const artist = decodeEntities(item.ARTIST || '')
      const duration = parseInt(item.DURATION || '0', 10) || 0
      return mid && title ? { mid, title, artist, duration } : null
    })
    .filter(Boolean)
}

async function findKuwoCandidates(name, singer, interval) {
  const rawName = decodeEntities(name)
  const cleanName = stripBrackets(rawName)
  const mainSinger = splitSingers(singer)[0] || ''
  const targetSec = parseIntervalSec(interval)

  const queries = []
  const addQuery = (q) => {
    const s = q.trim()
    if (s && !queries.includes(s)) queries.push(s)
  }
  if (mainSinger) {
    addQuery(`${rawName} ${mainSinger}`)
    if (cleanName !== rawName) addQuery(`${cleanName} ${mainSinger}`)
  }
  addQuery(cleanName)

  const byMid = new Map()
  for (const q of queries) {
    try {
      const items = await searchKuwo(q, 12)
      for (const it of items) {
        if (!byMid.has(it.mid)) byMid.set(it.mid, it)
      }
      // 第一轮若已经找到高分精准原唱，不再发额外搜索请求
      let bestNow = -100
      for (const it of byMid.values()) {
        const sc = scoreCandidate(rawName, singer, targetSec, it.title, it.artist, it.duration)
        if (sc > bestNow) bestNow = sc
      }
      if (bestNow >= 60) break
    } catch (e) {}
  }

  const ranked = []
  for (const it of byMid.values()) {
    const score = scoreCandidate(rawName, singer, targetSec, it.title, it.artist, it.duration)
    if (score >= 30) ranked.push({ ...it, score })
  }
  ranked.sort((a, b) => b.score - a.score)
  return ranked
}

/* ==================== 通道 3：增强版歌曲宝 ==================== */

function parseGqbTitleArtist(raw) {
  const s = decodeEntities(raw)
  const m = /^(.+?)\s+[-—–]\s+(.+)$/.exec(s)
  if (m) return { title: m[1].trim(), artist: m[2].trim() }
  return { title: s, artist: '' }
}

function sliceGqbResultRegion(html) {
  const hrefPos = html.search(/href\s*=\s*["'][^"']*\/music\/\d+/i)
  if (hrefPos === -1) return ''
  let start = hrefPos
  const tagOpen = html.lastIndexOf('<a', hrefPos)
  const nearestEnd = html.lastIndexOf('>', hrefPos)
  if (tagOpen !== -1 && tagOpen > nearestEnd) start = tagOpen

  const stopMarks = [
    /id=["']guess-section["']/i,
    /id=["']search-notfound-btn["']/i,
    /class=["']card mb-3 guess-music-section/i,
    /<script[^>]*>\s*window\.appData/i,
    /<footer/i,
  ]
  let end = html.length
  for (const mark of stopMarks) {
    const m = mark.exec(html)
    if (m && m.index > start) end = Math.min(end, m.index)
  }
  return html.slice(start, end)
}

function parseGqbHtml(html) {
  const scope = sliceGqbResultRegion(html) || html
  const songs = []
  const seen = new Set()

  // 方式 A：定位所有 /music/{id} 锚点并分别解析 span/small 或 title 属性
  const anchorRe = /<a\b[^>]*href=["'](?:https?:\/\/[^"']*)?\/music\/(\d+)["'][^>]*>/gi
  const anchors = []
  let m
  while ((m = anchorRe.exec(scope)) !== null) {
    anchors.push({ id: m[1], tag: m[0], index: m.index })
  }

  for (let i = 0; i < anchors.length; i++) {
    const { id, tag, index } = anchors[i]
    if (seen.has(id)) continue
    const nextIdx = i + 1 < anchors.length ? anchors[i + 1].index : Math.min(scope.length, index + 2000)
    const block = scope.slice(index, nextIdx)

    let title = ''
    let artist = ''
    const titleAttr = /\btitle=["']([^"']+)["']/i.exec(tag)
    if (titleAttr) {
      const parsed = parseGqbTitleArtist(titleAttr[1])
      title = parsed.title
      artist = parsed.artist
    }
    if (!title) {
      const sp = /<span[^>]*class="[^"]*text-primary[^"]*"[^>]*>([\s\S]*?)<\/span>/i.exec(block)
      if (sp) title = decodeEntities(sp[1].replace(/<[^>]*>/g, ''))
    }
    if (!artist) {
      const sm = /<small[^>]*class="[^"]*text-jade[^"]*"[^>]*>([\s\S]*?)<\/small>/i.exec(block)
      if (sm) artist = decodeEntities(sm[1].replace(/<[^>]*>/g, ''))
    }
    if (!title) continue
    seen.add(id)
    songs.push({ id, title, artist })
  }
  return songs
}

async function searchGqbFastSuggest(keyword) {
  const resp = await httpRequest(`${GQB_BASE}/api/pre-s`, {
    method: 'POST',
    useCookies: true,
    headers: {
      'User-Agent': GQB_UA,
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      'X-Requested-With': 'XMLHttpRequest',
      'Origin': GQB_BASE,
      'Referer': `${GQB_BASE}/`,
    },
    form: { keyword },
    timeout: 6000,
  })
  if (resp.statusCode !== 200) return []
  const data = safeJson(resp.body)
  const container = data?.data?.data || data?.data || {}
  const group1 = Array.isArray(container['1']) ? container['1'] : []
  const out = []
  const seen = new Set()
  for (const item of group1) {
    const id = String(item?.business_key || '').trim()
    if (!/^\d+$/.test(id) || seen.has(id)) continue
    seen.add(id)
    const kwText = decodeEntities(item?.keyword || '')
    const parts = kwText.split(/\s+/)
    // pre-s 返回格式通常为 "歌名 歌手"
    const title = parts.length >= 2 ? parts.slice(0, -1).join(' ') : kwText
    const artist = parts.length >= 2 ? parts[parts.length - 1] : ''
    out.push({ id, title, artist, rawLabel: kwText })
  }
  return out
}

async function searchGqbHtmlPage(keyword) {
  const resp = await httpRequest(`${GQB_BASE}/s/${encodeURIComponent(keyword)}`, {
    useCookies: true,
    headers: {
      'User-Agent': GQB_UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      'Referer': `${GQB_BASE}/`,
    },
    timeout: 12000,
  })
  if (resp.statusCode !== 200) return []
  return parseGqbHtml(bodyToString(resp.body))
}

async function convertKuwoAntiserverIfNeeded(playUrl) {
  if (!playUrl || !playUrl.includes('antiserver.kuwo.cn')) return playUrl
  let convUrl = playUrl
  if (/[?&]type=[^&]+/i.test(convUrl)) {
    convUrl = convUrl.replace(/([?&]type=)[^&]+/i, '$1convert_url3')
  } else {
    convUrl += (convUrl.includes('?') ? '&' : '?') + 'type=convert_url3'
  }
  const resp = await httpRequest(convUrl, {
    headers: { 'User-Agent': GQB_UA },
    timeout: 8000,
  })
  const txt = bodyToString(resp.body).trim()
  const json = safeJson(txt) || (() => {
    const m = /\{[\s\S]*\}/.exec(txt)
    if (!m) return null
    try { return JSON.parse(m[0]) } catch (e) { return null }
  })()
  if (json && json.code === 200 && json.url) return String(json.url).trim()
  if (/^https?:\/\//i.test(txt)) return txt
  throw new Error('歌曲宝中转链接转换失败')
}

async function fetchGqbPlayUrlById(songId, allowTrial = false) {
  const detailResp = await httpRequest(`${GQB_BASE}/music/${songId}`, {
    useCookies: true,
    headers: {
      'User-Agent': GQB_UA,
      'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      'Referer': `${GQB_BASE}/`,
    },
    timeout: 12000,
  })
  if (detailResp.statusCode !== 200) throw new Error(`歌曲宝详情页 HTTP ${detailResp.statusCode}`)
  const html = bodyToString(detailResp.body)
  const m = /window\.appData\s*=\s*JSON\.parse\('([\s\S]+?)'\)/.exec(html)
  if (!m) throw new Error('歌曲宝页面解析失败')

  const raw = m[1]
    .replace(/\\u0022/g, '"')
    .replace(/\\u0027/g, "'")
    .replace(/\\\//g, '/')
  let appData
  try {
    appData = JSON.parse(raw)
  } catch (e) {
    throw new Error('歌曲宝 appData 解析失败')
  }
  if (!allowTrial && appData.mp3_type === 1) {
    const err = new Error('仅30秒试听版')
    err.isTrial = true
    throw err
  }
  if (!appData.play_id) throw new Error('歌曲宝缺少 play_id')

  const playResp = await httpRequest(`${GQB_BASE}/member/common-play-url`, {
    method: 'POST',
    useCookies: true,
    headers: {
      'User-Agent': GQB_UA,
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      'X-Requested-With': 'XMLHttpRequest',
      'Origin': GQB_BASE,
      'Referer': `${GQB_BASE}/music/${songId}`,
    },
    form: {
      id: appData.play_id,
      purpose: 'play',
    },
    timeout: 12000,
  })
  const data = safeJson(playResp.body)
  if (!data) throw new Error(`歌曲宝返回异常(HTTP ${playResp.statusCode})`)

  // 遇到验证码或配额耗尽，标记为站点硬限制，避免反复请求
  if (data.code === 2 || data.code === 3 || data.code === 4) {
    const err = new Error(data.msg || '歌曲宝需要验证或今日配额已用完')
    err.fatalSiteLimit = true
    throw err
  }
  if (data.code !== 1 || !data.data?.url) {
    throw new Error(data.msg || data.message || '歌曲宝未返回播放地址')
  }
  const finalUrl = await convertKuwoAntiserverIfNeeded(String(data.data.url).replace(/\\\//g, '/').trim())
  const check = await verifyPlayableUrl(finalUrl, 0)
  if (!check.ok) {
    throw new Error(`歌曲宝音频不可用(${check.reason})`)
  }
  return check.finalUrl || finalUrl
}

async function resolveViaGequbao(name, singer, interval) {
  const rawName = decodeEntities(name)
  const cleanName = stripBrackets(rawName)
  const mainSinger = splitSingers(singer)[0] || ''
  const targetSec = parseIntervalSec(interval)

  const candidatesMap = new Map()
  const addCands = (list) => {
    for (const c of list) {
      if (!candidatesMap.has(c.id)) candidatesMap.set(c.id, c)
    }
  }

  // 1) 快速 JSON 联想通道（~300ms）
  const suggestKw = mainSinger ? `${cleanName} ${mainSinger}` : cleanName
  try {
    const fastList = await searchGqbFastSuggest(suggestKw)
    addCands(fastList)
  } catch (e) {}

  // 检查快速通道是否已有高质量精确命中
  const rankCandidates = () => {
    const arr = []
    for (const c of candidatesMap.values()) {
      let sc = scoreCandidate(rawName, singer, targetSec, c.title, c.artist, 0)
      // 兼容 pre-s 把歌名和歌手拼在 rawLabel 里的情况
      if (c.rawLabel && sc < 40) {
        const nLabel = norm(c.rawLabel)
        const nName = norm(cleanName)
        const nSinger = norm(mainSinger)
        const labelLower = c.rawLabel.toLowerCase()
        const targetLower = rawName.toLowerCase()
        const hasUnwantedTag = BAD_TAGS.some((t) => labelLower.includes(t) && !targetLower.includes(t))
        if (nName && nLabel.includes(nName) && (!nSinger || nLabel.includes(nSinger)) && !hasUnwantedTag) {
          sc = Math.max(sc, nSinger ? 52 : 35)
        }
      }
      if (sc >= 20) arr.push({ ...c, score: sc })
    }
    arr.sort((a, b) => b.score - a.score)
    return arr
  }

  let ranked = rankCandidates()

  // 2) 快速通道没命中高分时，走 HTML 搜索页（按清洗后的多变体查询，跳过括号 404 陷阱）
  if (!ranked.length || ranked[0].score < 50) {
    const htmlQueries = []
    const pushQ = (q) => {
      const s = q.trim()
      if (s && !htmlQueries.includes(s)) htmlQueries.push(s)
    }
    if (mainSinger) pushQ(`${cleanName} ${mainSinger}`)
    pushQ(cleanName)
    if (rawName !== cleanName && mainSinger) pushQ(`${rawName} ${mainSinger}`)

    for (const q of htmlQueries) {
      try {
        const list = await searchGqbHtmlPage(q)
        addCands(list)
        ranked = rankCandidates()
        if (ranked.length && ranked[0].score >= 50) break
      } catch (e) {}
    }
  }

  if (!ranked.length) {
    throw new Error(`歌曲宝未找到: ${cleanName}`)
  }

  // 3) 依次尝试 Top 3 候选，自动跳过 30秒试听 / 无链接条目
  const topN = ranked.slice(0, 3)
  let lastErr = ''
  for (const cand of topN) {
    try {
      return await fetchGqbPlayUrlById(cand.id, false)
    } catch (e) {
      lastErr = e.message || String(e)
      if (e.fatalSiteLimit) throw e
    }
  }
  throw new Error(lastErr || `歌曲宝解析失败: ${cleanName}`)
}

/* ==================== 主路由：智能双通道调度 ==================== */

async function handleMusicUrl(source, musicInfo, quality) {
  const name = musicInfo?.name || ''
  const singer = musicInfo?.singer || musicInfo?.artist || ''
  const songmid = musicInfo?.songmid || musicInfo?.id || ''
  const interval = musicInfo?.interval || ''
  const q = QUALITYS.includes(quality) ? quality : '128k'

  const cacheKey = `${source}:${songmid}:${norm(name)}:${norm(singer)}:${q}`
  const cached = getCache(cacheKey)
  if (cached) return cached

  const errors = []

  // 分支 A：酷我源 —— 已有精确 songmid，优先直解（~0.5s，零匹配误差）
  if (source === 'kw') {
    if (songmid) {
      try {
        const url = await resolveKwFromBackend(songmid, musicInfo, q)
        setCache(cacheKey, url)
        return url
      } catch (e) {
        errors.push(`酷我直解: ${e.message}`)
      }
    }
    try {
      const url = await resolveViaGequbao(name, singer, interval)
      setCache(cacheKey, url)
      return url
    } catch (e) {
      errors.push(`歌曲宝: ${e.message}`)
    }
    throw new Error(errors.join(' | '))
  }

  // 分支 B：QQ / 网易 / 酷狗 / 咪咕 —— 先跨平台搜酷我原唱直解，再回退增强版歌曲宝
  let kwCandidates = []
  try {
    kwCandidates = await findKuwoCandidates(name, singer, interval)
  } catch (e) {
    errors.push(`酷我检索: ${e.message}`)
  }

  // 1) 高置信度原唱命中（score >= 48）：直接走酷我后端（<1s，无配额/验证码，支持外文冷门歌）
  const highKw = kwCandidates.filter((c) => c.score >= 48).slice(0, 2)
  for (const cand of highKw) {
    try {
      const url = await resolveKwFromBackend(cand.mid, { name: cand.title, singer: cand.artist }, q)
      setCache(cacheKey, url)
      return url
    } catch (e) {
      errors.push(`酷我(${cand.mid}): ${e.message}`)
    }
  }

  // 2) 回退增强版歌曲宝（补齐酷我未命中或解析失败的曲目）
  try {
    const url = await resolveViaGequbao(name, singer, interval)
    setCache(cacheKey, url)
    return url
  } catch (e) {
    errors.push(`歌曲宝: ${e.message}`)
  }

  // 3) 最终兜底：若酷我检索有次优候选（score 30~47），最后尝试一次
  const fallbackKw = kwCandidates.filter((c) => c.score >= 30 && c.score < 48).slice(0, 1)
  for (const cand of fallbackKw) {
    try {
      const url = await resolveKwFromBackend(cand.mid, { name: cand.title, singer: cand.artist }, q)
      setCache(cacheKey, url)
      return url
    } catch (e) {
      errors.push(`酷我兜底(${cand.mid}): ${e.message}`)
    }
  }

  throw new Error(errors.join(' | ') || '未找到可播放资源')
}

/* ==================== LX 注册与初始化 ==================== */

const mkSource = (name) => ({
  name,
  type: 'music',
  actions: ['musicUrl'],
  qualitys: QUALITYS,
})

const sources = {
  kw: mkSource('混合源-酷我'),
  tx: mkSource('混合源-QQ'),
  wy: mkSource('混合源-网易'),
  kg: mkSource('混合源-酷狗'),
  mg: mkSource('混合源-咪咕'),
}

on(EVENT_NAMES.request, async ({ source, action, info }) => {
  if (action === 'musicUrl') {
    return handleMusicUrl(source, info?.musicInfo || {}, info?.type || '128k')
  }
  throw new Error('不支持的操作: ' + action)
})

ensureToken()
send(EVENT_NAMES.inited, { openDevTools: false, sources })
fetchIpSilently()
