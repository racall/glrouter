const seg = (values, selected, prefix) =>
  div(
    Object.entries(values)
      .map(
        ([k, l]) =>
          '<button data-do="' +
          prefix +
          k +
          '" class="' +
          (selected === k ? 'on' : '') +
          '">' +
          l +
          '</button>',
      )
      .join(''),
    'seg',
  )
const show = (html) => (q('#content', root).innerHTML = html)
function heading() {
  frame.innerHTML =
    '<header class="row">' +
    flex(
      (active === 'core' || active === 'nodes' || active === 'edit'
        ? '<span class="parent">代理</span>' + ico('chevron-right')
        : '') +
        '<h1>' +
        pages[active] +
        '</h1>',
      'crumb',
    ) +
    flex(
      active === 'home'
        ? btn('core', '核心管理', 'box')
        : active === 'core'
          ? btn('dashboard', '控制面板', 'external-link', '', info && !info.running)
          : btn('core', '核心管理', 'box'),
      'tools',
    ) +
    '</header><div id="protection" role="status"></div><div id="msg"></div><div id="content"></div>'
  if (notice) message(notice)
}
let noticeTimer
function message(s) {
  clearTimeout(noticeTimer)
  if (s && active === 'edit')
    noticeTimer = setTimeout(() => {
      if (notice === s) message('')
    }, 3600)
  notice = s
  const m = q('#msg', root)
  if (m) {
    m.textContent = s
    m.className = s ? 'panelmsg' : ''
  }
}
