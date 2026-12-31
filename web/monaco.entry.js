import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { jsonDefaults } from 'monaco-editor/esm/vs/language/json/monaco.contribution.js'
import 'monaco-editor/esm/vs/basic-languages/yaml/yaml.contribution.js'
self.MonacoEnvironment = {
  getWorker(_, label) {
    return new Worker(
      new URL(label === 'json' ? '/js/cb-json-worker.js' : '/js/cb-editor-worker.js', document.baseURI),
    )
  },
}
jsonDefaults.setDiagnosticsOptions({
  validate: true,
  allowComments: false,
  enableSchemaRequest: false,
  schemas: [],
})
monaco.editor.defineTheme('carbon-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'string.key.json', foreground: '9CDCFE' },
    { token: 'string.value.json', foreground: 'CE9178' },
    { token: 'number', foreground: 'B5CEA8' },
    { token: 'keyword', foreground: '569CD6' },
  ],
  colors: {
    'editor.background': '#12141d',
    'editor.lineHighlightBackground': '#1c202d',
    'editorLineNumber.foreground': '#747c95',
    'editorLineNumber.activeForeground': '#e1e6ff',
    'editorCursor.foreground': '#a3abff',
    'editor.selectionBackground': '#354572',
    'editorIndentGuide.background1': '#292e40',
  },
})
window.setupEditor = ({ value, language, night, change, save, cursor }) => {
  const theme = (n) => (n ? 'carbon-dark' : 'vs')
  const el = document.getElementById('ed')
  const ed = monaco.editor.create(el, {
    value,
    language,
    theme: theme(night),
    ariaLabel: '代理配置',
    automaticLayout: true,
    accessibilitySupport: 'auto',
    fontFamily: 'Menlo, Consolas, monospace',
    fontSize: 14,
    lineHeight: 22,
    padding: { top: 12, bottom: 12 },
    tabSize: 2,
    insertSpaces: true,
    detectIndentation: false,
    lineNumbersMinChars: 3,
    scrollBeyondLastLine: false,
    wordWrap: 'on',
    renderLineHighlight: 'all',
    bracketPairColorization: { enabled: true },
    guides: { indentation: true, bracketPairs: 'active' },
    folding: true,
    showFoldingControls: 'always',
    stickyScroll: { enabled: false },
    minimap: { enabled: innerWidth >= 860, renderCharacters: false, maxColumn: 86 },
    unicodeHighlight: { ambiguousCharacters: false },
    links: false,
  })
  const model = ed.getModel()
  let syncing = false
  ed.onDidChangeModelContent(() => {
    if (!syncing) change(ed.getValue())
  })
  ed.onDidChangeCursorPosition((e) => cursor(e.position))
  ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, save)
  window.addEventListener(
    'pagehide',
    () => {
      ed.dispose()
      model.dispose()
    },
    { once: true },
  )
  return {
    update(text, lang) {
      syncing = true
      try {
        if (model.getLanguageId() !== lang) monaco.editor.setModelLanguage(model, lang)
        ed.setValue(text)
      } finally {
        syncing = false
      }
    },
    appearance(n) {
      monaco.editor.setTheme(theme(n))
    },
  }
}
