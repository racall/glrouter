async function loadEditor(version = 'saved') {
  const a = await rpc('get_config', { version })
  if (active !== 'edit') return
  document.body.classList.remove('cb-expanded')
  const str = JSON.stringify(JSON.parse(a.content), null, 2)
  edit = { profile:a.profile, ref: a.ref, format: 'json', baseline: version === 'saved' ? { json: str } : {} }
  dirty = version !== 'saved'
  const tool = (key, name, icon) =>
    '<button class="edit-tool" type="button" data-do="' +
    key +
    '" title="' +
    name +
    '" aria-label="' +
    name +
    '">' +
    ico(icon) +
    '<span>' +
    name +
    '</span></button>'
  const file = flex(
    ico('file-braces-corner') + '<h2>config.json</h2><span id="edited"></span>',
    'edit-name',
  )
  const formats = div(seg({ json: 'JSON', yaml: 'YAML' }, 'json', 'fmt:'), 'formats')
  const tools =
    tool('history', '历史版本', 'history') +
    tool('import', '导入', 'upload') +
    tool('export', '导出', 'download') +
    tool('format', '格式化', 'code-xml') +
    tool('help', '说明', 'circle-help') +
    tool('expand', '放大', 'external-link')
  const bar = div(file + formats + flex(tools, 'edit-tools'), 'edit-bar')
  const surface = div(
    '<textarea class="codebox" aria-label="配置内容" autocomplete="off" autocapitalize="off" spellcheck="false" wrap="off"></textarea>',
    'edit-surface',
  )
  const bottom = div(
    div('', 'fstatus') +
      '<span class="cursor"></span>' +
      btn('validate', '检查配置', 'shield-check') +
      btn('save', '保存配置', 'save', 'primary'),
    'edit-bottom',
  )
  show(section(bar + surface + bottom, 'config workbench'))
  const area = q('textarea', root)
  area.value = str
  area.oninput = () => {
    if (edit !== context) return
    dirty = area.value !== context.baseline[context.format]
    editorState(dirty ? '修改尚未保存' : '尚未修改')
  }
  const context = edit
  area.style.display = 'none'
  const frame = document.createElement('iframe')
  frame.title = 'Monaco 配置编辑器'
  frame.className = 'codebox monaco'
  frame.hidden = true
  const status = q('.cursor', root)
  status.className = 'cursor'
  status.textContent = '正在加载 Monaco…'
  area.after(frame)
  frame.onload = () => {
    if (context !== edit || !frame.isConnected) return
    try {
      frame.hidden = false
      context.monaco = frame.contentWindow.setupEditor({
        value: area.value,
        language: edit.format,
        night,
        save: () => {
          if (context === edit) perform('save')
        },
        change: (value) => {
          area.value = value
          area.oninput()
        },
        cursor: (p) => {
          status.textContent = '行 ' + p.lineNumber + '，列 ' + p.column + '　　空格 2　　UTF-8'
        },
      })
      area.style.display = 'none'
      status.textContent = '行 1，列 1　　空格 2　　UTF-8'
    } catch {
      frame.hidden = true
      area.style.display = 'block'
      status.textContent = 'Monaco 未加载，已切换到纯文本编辑'
    }
  }
  frame.srcdoc =
    '<!DOCTYPE html><html lang="zh"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data:; connect-src \'none\'; worker-src \'self\'"><link rel="stylesheet" href="/js/cb-monaco.css"><style>html,body,#ed{margin:0;height:100%;overflow:hidden}</style><body><div id="ed"></div><script src="/js/cb-monaco.js"></script></body></html>'
  editorState(dirty ? '历史版本预览' : '尚未修改')
}
function editorState(s) {
  const area=q('textarea',root)
  const large=new Blob([area.value]).size>131072
  q('[data-do=save]',root).disabled=!dirty||large
  q('.fstatus', root).textContent = large?'超过 128 KiB，无法保存':s
  q('#edited', root).classList.toggle('mark', dirty)
}
async function yamlLib() {
  if (window.jsyaml) return window.jsyaml
  await new Promise((resolve, reject) => {
    const el = document.createElement('script')
    el.src = '/js/carbon-yaml.js'
    el.onload = resolve
    el.onerror = () => reject(Error('YAML 模块加载失败'))
    document.head.append(el)
  })
  return window.jsyaml
}
function parse(src, fmt) {
  if (new Blob([src]).size > 131072) throw Error('文件过大，限制 128 KiB。')
  const obj =
    fmt === 'yaml'
      ? window.jsyaml.load(src, { schema: window.jsyaml.JSON_SCHEMA, maxAliasCount: 0 })
      : JSON.parse(src)
  if (!obj || !Array.isArray(obj.outbounds) || !obj.rules || !obj.log)
    throw Error('请使用本页的节点配置格式。不能直接导入 Clash 订阅文件。')
  return obj
}
const out = (obj, fmt) => (fmt === 'yaml' ? window.jsyaml.dump(obj) : JSON.stringify(obj, null, 2))
async function editorAction(k) {
  const area = q('textarea', root)
  if(k==='save'&&(!dirty||q('[data-do=save]',root).disabled))return
  if (k === 'history') {
    const v = await choose('选择配置', '载入只替换编辑区，保存前不会影响代理。', [
      ['cancel', '取消'],
      ['previous', '上次保存前'],
      ['last', '上次重载前'],
      ['active', '当前配置'],
    ])
    if (v && v !== 'cancel' && (!dirty || (await ask('放弃当前修改？', '未保存的修改将被替换。'))))
      await loadEditor(v)
    return
  }
  if (k === 'help') {
    await choose(
      '配置说明',
      'config.json 是三种模式共用的正式配置。route 和 dns 由系统保护。rules 中的自定义直连列表仅在规则模式生效。规则模式通过所选节点每天更新分流与广告规则。全局和直连均不加载规则集。可编辑节点、日志级别和自定义列表。修改当前节点名称时只需改 tag，重载后仍使用同一线路。Ctrl / ⌘ + S 保存，重载前会再次确认。',
      [['dismiss', '知道了', 'primary']],
    )
    return
  }
  if (k === 'expand') {
    const full = q('.config', root).classList.toggle('editor-full')
    const button = q('[data-do=expand]', root)
    button.title = full ? '还原' : '放大'
    button.setAttribute('aria-label', button.title)
    button.setAttribute('aria-pressed', String(full))
    q('span', button).textContent = button.title
    document.body.classList.toggle('cb-expanded', full)
    return
  }
  if (k === 'import') {
    const f = document.createElement('input')
    f.type = 'file'
    f.accept = '.yaml,.yml,.json'
    f.onchange = async () => {
      try {
        const file = f.files[0]
        if (!file || file.size > 131072) throw Error('请选择不超过 128 KiB 的文件。')
        const fmt = /\.ya?ml$/i.test(file.name) ? 'yaml' : 'json'
        if (fmt === 'yaml') await yamlLib()
        const obj = parse(await file.text(), fmt)
        if (dirty && !(await ask('替换编辑内容？', '未保存的修改会丢失。'))) return
        area.value = out(obj, edit.format)
        edit.monaco?.update(area.value, edit.format)
        area.oninput()
      } catch (e) {
        error(e)
      }
    }
    f.click()
    return
  }
  let obj
  try{obj=parse(area.value,edit.format)}catch(e){
    const line=e.mark?.line!=null ? e.mark.line+1 : e.message.match(/line (\d+)/)?.[1]
    const at=e.message.match(/position (\d+)/)?.[1]
    const n=line || (at!=null?area.value.slice(0,Number(at)).split('\n').length:null)
    const why=n?'第 '+n+' 行附近格式有误':e instanceof SyntaxError?'JSON 格式有误':edit.format==='yaml'?'YAML 格式或配置结构有误':e.message
    editorState(why)
    throw Error(why)
  }
  if (k === 'format' || k.startsWith('fmt:')) {
    const fmt = k === 'format' ? edit.format : k.slice(4)
    if (fmt === 'yaml') await yamlLib()
    if (edit.baseline[fmt] === undefined && edit.baseline.json !== undefined)
      edit.baseline[fmt] = out(JSON.parse(edit.baseline.json), fmt)
    area.value = out(obj, fmt)
    edit.format = fmt
    area.oninput()
    edit.monaco?.update(area.value, fmt)
    q('.config h2', root).textContent = 'config.' + fmt
    q('.formats', root).innerHTML = seg({ json: 'JSON', yaml: 'YAML' }, fmt, 'fmt:')
    return
  }
  if (k === 'export') {
    if (!(await ask('导出配置？', '导出文件包含节点凭据，请妥善保管。', '导出'))) return
    const a = document.createElement('a')
    a.download = 'config.' + edit.format
    a.href = URL.createObjectURL(new Blob([area.value], { type: 'text/plain' }))
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    return
  }
  const frozen = area.value
  const content = edit.format === 'json' ? frozen : JSON.stringify(obj, null, 2)
  const draft = edit
  let res
  if(new Blob([content]).size>131072)throw Error('转换后的配置超过 128 KiB。')
  if (k === 'validate') editorState('正在检查配置…')
  try {
    res = await rpc('update', { action: k, content, ref: draft.ref, current: draft.profile })
  } catch (e) {
    if (edit !== draft) return
    if (k === 'validate') {
      if (area.value !== frozen) return editorState('内容已变化，请重新检查')
      editorState('配置检查未通过')
    }
    throw e
  }
  if (edit !== draft) return
  if (k === 'validate') {
    editorState(area.value === frozen ? '核心配置检查通过' : '内容已变化，请重新检查')
    return
  }
  edit.ref = res.ref
  edit.baseline = { json: content, [edit.format]: frozen }
  dirty = area.value !== frozen
  editorState(dirty ? '已保存旧稿，仍有新修改' : '配置已保存')
  const state = await rpc('get_status')
  syncProtection(state)
  if(dirty||edit!==draft)return
  const yes = await ask(
    state.enabled ? '配置已保存，是否立即重载？' : '配置已保存，是否开启代理？',
    state.enabled
      ? '立即重载可能短暂中断连接。选择稍后，当前运行配置保持不变。'
      : (state.firstRun?'将使用首个节点「'+state.firstNode+'」。开启后自动随设备启动，故障时阻断直连。':'核心当前已关闭。开启后将自动随路由器启动。'),
    state.enabled ? '立即重载' : '开启',
    '稍后',
  )
  if (yes) {
    await rpc('update', { action: state.enabled ? 'reload' : 'start', ref: res.ref })
    syncProtection(await rpc('get_status'))
    message('已加载新配置。')
  } else message(state.enabled ? '已保存，稍后可在核心管理中重载。' : '已保存，将在下次启动时生效。')
}
