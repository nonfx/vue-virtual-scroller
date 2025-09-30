<script setup lang="ts">
interface View {
  item: any
  nr: {
    index: number
    used: boolean
  }
}

interface Props {
  view: View
  itemTag: string
}

defineProps<Props>()
</script>

<template>
  <component
    :is="itemTag"
    class="vue-recycle-scroller__item-view"
  >
    <slot
      :item="view.item"
      :index="view.nr.index"
      :active="view.nr.used"
    />
  </component>
</template>
