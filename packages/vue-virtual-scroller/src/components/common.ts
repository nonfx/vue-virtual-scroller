import type { PropType } from 'vue'

export const props = {
  items: {
    type: Array as PropType<any[]>,
    required: true,
  },

  keyField: {
    type: String,
    default: 'id',
  },

  direction: {
    type: String as PropType<'vertical' | 'horizontal'>,
    default: 'vertical',
    validator: (value: string) => ['vertical', 'horizontal'].includes(value),
  },

  listTag: {
    type: String,
    default: 'div',
  },

  itemTag: {
    type: String,
    default: 'div',
  },
}

export function simpleArray(this: { items: any[] }): boolean {
  return this.items.length > 0 && typeof this.items[0] !== 'object'
}
