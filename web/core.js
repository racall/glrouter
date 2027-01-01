function core(s) {
  const updating=!!s.coreUpdate?.busy
  const changed = s.saved !== s.active
  const id = flex(
    div(ico('box'), 'cube') +
      div(
        flex('<h2>sing-box</h2>' + badge(s.running ? '运行中' : '已停止', false)) +
          '<small>'+esc(coreLabel(s))+'　·　ARM64</small>',
      ),
    'engine',
  )
  const controls = flex(
    updateBtn(s) +
    (s.firstRun&&!s.savedCount ? btn('nodes','添加节点','server','primary') : s.running ? btn('restart', '重启', 'refresh-cw','',updating) : btn('start', '开启', 'power', 'primary',updating)) +
      (s.enabled ? btn('stop-direct', '关闭', 'power', 'stop',updating||s.pending) : ''),
    'actions',
  )
  const metric = (i, k, v) => div(flex(ico(i) + k, 'muted') + div(esc(v), 'value'), 'valuebox')
  const readout = div(
    metric('clock-3', '运行时间', duration(s.age)) +
      metric('cpu', 'CPU 占用', s.use == null ? '—' : s.use + '%') +
      metric('memory-stick', '内存占用', s.rss ? fmt(s.rss * 1024) : '—'),
    'readings',
  )
  const top = section(
    row(id, controls) +
      '<div id="core-progress">'+updateNotice(s.coreUpdate)+'</div>' +
      readout +
      (s.running?div('当前线路<b class="current-path"><span>'+esc(statusNames[s.mode]+' · '+(s.selected||'—'))+'</span><span id="current-delay">'+esc(currentDelay(s))+'</span></b>','pair'):'') +
      row(
        flex(
          ico('circle-help') + (s.enabled ? '已启用，设备重启后自动运行' : s.guard?'已停用，断网保护仍生效':'已关闭代理，使用原厂网络直连'),
          'muted',
        ),
        s.guard ? badge('直连防护已加载',false) : badge(s.enabled?'防护未加载':'直连', false),
      ),
    'enginepanel',
  )
  const config = section(
    title(
      'file-check',
      '配置状态',
      changed
        ? '<span class="badge amber">待重载</span>'
        : badge(s.running ? '已生效' : '已保存', false),
    ) +
      div(
        profileChoice(s),
        'filename',
      ) +
      pair('运行版本', s.running ? s.active.slice(0, 9) : '—') +
      pair('已保存版本', s.saved.slice(0, 9)) +
      flex(
          btn('edit', '配置编辑', 'file-pen-line') +
          btn('reload', changed?'应用已保存配置':'重载配置', 'rotate-ccw', changed ? 'primary' : 'tint', !s.enabled||updating),
        'profile-controls',
      ),
    'detail',
  )
  const health = section(
    title('shield-check', '服务检查') +
      [
        ['server', '核心进程', s.running ? '运行中' : '已停止'],
        ['route', '转发保护', s.guard ? '已加载' : '未加载'],
        ['globe', '透明代理规则', s.hooks ? '已加载' : '未加载'],
        ['panel-top', '控制面板', s.running ? '可打开' : '不可用'],
      ]
        .map(([ic, l, v]) =>
          div(
            flex(ico(ic) + l) + flex(v, 'muted'),
            'row service',
          ),
        )
        .join('') +
      div('仅检查本机规则，未检测节点连通性。' + (s.guard ? '受管 IPv6 外网转发已阻断。' : ''), 'checktime'),
    'detail',
  )
  return (
    top +
    div(config + health, 'details') +
    (s.firstRun?div('代理尚未开启，当前使用原厂网络。'+(s.savedCount?'开启后使用默认配置中的首个节点。':'请先添加订阅或节点。'),'notice amber'):'') +
    (s.enabled && !s.running && !updating
      ? div('核心异常，原选定节点保持不变。请检查配置或尝试重启。', 'notice amber')
      : '') +
    (s.enabled && s.mode !== 'global'
      ? div('当前使用' + statusNames[s.mode] + '模式，直连请求会使用真实出口。', 'notice amber')
      : '')
  )
}
