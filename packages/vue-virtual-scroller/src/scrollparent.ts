// Fork of https://github.com/olahol/scrollparent.js to be able to build with Rollup

const regex = /auto|scroll/

function parents(node: Node, ps: Node[]): Node[] {
  if (!node.parentNode) {
    return ps
  }

  return parents(node.parentNode, ps.concat([node]))
}

function style(node: Element, prop: string): string {
  return getComputedStyle(node, null).getPropertyValue(prop)
}

function overflow(node: Element): string {
  return style(node, 'overflow') + style(node, 'overflow-y') + style(node, 'overflow-x')
}

function scroll(node: Element): boolean {
  return regex.test(overflow(node))
}

export function getScrollParent(node: Node): Element | null {
  if (!(node instanceof HTMLElement || node instanceof SVGElement)) {
    return null
  }

  if (!node.parentNode) {
    return document.scrollingElement || document.documentElement
  }

  const ps = parents(node.parentNode, [])

  for (let i = 0; i < ps.length; i += 1) {
    const el = ps[i]
    if (el instanceof Element && scroll(el)) {
      return el
    }
  }

  return document.scrollingElement || document.documentElement
}
