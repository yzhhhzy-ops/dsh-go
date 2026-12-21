// 围棋 —— 前端
// 左侧栏一个「围棋」图标，点开在主区域整页下棋（照 dsh-whale-house 的 2026-11-14 改法）。
window.__ModuleLoader__.load({
  id: 'dsh-go',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef } = React

    const PAGE = '/plugins/dsh-go/index.html'

    /* ── 左侧栏那个图标：棋盘上两颗子 ── */
    function GoIcon(props) {
      const edge = props && props.size ? props.size : 18
      return h('svg', {
        width: edge,
        height: edge,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
        // 棋盘格
        h('rect', { x: 3, y: 3, width: 18, height: 18, rx: 3 }),
        h('path', { d: 'M9 3v18M15 3v18M3 9h18M3 15h18' }),
        // 两颗子
        h('circle', { cx: 9, cy: 9, r: 2.4, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 15, cy: 15, r: 2.4, fill: 'currentColor', stroke: 'none' }))
    }

    /* ── 点开之后：主区域那一整页 ── */
    function GoPage() {
      const [height, setHeight] = useState(0)
      const box = useRef(null)

      useEffect(() => {
        const measure = () => {
          const el = box.current
          if (!el) return
          const top = el.getBoundingClientRect().top
          setHeight(Math.max(420, window.innerHeight - top - 16))
        }
        measure()
        window.addEventListener('resize', measure)
        return () => window.removeEventListener('resize', measure)
      }, [])

      return h('div', { ref: box, style: { padding: '12px 16px 16px', height: '100%', boxSizing: 'border-box' } },
        h('iframe', {
          src: PAGE,
          title: '围棋 · 棋盘',
          style: {
            display: 'block',
            width: '100%',
            height: height ? height + 'px' : '80vh',
            border: 0,
            borderRadius: 12,
            background: '#0e1319',
          },
        }))
    }

    /* ── 组合包页面里的「称呼」表单：存到 cordis.patch.yml 的 dsh-go 行 ── */
    function GoConfig() {
      const [字段, 设字段] = useState(null)
      const [话, 设话] = useState('')
      const [忙, 设忙] = useState(false)

      useEffect(() => {
        let 停 = false
        fetch('/plugins/dsh-go/api/config', { cache: 'no-store' })
          .then((r) => r.json())
          .then((j) => {
            if (停) return
            if (j && j.ok) 设字段({ 自称: j.自称 ?? '', 对方称呼: j.对方称呼 ?? '', 名字: j.名字 ?? '' })
            else 设话('读取失败：' + String((j && j.错) || '?'))
          })
          .catch((e) => { if (!停) 设话('读取失败：' + String((e && e.message) || e)) })
        return () => { 停 = true }
      }, [])

      const 改 = (名) => (ev) => {
        const 值 = ev.target.value
        设字段((旧) => ({ ...(旧 || {}), [名]: 值 }))
      }
      const 存 = () => {
        if (!字段 || 忙) return
        设忙(true); 设话('')
        fetch('/plugins/dsh-go/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(字段),
        })
          .then((r) => r.json())
          .then((j) => {
            设忙(false)
            if (j && j.ok) 设话('存好了，称呼马上生效。')
            else 设话('没存上：' + String((j && j.错) || '?'))
          })
          .catch((e) => { 设忙(false); 设话('没存上：' + String((e && e.message) || e)) })
      }

      const 行 = (名, 缺) => h('label', {
        key: 名,
        style: { display: 'flex', alignItems: 'center', gap: 12, marginTop: 8 },
      },
        h('span', { style: { width: 84, flex: '0 0 auto', fontSize: 13, opacity: 0.85 } }, 名),
        h('input', {
          type: 'text',
          value: 字段 ? 字段[名] : '',
          onChange: 改(名),
          disabled: !字段 || 忙,
          placeholder: 缺,
          style: {
            flex: '1 1 auto', minWidth: 0, padding: '6px 10px', borderRadius: 8,
            border: '1px solid rgba(128,128,128,.35)', background: 'transparent',
            color: 'inherit', fontSize: 13,
          },
        }),
        h('span', { style: { fontSize: 12, opacity: 0.6, flex: '0 0 auto' } }, '默认 ' + 缺),
      )

      return h('div', {
        style: {
          display: 'flex', flexDirection: 'column', gap: 4,
          padding: '12px 14px', borderRadius: 12,
          border: '1px solid rgba(128,128,128,.25)',
        },
      },
        h('div', { style: { fontSize: 14, fontWeight: 600 } }, '称呼'),
        h('div', { style: { fontSize: 12, opacity: 0.7 } }, '棋盘提示、网页和棋谱里怎么叫。空着就按默认来。'),
        h('div', { style: { fontSize: 12, opacity: 0.7, marginTop: 6 } }, '引擎不随插件走：要自己装 KataGo（看 README 的「怎么把引擎装上」），没装只能跟人下。'),
        h('div', { style: { display: 'flex', flexDirection: 'column' } },
          行('自称', '我'),
          行('对方称呼', '用户'),
          行('名字', 'deepseek'),
        ),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, marginTop: 8 } },
          h('button', {
            type: 'button', onClick: 存, disabled: !字段 || 忙,
            style: {
              padding: '6px 16px', borderRadius: 8, fontSize: 13,
              border: '1px solid rgba(128,128,128,.35)', background: 'rgba(128,128,128,.12)',
              color: 'inherit', cursor: 字段 && !忙 ? 'pointer' : 'default',
            },
          }, 忙 ? '保存中…' : '保存'),
          h('span', { style: { fontSize: 12, opacity: 0.75 } }, 话),
        ),
      )
    }

    return {
      name: 'dsh-go-client',
      inject: ['slots'],
      apply(ctx) {
        const slots = (typeof ctx.get === 'function' ? ctx.get('slots') : undefined) || ctx.slots
        if (!slots || typeof slots.register !== 'function') return

        // 左侧栏，排在鲸岛(60)、刷贴吧(61)前面
        slots.inject('sidebar.panellist', () => slots.register(
          { name: 'sidebar.panellist', id: 'dsh-go', order: 59, label: '围棋' },
          GoIcon,
        ))

        // key 必须 === 上面的 id
        slots.inject('main', () => slots.register(
          { name: 'main', key: 'dsh-go' },
          () => h(GoPage),
        ))

        // 组合包页（dsh-go 那页）里的称呼设置
        slots.inject('plugins.bundle.config', () => slots.register(
          { name: 'plugins.bundle.config', key: 'dsh-go' },
          GoConfig,
        ))
      },
    }
  },
})
