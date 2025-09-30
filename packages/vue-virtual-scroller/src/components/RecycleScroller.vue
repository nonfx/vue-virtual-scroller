<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue'
import { computed, markRaw, nextTick, onActivated, onBeforeUnmount, onMounted, ref, shallowReactive, watch } from 'vue'
import { ResizeObserver } from 'vue-resize'
import config from '../config'
import { getScrollParent } from '../scrollparent'
import { supportsPassive } from '../utils'
import ItemView from './ItemView.vue'

// Interfaces
interface PoolView {
  item: any
  position: number
  offset?: number
  nr: {
    id: number
    index: number
    used: boolean
    key: string | number
    type: any
  }
}

interface SizeItem {
  accumulator: number
  size?: number
}

interface Sizes {
  [key: string]: SizeItem
}

interface ScrollState {
  start: number
  end: number
}

interface UpdateVisibleItemsResult {
  continuous: boolean
}

// Props
const props = withDefaults(defineProps<{
  items: any[]
  keyField?: string
  direction?: 'vertical' | 'horizontal'
  itemSize?: number | null
  gridItems?: number
  itemSecondarySize?: number
  minItemSize?: number | string | null
  sizeField?: string
  typeField?: string
  buffer?: number
  pageMode?: boolean
  prerender?: number
  emitUpdate?: boolean
  disableTransform?: boolean
  updateInterval?: number
  skipHover?: boolean
  listTag?: string
  itemTag?: string
  listClass?: string | object | any[]
  itemClass?: string | object | any[]
}>(), {
  keyField: 'id',
  direction: 'vertical',
  itemSize: null,
  gridItems: undefined,
  itemSecondarySize: undefined,
  minItemSize: null,
  sizeField: 'size',
  typeField: 'type',
  buffer: 200,
  pageMode: false,
  prerender: 0,
  emitUpdate: false,
  disableTransform: false,
  updateInterval: 0,
  skipHover: false,
  listTag: 'div',
  itemTag: 'div',
  listClass: '',
  itemClass: '',
})

// Emits
const emit = defineEmits<{
  'resize': []
  'visible': []
  'hidden': []
  'update': [startIndex: number, endIndex: number, visibleStartIndex: number, visibleEndIndex: number]
  'scroll-start': []
  'scroll-end': []
}>()

// Template refs
const before = ref<HTMLElement | null>(null)
const after = ref<HTMLElement | null>(null)
const wrapper = ref<HTMLElement | null>(null)
const items = ref<ComponentPublicInstance[] | null>(null)

// State
const pool = ref<PoolView[]>([])
const totalSize = ref<number>(0)
const ready = ref<boolean>(false)
const hoverKey = ref<string | number | null>(null)

// Internal properties
let $_startIndex = 0
let $_endIndex = 0
let $_views = new Map<string | number, PoolView>()
let $_recycledPools = new Map<any, PoolView[]>()
let $_scrollDirty = false
let $_lastUpdateScrollPosition = 0
let $_prerender = false
let $_computedMinItemSize = 0
let $_updateTimeout: ReturnType<typeof setTimeout> | null = null
let $_refreshTimout: ReturnType<typeof setTimeout> | null = null
let $_sortTimer: ReturnType<typeof setTimeout> | null = null
let listenerTarget: EventTarget | null = null
let uid = 0

// Computed
const sizes = computed<Sizes>(() => {
  if (props.itemSize === null) {
    const sizesMap: Sizes = {
      '-1': { accumulator: 0 },
    }
    const items = props.items
    const field = props.sizeField
    const minItemSize = props.minItemSize
    let computedMinSize = 10000
    let accumulator = 0
    let current: number
    for (let i = 0, l = items.length; i < l; i++) {
      current = items[i][field] || minItemSize
      if (current < computedMinSize) {
        computedMinSize = current
      }
      accumulator += current
      sizesMap[i] = { accumulator, size: current }
    }
    $_computedMinItemSize = computedMinSize
    return sizesMap
  }
  return {} as Sizes
})

const simpleArray = computed<boolean>(() => {
  return props.items.length > 0 && typeof props.items[0] !== 'object'
})

// Get root element (for accessing $el)
const $el = ref<HTMLElement | null>(null)

// Methods
function getRecycledPool(type: any): PoolView[] {
  const recycledPools = $_recycledPools
  let recycledPool = recycledPools.get(type)
  if (!recycledPool) {
    recycledPool = []
    recycledPools.set(type, recycledPool)
  }
  return recycledPool
}

function createView(poolArray: PoolView[], index: number, item: any, key: string | number, type: any): PoolView {
  const nr = markRaw({
    id: uid++,
    index,
    used: true,
    key,
    type,
  })
  const view = shallowReactive({
    item,
    position: 0,
    nr,
  })
  poolArray.push(view)
  return view
}

function getRecycledView(type: any): PoolView | null {
  const recycledPool = getRecycledPool(type)
  if (recycledPool && recycledPool.length) {
    const view = recycledPool.pop()!
    view.nr.used = true
    return view
  }
  else {
    return null
  }
}

function removeAndRecycleView(view: PoolView): void {
  const type = view.nr.type
  const recycledPool = getRecycledPool(type)
  recycledPool.push(view)
  view.nr.used = false
  view.position = -9999
  $_views.delete(view.nr.key)
}

function removeAndRecycleAllViews(): void {
  $_views.clear()
  $_recycledPools.clear()
  for (let i = 0, l = pool.value.length; i < l; i++) {
    const view = pool.value[i]
    if (view) {
      removeAndRecycleView(view)
    }
  }
}

function handleResize(): void {
  emit('resize')
  if (ready.value)
    updateVisibleItems(false)
}

function handleScroll(event: Event): void {
  if (!$_scrollDirty) {
    $_scrollDirty = true
    if ($_updateTimeout)
      return

    const requestUpdate = () => requestAnimationFrame(() => {
      $_scrollDirty = false
      const { continuous } = updateVisibleItems(false, true)

      // It seems sometimes chrome doesn't fire scroll event :/
      // When non continous scrolling is ending, we force a refresh
      if (!continuous) {
        clearTimeout($_refreshTimout!)
        $_refreshTimout = setTimeout(handleScroll, props.updateInterval + 100) as any
      }
    })

    requestUpdate()

    // Schedule the next update with throttling
    if (props.updateInterval) {
      $_updateTimeout = setTimeout(() => {
        $_updateTimeout = null
        if ($_scrollDirty)
          requestUpdate()
      }, props.updateInterval)
    }
  }
}

function handleVisibilityChange(isVisible: boolean, entry: any): void {
  if (ready.value) {
    if (isVisible || entry.boundingClientRect.width !== 0 || entry.boundingClientRect.height !== 0) {
      emit('visible')
      requestAnimationFrame(() => {
        updateVisibleItems(false)
      })
    }
    else {
      emit('hidden')
    }
  }
}

function updateVisibleItems(itemsChanged: boolean, checkPositionDiff = false): UpdateVisibleItemsResult {
  const itemSize = props.itemSize
  const gridItems = props.gridItems || 1
  const itemSecondarySize = props.itemSecondarySize || itemSize
  const minItemSize = $_computedMinItemSize
  const typeField = props.typeField
  const keyField = simpleArray.value ? null : props.keyField
  const items = props.items
  const count = items.length
  const sizesValue = sizes.value
  const views = $_views
  const poolArray = pool.value
  let startIndex: number, endIndex: number
  let totalSizeValue: number | null
  let visibleStartIndex: number, visibleEndIndex: number

  if (!count) {
    startIndex = endIndex = visibleStartIndex = visibleEndIndex = totalSizeValue = 0
  }
  else if ($_prerender) {
    startIndex = visibleStartIndex = 0
    endIndex = visibleEndIndex = Math.min(props.prerender, items.length)
    totalSizeValue = null
  }
  else {
    const scroll = getScroll()

    // Skip update if use hasn't scrolled enough
    if (checkPositionDiff) {
      let positionDiff = scroll.start - $_lastUpdateScrollPosition
      if (positionDiff < 0)
        positionDiff = -positionDiff
      if ((itemSize === null && positionDiff < minItemSize) || (itemSize !== null && positionDiff < itemSize)) {
        return {
          continuous: true,
        }
      }
    }
    $_lastUpdateScrollPosition = scroll.start

    const buffer = props.buffer
    scroll.start -= buffer
    scroll.end += buffer

    // account for leading slot
    let beforeSize = 0
    if (before.value) {
      beforeSize = before.value.scrollHeight
      scroll.start -= beforeSize
    }

    // account for trailing slot
    if (after.value) {
      const afterSize = after.value.scrollHeight
      scroll.end += afterSize
    }

    // Variable size mode
    if (itemSize === null) {
      let h: number
      let a = 0
      let b = count - 1
      let i = ~~(count / 2)
      let oldI: number

      // Searching for startIndex
      do {
        oldI = i
        h = sizesValue[i]?.accumulator || 0
        if (h < scroll.start) {
          a = i
        }
        else if (i < count - 1 && (sizesValue[i + 1]?.accumulator || 0) > scroll.start) {
          b = i
        }
        i = ~~((a + b) / 2)
      } while (i !== oldI)
      i < 0 && (i = 0)
      startIndex = i

      // For container style
      totalSizeValue = sizesValue[count - 1]?.accumulator || 0

      // Searching for endIndex
      for (endIndex = i; endIndex < count && (sizesValue[endIndex]?.accumulator || 0) < scroll.end; endIndex++);
      if (endIndex === -1) {
        endIndex = items.length - 1
      }
      else {
        endIndex++
        // Bounds
        endIndex > count && (endIndex = count)
      }

      // search visible startIndex
      for (visibleStartIndex = startIndex; visibleStartIndex < count && (beforeSize + (sizesValue[visibleStartIndex]?.accumulator || 0)) < scroll.start; visibleStartIndex++);

      // search visible endIndex
      for (visibleEndIndex = visibleStartIndex; visibleEndIndex < count && (beforeSize + (sizesValue[visibleEndIndex]?.accumulator || 0)) < scroll.end; visibleEndIndex++);
    }
    else {
      // Fixed size mode
      startIndex = ~~(scroll.start / itemSize * gridItems)
      const remainer = startIndex % gridItems
      startIndex -= remainer
      endIndex = Math.ceil(scroll.end / itemSize * gridItems)
      visibleStartIndex = Math.max(0, Math.floor((scroll.start - beforeSize) / itemSize * gridItems))
      visibleEndIndex = Math.floor((scroll.end - beforeSize) / itemSize * gridItems)

      // Bounds
      startIndex < 0 && (startIndex = 0)
      endIndex > count && (endIndex = count)
      visibleStartIndex < 0 && (visibleStartIndex = 0)
      visibleEndIndex > count && (visibleEndIndex = count)

      totalSizeValue = Math.ceil(count / gridItems) * itemSize
    }
  }

  if (endIndex - startIndex > config.itemsLimit) {
    itemsLimitError()
  }

  totalSize.value = totalSizeValue!

  let view: PoolView

  const continuous = startIndex <= $_endIndex && endIndex >= $_startIndex

  // Step 1: Mark any invisible elements as unused
  if (!continuous || itemsChanged) {
    removeAndRecycleAllViews()
  }
  else {
    for (let i = 0, l = poolArray.length; i < l; i++) {
      const currentView = poolArray[i]
      if (currentView && currentView.nr.used) {
        const viewVisible = currentView.nr.index >= startIndex && currentView.nr.index < endIndex
        const viewSize = itemSize || sizesValue[i]?.size
        if (!viewVisible || !viewSize) {
          removeAndRecycleView(currentView)
        }
      }
    }
  }

  // Step 2: Assign a view and update props for every view that became visible
  let item: any, type: any
  for (let i = startIndex; i < endIndex; i++) {
    const elementSize = itemSize || sizesValue[i]?.size
    if (!elementSize)
      continue
    item = items[i]
    const key = keyField ? item[keyField] : i
    if (key == null) {
      throw new Error(`Key is ${key} on item (keyField is '${keyField}')`)
    }
    view = views.get(key)!

    if (!view) {
      // Item just became visible
      type = item[typeField]
      const recycledView = getRecycledView(type)

      if (recycledView) {
        view = recycledView
        view.item = item
        view.nr.index = i
        view.nr.key = key
        if (view.nr.type !== type) {
          console.warn('Reused view\'s type does not match pool\'s type')
        }
      }
      else {
        // No recycled view available, create a new one
        view = createView(poolArray, i, item, key, type)
      }
      views.set(key, view)
    }
    else {
      if (view.item !== item) { view.item = item }
      if (!view.nr.used) {
        console.warn(`Expected existing view's used flag to be true, got ${view.nr.used}`)
      }
    }

    // Update position
    if (itemSize === null) {
      view.position = sizesValue[i - 1]?.accumulator || 0
      view.offset = 0
    }
    else {
      view.position = Math.floor(i / gridItems) * itemSize
      view.offset = (i % gridItems) * (itemSecondarySize || itemSize)
    }
  }

  $_startIndex = startIndex
  $_endIndex = endIndex

  if (props.emitUpdate)
    emit('update', startIndex, endIndex, visibleStartIndex, visibleEndIndex)

  // After the user has finished scrolling
  // Sort views so text selection is correct
  clearTimeout($_sortTimer!)
  $_sortTimer = setTimeout(sortViews, props.updateInterval + 300)

  return {
    continuous,
  }
}

function getListenerTarget(): EventTarget {
  let target = getScrollParent($el.value!) as Element | Window
  // Fix global scroll target for Chrome and Safari
  if (window.document && (target === window.document.documentElement || target === window.document.body)) {
    target = window
  }
  return target as EventTarget
}

function getScroll(): ScrollState {
  const el = $el.value!
  const direction = props.direction
  const isVertical = direction === 'vertical'
  let scrollState: ScrollState

  if (props.pageMode) {
    const bounds = el.getBoundingClientRect()
    const boundsSize = isVertical ? bounds.height : bounds.width
    let start = -(isVertical ? bounds.top : bounds.left)
    let size = isVertical ? window.innerHeight : window.innerWidth
    if (start < 0) {
      size += start
      start = 0
    }
    if (start + size > boundsSize) {
      size = boundsSize - start
    }
    scrollState = {
      start,
      end: start + size,
    }
  }
  else if (isVertical) {
    scrollState = {
      start: el.scrollTop,
      end: el.scrollTop + el.clientHeight,
    }
  }
  else {
    scrollState = {
      start: el.scrollLeft,
      end: el.scrollLeft + el.clientWidth,
    }
  }

  return scrollState
}

function applyPageMode(): void {
  if (props.pageMode) {
    addListeners()
  }
  else {
    removeListeners()
  }
}

function addListeners(): void {
  listenerTarget = getListenerTarget()
  listenerTarget.addEventListener('scroll', handleScroll as EventListener, supportsPassive()
    ? {
        passive: true,
      }
    : false)
  listenerTarget.addEventListener('resize', handleResize as EventListener)
}

function removeListeners(): void {
  if (!listenerTarget) {
    return
  }

  listenerTarget.removeEventListener('scroll', handleScroll as EventListener)
  listenerTarget.removeEventListener('resize', handleResize as EventListener)

  listenerTarget = null
}

function scrollToItem(index: number): void {
  let scroll: number
  const gridItems = props.gridItems || 1
  if (props.itemSize === null) {
    scroll = index > 0 ? (sizes.value[index - 1]?.accumulator || 0) : 0
  }
  else {
    scroll = Math.floor(index / gridItems) * props.itemSize
  }
  scrollToPosition(scroll)
}

function scrollToPosition(position: number): void {
  const direction = props.direction === 'vertical'
    ? { scroll: 'scrollTop', start: 'top' }
    : { scroll: 'scrollLeft', start: 'left' }

  let viewport: any
  let scrollDirection: string
  let scrollDistance: number

  if (props.pageMode) {
    const viewportEl = getScrollParent($el.value!) as any
    // HTML doesn't overflow like other elements
    const scrollTop = viewportEl.tagName === 'HTML' ? 0 : viewportEl[direction.scroll]
    const bounds = viewportEl.getBoundingClientRect()

    const scroller = $el.value!.getBoundingClientRect()
    const scrollerPosition = scroller[direction.start as 'top' | 'left'] - bounds[direction.start as 'top' | 'left']

    viewport = viewportEl
    scrollDirection = direction.scroll
    scrollDistance = position + scrollTop + scrollerPosition
  }
  else {
    viewport = $el.value
    scrollDirection = direction.scroll
    scrollDistance = position
  }

  viewport[scrollDirection] = scrollDistance
}

function itemsLimitError(): void {
  setTimeout(() => {
    console.log('It seems the scroller element isn\'t scrolling, so it tries to render all the items at once.', 'Scroller:', $el.value)
    console.log('Make sure the scroller has a fixed height (or width) and \'overflow-y\' (or \'overflow-x\') set to \'auto\' so it can scroll correctly and only render the items visible in the scroll viewport.')
  })
  throw new Error('Rendered items limit reached')
}

function isAnyVisibleGap(): boolean {
  // Check if any view index is not in sequence (detect gaps)
  return pool.value
    .filter(({ nr }) => nr.used)
    .every(({ nr }, i, arr) => i === 0 || nr.index !== (arr[i - 1]?.nr.index || 0) + 1)
}

function sortViews(): void {
  pool.value.sort((viewA, viewB) => viewA.nr.index - viewB.nr.index)

  if (isAnyVisibleGap()) {
    updateVisibleItems(false)
    clearTimeout($_sortTimer!)
  }
}

// Watchers
watch(() => props.items, () => {
  updateVisibleItems(true)
})

watch(() => props.pageMode, () => {
  applyPageMode()
  updateVisibleItems(false)
})

watch(sizes, () => {
  updateVisibleItems(false)
}, { deep: true })

watch(() => props.gridItems, () => {
  updateVisibleItems(true)
})

watch(() => props.itemSecondarySize, () => {
  updateVisibleItems(true)
})

// Lifecycle hooks
// Created logic
$_startIndex = 0
$_endIndex = 0
$_views = new Map()
$_recycledPools = new Map()
$_scrollDirty = false
$_lastUpdateScrollPosition = 0

// In SSR mode, we also prerender the same number of item for the first render
// to avoir mismatch between server and client templates
if (props.prerender) {
  $_prerender = true
  updateVisibleItems(false)
}

if (props.gridItems && !props.itemSize) {
  console.error('[vue-recycle-scroller] You must provide an itemSize when using gridItems')
}

onMounted(() => {
  applyPageMode()
  nextTick(() => {
    // In SSR mode, render the real number of visible items
    $_prerender = false
    updateVisibleItems(true)
    ready.value = true
  })
})

onActivated(() => {
  const lastPosition = $_lastUpdateScrollPosition
  if (typeof lastPosition === 'number') {
    nextTick(() => {
      scrollToPosition(lastPosition)
    })
  }
})

onBeforeUnmount(() => {
  removeListeners()
})

// Expose public methods
defineExpose({
  scrollToItem,
  scrollToPosition,
  getScroll,
  updateVisibleItems,
})
</script>

<template>
  <div
    ref="$el"
    v-observe-visibility="handleVisibilityChange"
    class="vue-recycle-scroller"
    :class="{
      ready,
      'page-mode': pageMode,
      [`direction-${direction}`]: true,
    }"
    @scroll.passive="handleScroll"
  >
    <div
      v-if="$slots.before"
      ref="before"
      class="vue-recycle-scroller__slot"
    >
      <slot
        name="before"
      />
    </div>

    <component
      :is="listTag"
      ref="wrapper"
      :style="{ [direction === 'vertical' ? 'minHeight' : 'minWidth']: `${totalSize}px` }"
      class="vue-recycle-scroller__item-wrapper"
      :class="listClass"
    >
      <ItemView
        v-for="view of pool"
        ref="items"
        :key="view.nr.id"
        :view="view"
        :item-tag="itemTag"
        :style="ready
          ? [
            (disableTransform
              ? { [direction === 'vertical' ? 'top' : 'left']: `${view.position}px`, willChange: 'unset' }
              : { transform: `translate${direction === 'vertical' ? 'Y' : 'X'}(${view.position}px) translate${direction === 'vertical' ? 'X' : 'Y'}(${view.offset}px)` }),
            {
              width: gridItems ? `${direction === 'vertical' ? itemSecondarySize || itemSize : itemSize}px` : undefined,
              height: gridItems ? `${direction === 'horizontal' ? itemSecondarySize || itemSize : itemSize}px` : undefined,
              visibility: view.nr.used ? 'visible' : 'hidden',
            },
          ]
          : null"
        class="vue-recycle-scroller__item-view"
        :class="[
          itemClass,
          {
            hover: !skipHover && hoverKey === view.nr.key,
          },
        ]"
        v-on="skipHover ? {} : {
          mouseenter: () => { hoverKey = view.nr.key },
          mouseleave: () => { hoverKey = null },
        }"
      >
        <template #default="props">
          <slot v-bind="props" />
        </template>
      </ItemView>

      <slot
        name="empty"
      />
    </component>

    <div
      v-if="$slots.after"
      ref="after"
      class="vue-recycle-scroller__slot"
    >
      <slot
        name="after"
      />
    </div>

    <ResizeObserver @notify="handleResize" />
  </div>
</template>

<style>
.vue-recycle-scroller {
  position: relative;
}

.vue-recycle-scroller.direction-vertical:not(.page-mode) {
  overflow-y: auto;
}

.vue-recycle-scroller.direction-horizontal:not(.page-mode) {
  overflow-x: auto;
}

.vue-recycle-scroller.direction-horizontal {
  display: flex;
}

.vue-recycle-scroller__slot {
  flex: auto 0 0;
}

.vue-recycle-scroller__item-wrapper {
  flex: 1;
  box-sizing: border-box;
  overflow: hidden;
  position: relative;
}

.vue-recycle-scroller.ready .vue-recycle-scroller__item-view {
  position: absolute;
  top: 0;
  left: 0;
  will-change: transform;
}

.vue-recycle-scroller.direction-vertical .vue-recycle-scroller__item-wrapper {
  width: 100%;
}

.vue-recycle-scroller.direction-horizontal .vue-recycle-scroller__item-wrapper {
  height: 100%;
}

.vue-recycle-scroller.ready.direction-vertical .vue-recycle-scroller__item-view {
  width: 100%;
}

.vue-recycle-scroller.ready.direction-horizontal .vue-recycle-scroller__item-view {
  height: 100%;
}
</style>
