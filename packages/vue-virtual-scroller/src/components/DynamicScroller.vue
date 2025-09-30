<script setup lang="ts">
import mitt from 'mitt'
import { computed, nextTick, onActivated, onDeactivated, onUnmounted, provide, reactive, ref, watch } from 'vue'
import { simpleArray as simpleArrayFn } from './common'
import RecycleScroller from './RecycleScroller.vue'

interface ItemWithSize {
  item: any
  id: string | number
  size: number | undefined
}

interface VScrollData {
  active: boolean
  sizes: Record<string | number, number>
  keyField: string
  simpleArray: boolean
}

interface Props {
  items: any[]
  keyField?: string
  direction?: 'vertical' | 'horizontal'
  listTag?: string
  itemTag?: string
  minItemSize: number | string
}

const props = withDefaults(defineProps<Props>(), {
  keyField: 'id',
  direction: 'vertical',
  listTag: 'div',
  itemTag: 'div',
})

const emit = defineEmits<{
  resize: []
  visible: []
}>()

// Reactive state
const vscrollData = reactive<VScrollData>({
  active: true,
  sizes: {},
  keyField: props.keyField,
  simpleArray: false,
})

const scroller = ref<InstanceType<typeof RecycleScroller>>()
const el = ref<HTMLElement>()

// Internal state
const $_updates: any[] = []
const $_undefinedSizes = ref(0)
const $_undefinedMap = ref<Record<string | number, boolean | undefined>>({})
const $_events = mitt()
const $_scrollingToBottom = ref(false)
let $_resizeObserver: ResizeObserver | undefined

// Setup ResizeObserver
if (typeof ResizeObserver !== 'undefined') {
  $_resizeObserver = new ResizeObserver((entries) => {
    requestAnimationFrame(() => {
      if (!Array.isArray(entries)) {
        return
      }
      for (const entry of entries) {
        if (entry.target && (entry.target as any).$_vs_onResize) {
          let width: number, height: number
          if (entry.borderBoxSize) {
            const resizeObserverSize = entry.borderBoxSize[0]
            width = resizeObserverSize?.inlineSize || 0
            height = resizeObserverSize?.blockSize || 0
          }
          else {
            // @TODO remove when contentRect is deprecated
            width = entry.contentRect.width
            height = entry.contentRect.height
          }
          (entry.target as any).$_vs_onResize((entry.target as any).$_vs_id, width, height)
        }
      }
    })
  })
}

// Provide to children
provide('vscrollData', vscrollData)
provide('vscrollParent', {
  get $_undefinedSizes() {
    return $_undefinedSizes.value
  },
  set $_undefinedSizes(value: number) {
    $_undefinedSizes.value = value
  },
  get $_undefinedMap() {
    return $_undefinedMap.value
  },
  set $_undefinedMap(value: Record<string | number, boolean | undefined>) {
    $_undefinedMap.value = value
  },
  $_events,
  direction: props.direction,
})
provide('vscrollResizeObserver', $_resizeObserver)

// Computed
const simpleArray = computed(() => {
  return simpleArrayFn.call({ items: props.items })
})

const itemsWithSize = computed<ItemWithSize[]>(() => {
  const result: ItemWithSize[] = []
  const { items, keyField } = props
  const sizes = vscrollData.sizes
  const l = items.length
  for (let i = 0; i < l; i++) {
    const item = items[i]
    const id = simpleArray.value ? i : item[keyField]
    let size = sizes[id]
    if (typeof size === 'undefined' && !$_undefinedMap.value[id]) {
      size = 0
    }
    result.push({
      item,
      id,
      size,
    })
  }
  return result
})

// Watchers
watch(() => props.items, () => {
  forceUpdate()
})

watch(simpleArray, (value) => {
  vscrollData.simpleArray = value
}, { immediate: true })

watch(() => props.direction, (value) => {
  forceUpdate(true)
})

watch(itemsWithSize, (next, prev) => {
  if (!el.value)
    return
  const scrollTop = el.value.scrollTop

  // Calculate total diff between prev and next sizes
  // over current scroll top. Then add it to scrollTop to
  // avoid jumping the contents that the user is seeing.
  let prevActiveTop = 0; let activeTop = 0
  const length = Math.min(next.length, prev.length)
  for (let i = 0; i < length; i++) {
    if (prevActiveTop >= scrollTop) {
      break
    }
    prevActiveTop += prev[i]?.size || Number(props.minItemSize)
    activeTop += next[i]?.size || Number(props.minItemSize)
  }
  const offset = activeTop - prevActiveTop

  if (offset === 0) {
    return
  }

  el.value.scrollTop += offset
})

// Methods
function onScrollerResize() {
  if (scroller.value) {
    forceUpdate()
  }
  emit('resize')
}

function onScrollerVisible() {
  $_events.emit('vscroll:update', { force: false })
  emit('visible')
}

function forceUpdate(clear = false) {
  if (clear || simpleArray.value) {
    vscrollData.sizes = {}
  }
  $_events.emit('vscroll:update', { force: true })
}

function scrollToItem(index: number) {
  if (scroller.value)
    scroller.value.scrollToItem(index)
}

function getItemSize(item: any, index: number | undefined = undefined): number {
  const id = simpleArray.value ? (index != null ? index : props.items.indexOf(item)) : item[props.keyField]
  return vscrollData.sizes[id] || 0
}

function scrollToBottom() {
  if ($_scrollingToBottom.value)
    return
  $_scrollingToBottom.value = true
  if (!el.value)
    return
  const element = el.value
  // Item is inserted to the DOM
  nextTick(() => {
    element.scrollTop = element.scrollHeight + 5000
    // Item sizes are computed
    const cb = () => {
      element.scrollTop = element.scrollHeight + 5000
      requestAnimationFrame(() => {
        element.scrollTop = element.scrollHeight + 5000
        if ($_undefinedSizes.value === 0) {
          $_scrollingToBottom.value = false
        }
        else {
          requestAnimationFrame(cb)
        }
      })
    }
    requestAnimationFrame(cb)
  })
}

// Lifecycle
onActivated(() => {
  vscrollData.active = true
})

onDeactivated(() => {
  vscrollData.active = false
})

onUnmounted(() => {
  $_events.all.clear()
})

// Expose public methods
defineExpose({
  forceUpdate,
  scrollToItem,
  getItemSize,
  scrollToBottom,
})
</script>

<template>
  <RecycleScroller
    ref="scroller"
    :items="itemsWithSize"
    :min-item-size="minItemSize"
    :direction="direction"
    key-field="id"
    :list-tag="listTag"
    :item-tag="itemTag"
    v-bind="$attrs"
    @resize="onScrollerResize"
    @visible="onScrollerVisible"
  >
    <template #default="{ item: itemWithSize, index, active }">
      <slot
        v-bind="{
          item: itemWithSize.item,
          index,
          active,
          itemWithSize,
        }"
      />
    </template>
    <template
      v-if="$slots.before"
      #before
    >
      <slot name="before" />
    </template>
    <template
      v-if="$slots.after"
      #after
    >
      <slot name="after" />
    </template>
    <template #empty>
      <slot name="empty" />
    </template>
  </RecycleScroller>
</template>
