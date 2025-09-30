<script setup lang="ts">
import { computed, inject, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

interface VScrollData {
  active: boolean
  sizes: Record<string | number, number>
  keyField: string
  simpleArray: boolean
}

interface VScrollParent {
  $_undefinedSizes: number
  $_undefinedMap: Record<string | number, boolean | undefined>
  $_events: any
  direction: 'vertical' | 'horizontal'
}

interface Props {
  item: any
  watchData?: boolean
  active: boolean
  index?: number
  sizeDependencies?: any[] | Record<string, any> | null
  emitResize?: boolean
  tag?: string
}

const props = withDefaults(defineProps<Props>(), {
  watchData: false,
  index: undefined,
  sizeDependencies: null,
  emitResize: false,
  tag: 'div',
})

const emit = defineEmits<{
  resize: [id: string | number]
}>()

const vscrollData = inject<VScrollData>('vscrollData')!
const vscrollParent = inject<VScrollParent>('vscrollParent')!
const vscrollResizeObserver = inject<ResizeObserver | undefined>('vscrollResizeObserver')

const $_forceNextVScrollUpdate = ref<string | number | null>(null)
const $_pendingSizeUpdate = ref<string | number | null>(null)
const $_pendingVScrollUpdate = ref<string | number | null>(null)
const $_watchData = ref<(() => void) | null>(null)
const $_sizeObserved = ref(false)
const el = ref<HTMLElement>()

const id = computed(() => {
  if (vscrollData.simpleArray)
    return props.index

  if (vscrollData.keyField in props.item)
    return props.item[vscrollData.keyField]
  throw new Error(`keyField '${vscrollData.keyField}' not found in your item. You should set a valid keyField prop on your Scroller`)
})

const size = computed(() => {
  return vscrollData.sizes[id.value] || 0
})

const finalActive = computed(() => {
  return props.active && vscrollData.active
})

watch(() => props.watchData, () => {
  updateWatchData()
})

watch(id, (value, oldValue) => {
  if (el.value) {
    (el.value as any).$_vs_id = id.value
  }
  if (!size.value) {
    onDataUpdate()
  }

  if ($_sizeObserved.value) {
    const oldSize = vscrollData.sizes[oldValue]
    const newSize = vscrollData.sizes[value]

    if (newSize != null && newSize !== oldSize) {
      applySize(newSize)
    }
    else if (oldSize != null && oldSize !== newSize) {
      applySize(oldSize)
    }
  }
})

watch(finalActive, (value) => {
  if (!size.value) {
    if (value) {
      if (!vscrollParent.$_undefinedMap[id.value]) {
        vscrollParent.$_undefinedSizes++
        vscrollParent.$_undefinedMap[id.value] = true
      }
    }
    else {
      if (vscrollParent.$_undefinedMap[id.value]) {
        vscrollParent.$_undefinedSizes--
        vscrollParent.$_undefinedMap[id.value] = false
      }
    }
  }

  if (vscrollResizeObserver) {
    if (value) {
      observeSize()
    }
    else {
      unobserveSize()
    }
  }
  else if (value && $_pendingVScrollUpdate.value === id.value) {
    updateSize()
  }
})

function updateSize() {
  if (finalActive.value) {
    if ($_pendingSizeUpdate.value !== id.value) {
      $_pendingSizeUpdate.value = id.value
      $_forceNextVScrollUpdate.value = null
      $_pendingVScrollUpdate.value = null
      computeSize(id.value)
    }
  }
  else {
    $_forceNextVScrollUpdate.value = id.value
  }
}

function updateWatchData() {
  if (props.watchData && !vscrollResizeObserver) {
    $_watchData.value = watch(() => props.item, () => {
      onDataUpdate()
    }, {
      deep: true,
    }) as any
  }
  else if ($_watchData.value) {
    $_watchData.value()
    $_watchData.value = null
  }
}

function onVscrollUpdate({ force }: { force: boolean }) {
  if (!finalActive.value && force) {
    $_pendingVScrollUpdate.value = id.value
  }

  if ($_forceNextVScrollUpdate.value === id.value || force || !size.value) {
    updateSize()
  }
}

function onDataUpdate() {
  updateSize()
}

function computeSize(itemId: string | number) {
  nextTick(() => {
    if (id.value === itemId && el.value) {
      const width = el.value.offsetWidth
      const height = el.value.offsetHeight
      applyWidthHeight(width, height)
    }
    $_pendingSizeUpdate.value = null
  })
}

function applyWidthHeight(width: number, height: number) {
  const calculatedSize = ~~(vscrollParent.direction === 'vertical' ? height : width)
  if (calculatedSize && size.value !== calculatedSize) {
    applySize(calculatedSize)
  }
}

function applySize(newSize: number) {
  if (vscrollParent.$_undefinedMap[id.value]) {
    vscrollParent.$_undefinedSizes--
    vscrollParent.$_undefinedMap[id.value] = undefined
  }
  vscrollData.sizes[id.value] = newSize
  if (props.emitResize)
    emit('resize', id.value)
}

function observeSize() {
  if (!vscrollResizeObserver)
    return
  if ($_sizeObserved.value)
    return
  if (el.value) {
    vscrollResizeObserver.observe(el.value);
    (el.value as any).$_vs_id = id.value;
    (el.value as any).$_vs_onResize = onResize
  }
  $_sizeObserved.value = true
}

function unobserveSize() {
  if (!vscrollResizeObserver)
    return
  if (!$_sizeObserved.value)
    return
  if (el.value) {
    vscrollResizeObserver.unobserve(el.value);
    (el.value as any).$_vs_onResize = undefined
  }
  $_sizeObserved.value = false
}

function onResize(itemId: string | number, width: number, height: number) {
  if (id.value === itemId) {
    applyWidthHeight(width, height)
  }
}

// Lifecycle
if (typeof window !== 'undefined') {
  updateWatchData()

  if (!vscrollResizeObserver) {
    if (props.sizeDependencies) {
      for (const k in props.sizeDependencies) {
        watch(() => (props.sizeDependencies as any)[k], onDataUpdate)
      }
    }

    vscrollParent.$_events.on('vscroll:update', onVscrollUpdate)
  }

  onMounted(() => {
    if (finalActive.value) {
      updateSize()
      observeSize()
    }
  })

  onUnmounted(() => {
    vscrollParent.$_events.off('vscroll:update', onVscrollUpdate)
    unobserveSize()
  })
}

defineExpose({
  el,
})
</script>

<template>
  <component :is="tag" ref="el">
    <slot />
  </component>
</template>
