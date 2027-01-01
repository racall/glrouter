function compact(i, label, sub, end, c = '') {
  return div(
    div(ico(i), 'softicon ' + c) +
      div('<h3>' + esc(label) + '</h3><small>' + esc(sub) + '</small>') +
      div(end, 'r'),
    'item',
  )
}
function gauge(v, u, name, sub, color, pct = v) {
  const action=name==='CPU 使用率'?'cpu':name==='内存占用'?'rss':''
  const content=
    '<svg viewBox="0 0 120 110">' +
      [100, Math.min(100, Math.max(0, pct || 0))]
        .map(
          (val, k) =>
            '<circle cx="60" cy="59" r="49" fill="none" stroke="' +
            (k ? color : 'var(--low)') +
            '" stroke-width="9.5" pathLength="100" stroke-dasharray="' +
            0.75 * val +
            ' 110" stroke-linecap="round" transform="rotate(135 60 59)"/>',
        )
        .join('') +
      '</svg>' +
      div(v + '<span class="unit">' + u + '</span>', 'dialval') +
      '<h3>' +
      name +
      '</h3><small>' +
      sub +
      '</small>'
  return action?'<button type="button" class="dial dial-link" aria-label="按'+name+'查看进程" data-do="process:'+action+'">'+content+'</button>':div(content,'dial')
}
function traffic() {
  const max = Math.max(0.1, ...series.flat()) * 1.15
  let paths = ''
  for (let k = 0; k < 2; k++) {
    let d = series
      .map(
        (r, i) => (i ? 'L' : 'M') + (635 - (series.length - 1 - i) * 10) + ' ' + (159 - (143 * r[k]) / max),
      )
      .join(' ')
    let c = k ? 'var(--up)' : 'var(--a)'
    paths +=
      '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-linecap="round" stroke-width="2.5"/>'
  }
  return section(
    title(
      'chart-no-axes-combined',
      active === 'home' ? 'WAN 实时流量' : '核心实时流量',
      '<small>近 2 分钟</small>',
    ) +
      div(
        ['下载', '上传']
          .map((s, i) =>
            div(
              '<i class="key" style="background:var(--' +
                (i ? 'up' : 'a') +
                ')"></i><small>' +
                s +
                '</small><b>' +
                (lastRate ? lastRate[i].toFixed(2) : '—') +
                '</b><small>Mbps</small>',
              'rate',
            ),
          )
          .join(''),
        'rates',
      ) +
      '<svg class="chart" viewBox="0 0 655 187">' +
      [0, 1, 2, 3]
        .map(
          (i) =>
            '<path stroke="var(--border)" stroke-dasharray="5 5" d="M22 ' + (16 + i * 47.7) + 'H636"/>',
        )
        .join('') +
      paths +
      '<text x="18" y="181" fill="var(--m)" font-size="12">-120 s</text><text x="605" y="181" font-size="12" fill="var(--m)">现在</text></svg>',
    'spark',
  )
}
function home(s) {
  const u = s.sys
  const dev = section(
    product +
      badge(u.wan ? '已联网' : '未连接', !!u.wan) +
      '<h2>Beryl 7</h2>' +
      div('GL-MT3600BE', 'model') +
      div(
        '<div><small>固件版本</small><b>4.9.2</b></div><div><small>运行时间</small><b>' +
          duration(u.up) +
          '</b></div>',
        'stats row',
      ),
    'device',
  )
  const meters = section(
    title('activity', '系统资源',btn('process:cpu','进程','chevron-right','inspect-open')) +
      div(
        gauge(s.cpu ?? '—', '%', 'CPU 使用率', '4 核 · 2.0 GHz', 'var(--a)', s.cpu || 0) +
          gauge(
            Math.round(100 * (1 - u.avail / u.mem)),
            '%',
            '内存占用',
            '可用 ' + fmt(u.avail * 1024),
            'var(--up)',
          ) +
          gauge(u.temp ? Math.round(u.temp / 1000) : '—', '°C', 'CPU 温度', 'SoC', 'var(--warn)'),
        'dials',
      ),
    'resource',
  )
  const network = section(
    title('globe', '网络连接') +
      compact(
        'ethernet-port',
        '有线网络',
        'WAN · eth0',
        badge(u.wan ? '已连接' : '未连接', !!u.wan),
        'teal',
      ) +
      div('', 'gline') +
      pair('WAN 地址', u.wan || '—') +
      pair('LAN 地址', u.lan || '—') +
      btn('internet', '网络详情', 'arrow-right', 'tint'),
    'net',
  )
  const wifi = section(
    title('wifi', '无线网络') +
      u.wlan
        .map((n, i) =>
          compact(
            'wifi',
            n.ssid,
            i ? '5 GHz' : '2.4 GHz',
            badge(n.on ? '已开启' : '已关闭', n.on),
            i ? 'teal' : '',
          ),
        )
        .join(''),
  )
  const clients = section(
    title('monitor-smartphone', '客户端') +
      div(u.clients + '<span>台近期活跃</span>', 'num') +
      div('按局域网邻居记录统计', 'note') +
      btn('clients', '查看客户端', 'arrow-right', 'tint'),
  )
  const proxy = section(
    title('orbit', '代理') +
      compact('box', 'sing-box', coreLabel(s), badge(s.running ? '运行中' : '已停止', false)) +
      pair('线路', s.running ? statusNames[s.mode]+' · '+(s.selected||'—') : s.guard ? '断网保护' : '未接管') +
      btn('core', '核心管理', 'arrow-right', 'tint'),
  )
  return div(dev + meters, 'one') + div(traffic() + network, 'two') + div(wifi + clients + proxy, 'three')
}
