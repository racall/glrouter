// Keep the OEM menu mounted, including its Vue state and original route registrations.
// ?stock=1 bypasses Carbon, so the native recovery path always remains available.
// Retain the original GL elements, links, keyboard order and active state.
function systemGroups(menu) {
  const system = [...menu.children].find((el) => el.__vue__?.index === 'system')
  const list = system?.querySelector('.el-menu-item-group > ul')
  if (!list) return
  const groups = [
    ['overview', 'logview', 'admin-password'],
    ['glinjector', 'timezone', 'timedtask', 'btnsettings'],
    ['advanced', 'upgrade', 'reset'],
  ]
  const items = [...list.children]
  const byKey = new Map(items.map((item) => [item.__vue__?.index, item]))
  const ordered = groups.flat().map((key) => byKey.get(key))
  if (ordered.some((el) => !el)) return
  for (const key of ['glinjector', 'upgrade']) byKey.get(key).setAttribute('data-cb-divider', '')
  if (ordered.every((item, i) => item === items[i])) return
  const fragment = document.createDocumentFragment()
  for (const item of ordered) fragment.append(item)
  list.prepend(fragment)
}
function proxyAnchor(menu) {
  return [...menu.children].find((el) => ['cloud', 'network'].includes(el.__vue__?.index))
}
function filterOptional(menu) {
  systemGroups(menu)
  const optional = {
    system: ['advanced'],
    cloud: ['cloud'],
    flowcontrol: ['dpifeatures', 'flowstatistics', 'contentprotection', 'qos', 'sqm', 'parental-control'],
    applications: ['tailscaleview', 'zerotierview'],
  }
  for (const group of menu.children) {
    const hiddenKeys = optional[group.__vue__?.index]
    if (!Array.isArray(hiddenKeys)) continue
    const items = [...group.querySelectorAll('li.el-menu-item')]
    for (const item of items) item.toggleAttribute('data-cb-optional', hiddenKeys.includes(item.__vue__?.index))
    const empty = items.length > 0 && items.every((x) => x.hasAttribute('data-cb-optional'))
    group.toggleAttribute('data-cb-optional', empty)
  }
}
function install() {
  bindRouter()
  const wrap = q('.home-wrapper'),
    menu = q('.aside-wrapper > ul.el-menu'),
    main = q('.home-wrapper .main-container')
  if (!wrap || !main || !menu) {
    if (host && !host.isConnected) {
      stopFlag()
      clearInterval(timer)
      active = ''
      host = null
      document.body.classList.remove('cb-live', 'cb-custom', 'cb-expanded')
      darkLink?.remove()
      darkLink = null
      document.documentElement.classList.remove('cb-night', 'cb-day')
    }
    return
  }
  if (host?.isConnected && menuEl?.isConnected) {
    const cloud = proxyAnchor(menu)
    if (cloud && menuEl.nextElementSibling !== cloud) menu.insertBefore(menuEl, cloud)
    return
  }
  if (host?.isConnected) host.remove()
  const native = [...menu.children].filter((x) => !x.classList.contains('cb-nav'))
  filterOptional(menu)
  // Leave room for the sticky theme control when opening the last submenu.
  const revealSystem = () => {
    const system = [...menu.children].find((el) => el.__vue__?.index === 'system')
    if (!system?.classList.contains('is-opened')) return
    const rect = system.getBoundingClientRect()
    const limit = Math.min(innerHeight, q('.cb-theme', menu).getBoundingClientRect().top) - 10
    const parent = system.closest('.menu-container')
    const scroller = [system.closest('.aside-wrapper'), parent].find((el) => el.scrollHeight > el.clientHeight + 2)
    if (!scroller || rect.bottom <= limit || rect.width === 0) return
    const top = Math.max(0, scroller.getBoundingClientRect().top) + 6
    scroller.scrollTop += Math.max(0, Math.min(rect.bottom - limit, rect.top - top))
  }
  menu.addEventListener('click', (e) => {
    if (e.target.closest('.el-submenu__title')?.parentElement.__vue__?.index === 'system')
      setTimeout(revealSystem, 380)
  })
  setTimeout(revealSystem, 550)
  const menuObserver = new MutationObserver(() => {
    if (!menu.isConnected) return menuObserver.disconnect()
    filterOptional(menu)
  })
  menuObserver.observe(menu, { childList: true, subtree: true })
  const cloud = native.find((x) => x.__vue__?.index === 'cloud' || x.querySelector('.icon-cloud-services'))
  if (cloud) cloud.classList.add('cb-cloud')
  document.body.classList.add('cb-live')
  menu.querySelectorAll('.cb-nav').forEach((x) => x.remove())
  const nav = (k, i, s, end = '') =>
    '<button type="button" data-cb="' + k + '">' + ico(i) + s + end + '</button>'
  const subItem = (key, label) =>
    '<button type="button" data-cb="' +
    key +
    '"' +
    (key === 'dashboard' ? ' title="在新标签页打开 sing-box Dashboard"' : '') +
    '><span class="menu-title">' +
    label +
    '</span>' +
    (key === 'dashboard'
      ? ico('arrow-up-right').replace('<svg ', '<svg aria-hidden="true" focusable="false" ')
      : '') +
    '</button>'
  const li = (s, anchor) => {
    let el = document.createElement('li')
    el.className = 'cb-nav'
    el.innerHTML = s
    menu.insertBefore(el, anchor || null)
    return el
  }
  li(
    '<div class="cb-brand"><i>' +
      ico('router') +
      '</i><div><b>GL.iNet</b><small>GL-MT3600BE</small></div></div>',
    native[0],
  )
  li(nav('home', 'layout-dashboard', '设备总览'), native[0])
  menuEl = li(
    nav('group', 'orbit', '代理', '<i data-flag></i>' + ico('chevron-down')) +
      div(
        subItem('core', '核心管理') + subItem('nodes', '订阅与节点') + subItem('edit', '配置编辑') + subItem('dashboard', '控制面板'),
        'sub',
      ),
    proxyAnchor(menu) || native[3],
  )
  q('[data-cb=group]', menuEl).setAttribute('aria-expanded', 'true')
  const modeSwitch = div(
    ['dark', 'light', 'auto']
      .map((k, i) => {
        const label = ['深色', '浅色', '跟随系统'][i]
        return (
          '<button type="button" data-theme-cb="' +
          k +
          '" title="' +
          label +
          '" aria-label="' +
          label +
          '">' +
          ico(['moon', 'sun', 'monitor'][i]) +
          '<span>' +
          label +
          '</span></button>'
        )
      })
      .join(''),
    'cb-theme',
  )
  const themeRow = li(modeSwitch)
  const quick = li('', themeRow)
  quick.classList.add('cb-quick')
  const syncLinks = () => {
    const links = [...wrap.querySelectorAll('.hd-right .gli-navbtn[href]')].filter((link) => ['http:', 'https:'].includes(link.protocol))
    if (links.length === quick.childElementCount && quick.firstChild?.source === links[0]) return
    quick.replaceChildren()
    for (const link of links) {
      const button = document.createElement('button')
      button.type = 'button'
      button.source = link
      button.setAttribute('aria-label', link.getAttribute('title') || link.getAttribute('href'))
      if (link.firstElementChild) button.append(link.firstElementChild.cloneNode(false))
      button.onclick = () => {
        if (q('.menu-container.menu-control-show')) q('.hd-right .control')?.click()
        if (link.target === '_gli_iframe') window.open(link.href, '_blank', 'noopener')
        else link.click()
      }
      quick.append(button)
    }
  }
  syncLinks()
  const right = q('.hd-right', wrap)
  if (right) new MutationObserver(syncLinks).observe(right, { childList: true })
  const scrollHeader = () => wrap.classList.toggle('cb-scrolling', main.scrollTop > 3)
  main.addEventListener('scroll', scrollHeader, { passive: true })
  scrollHeader()
  host = document.createElement('div')
  host.className = 'cb-panel'
  main.prepend(host)
  root = host.attachShadow({ mode: 'open' })
  root.innerHTML = '<style>' + styles + '</style><main class="v2"></main>'
  frame = q('main', root)
  // Reuse the validated CSS produced by the OEM personalization panel.
  const syncAppearance = () => {
    if (!host?.isConnected) return
    const bg = q('#_gli_index_')?.sheet?.cssRules?.[0]?.style
    for (const key of ['image','repeat','position','size']) {
      const value = bg?.getPropertyValue('background-' + key)
      if (value) host.style.setProperty('--cb-wall-' + key, value)
    }
    host.classList.toggle('cb-wall', !!bg?.backgroundImage)
    host.classList.toggle('cb-wide', !!q('#_gli_wide_'))
  }
  syncAppearance()
  setTimeout(syncAppearance, 600)
  root.addEventListener('click', (e) => {
    const key = e.target.closest('button')?.dataset.do
    if (key && !dialog) perform(key)
  })
  appearance()
  stopFlag();flagKey=undefined;showFlag('pending');queueFlag(250)
  startPage()
}
document.addEventListener(
  'click',
  (e) => {
    const b = e.target.closest?.('[data-cb],[data-theme-cb]')
    if (b) {
      e.stopPropagation()
      e.preventDefault()
      if (b.dataset.themeCb) {
        theme = b.dataset.themeCb
        localStorage.setItem('cb.theme', theme)
        appearance()
        return
      }
      if (b.dataset.cb === 'group') {
        const sub = q('.sub', menuEl)
        sub.hidden = !sub.hidden
        b.setAttribute('aria-expanded', String(!sub.hidden))
        return
      }
      if (q('.menu-container.menu-control-show')) q('.hd-right .control')?.click()
      go(b.dataset.cb)
      return
    }
  },
  true,
)
window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault()
    e.returnValue = ''
  }
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) load()
})
let queued = false
new MutationObserver(() => {
  if (
    queued ||
    (host?.isConnected && menuEl?.isConnected && ['cloud', 'network'].includes(menuEl.nextElementSibling?.__vue__?.index))
  )
    return
  queued = true
  setTimeout(() => {
    queued = false
    install()
  }, 90)
}).observe(document.body, { subtree: true, childList: true })
install()
