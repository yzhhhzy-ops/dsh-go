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
      },
    }
  },
})
