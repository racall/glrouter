if (window.__cbLoaded || new URLSearchParams(location.search).has('stock')) return
window.__cbLoaded = true
const q = (s, e = document) => e.querySelector(s),
  esc = (s) => String(s ?? '').replace(/[&<>"']/g, (x) => '&#' + x.charCodeAt(0) + ';')
const ico = (n) => icons[n] || '',
  div = (s, c = '') => '<div class="' + c + '">' + s + '</div>',
  row = (a, b) => div(a + b, 'row'),
  flex = (s, c = '') => div(s, 'flex ' + c),
  section = (s, c = '') => '<section class="' + c + '">' + s + '</section>'
const dot = '<i class="dot"></i>',
  badge = (s, good = true) =>
    '<span class="badge ' + (good ? '' : 'mutedgray') + '">' + (good ? dot : '') + esc(s) + '</span>',
  title = (i, s, end = '') => row('<h2 class="flex">' + ico(i) + s + '</h2>', end),
  pair = (k, v) => div(k + '<b>' + esc(v) + '</b>', 'pair')
const btn = (key, txt, i = '', c = '', disabled = false) =>
  '<button type="button" data-do="' +
  key +
  '" class="btn ' +
  c +
  '" ' +
  (disabled ? 'disabled' : '') +
  '>' +
  ico(i) +
  txt +
  '</button>'
const duration = (v) =>
  v == null
    ? '—'
    : Math.floor(v / 86400) +
      ' 天 ' +
      Math.floor((v % 86400) / 3600) +
      ' 时 ' +
      Math.floor((v % 3600) / 60) +
      ' 分'
const fmt = (n) =>
  n == null
    ? '—'
    : n > 1073741824
      ? (n / 1073741824).toFixed(2) + ' GiB'
      : n > 1048576
        ? (n / 1048576).toFixed(1) + ' MiB'
        : (n / 1024).toFixed(1) + ' KiB'
const statusNames = { global: '全局', rule: '规则', direct: '直连' },
  pages = { home: '设备总览', core: '核心管理', nodes: '订阅与节点', edit: '配置编辑', dashboard: '控制面板' }
function panelUrl() {
  return new URL('/dashboard/', location.origin).href
}
const css = document.createElement('style')
css.textContent = themeCSS
document.head.append(css)
const media = matchMedia('(prefers-color-scheme: dark)')
let theme = localStorage.getItem('cb.theme') || 'dark',
  night,
  darkLink,
  host,
  root,
  frame,
  active = '',
  menuEl,
  info,
  old,
  edit,
  dialog,
  busy = false,
  timer,
  serial = 0,
  polling = false,
  dirty = false,
  crumb = 0,
  notice = '',
  series = [],
  lastRate,
  hiddenCloud
const safe = ['http:', 'https:'].includes(location.protocol)
function appearance() {
  night = theme === 'dark' || (theme === 'auto' && media.matches)
  document.documentElement.classList.toggle('cb-night', night)
  document.documentElement.classList.toggle('cb-day', !night)
  if (!darkLink) {
    darkLink = document.createElement('link')
    darkLink.rel = 'stylesheet'
    darkLink.id = 'cb-vendor'
    document.head.append(darkLink)
  }
  let path = '/theme/' + (night ? 'dark' : 'default') + '/index.css'
  if (darkLink.getAttribute('href') !== path) darkLink.href = path
  document.querySelectorAll('[data-theme-cb]').forEach((el) => {
    el.classList.toggle('on', el.dataset.themeCb === theme)
    el.setAttribute('aria-pressed', String(el.dataset.themeCb === theme))
  })
  edit?.monaco?.appearance(night)
  if (frame) frame.classList.toggle('dark', night)
}
media.addEventListener?.('change', appearance)
async function rpc(name, args = {}, signal) {
  const sid = decodeURIComponent(document.cookie.match(/(?:^|;\s*)Admin-Token=([^;]+)/)?.[1] || '')
  if (!sid) throw Error('请先登录管理员面板。')

  const res = await fetch('/rpc', {
    method: 'POST', signal,
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Carbon-Action': '1' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: ++serial,
      method: 'call',
      params: [sid, 'carbon', name, args],
    }),
  })
  const j = await res.json()
  if (!j.result?.ok) throw Error(j.result?.message || '无法读取服务。请检查管理登录状态。')
  return j.result
}
function choose(title, detail, choices) {
  return new Promise((resolve) => {
    if (dialog) return resolve(null)
    const mask = document.createElement('div')
    mask.className = 'mask'
    mask.innerHTML = section(
      '<h2>' +
        esc(title) +
        '</h2><p>' +
        esc(detail) +
        '</p>' +
        flex(choices.map(([k, s, style]) => btn(k, esc(s), '', style || '')).join('')),
    )
    mask.setAttribute('role', 'dialog')
    mask.setAttribute('aria-modal', 'true')
    dialog = mask
    const done = (k) => {
      mask.remove()
      dialog = null
      resolve(k)
    }
    mask.onclick = (e) => {
      e.stopPropagation()
      let b = e.target.closest('button')
      if (b) done(b.dataset.do)
    }
    mask.onkeydown = (e) => {
      if (e.key === 'Escape') done(null)
    }
    frame.append(mask)
    q('button', mask).focus()
  })
}
async function ask(h, s, yes = '确认', no = '取消') {
  return (
    (await choose(h, s, [
      ['cancel', no],
      ['yes', yes, 'primary'],
    ])) === 'yes'
  )
}
const error = (e) => choose('提示', e.message || String(e), [['dismiss', '知道了', 'primary']])
