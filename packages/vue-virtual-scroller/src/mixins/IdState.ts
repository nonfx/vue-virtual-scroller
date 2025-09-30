import { reactive } from 'vue'

interface IdStateOptions {
  idProp?: ((vm: any) => any) | string
}

interface IdStateMixin {
  data: () => { idState: any }
  created: () => void
  beforeUpdate: () => void
  methods: {
    $_idStateInit: (id: string | number) => any
    $_updateIdState: () => void
  }
}

export default function ({ idProp = (vm: any) => vm.item.id }: IdStateOptions = {}): IdStateMixin {
  const store: Record<string | number, any> = reactive({})

  // @vue/component
  return {
    data() {
      return {
        idState: null,
      }
    },

    created(this: any) {
      this.$_id = null
      if (typeof idProp === 'function') {
        this.$_getId = () => idProp.call(this, this)
      }
      else {
        this.$_getId = () => this[idProp]
      }
      this.$watch(this.$_getId, {
        handler(value: any) {
          this.$nextTick(() => {
            this.$_id = value
          })
        },
        immediate: true,
      })
      this.$_updateIdState()
    },

    beforeUpdate(this: any) {
      this.$_updateIdState()
    },

    methods: {
      /**
       * Initialize an idState
       * @param {number|string} id Unique id for the data
       */
      $_idStateInit(this: any, id: string | number): any {
        const factory = this.$options.idState
        if (typeof factory === 'function') {
          const data = factory.call(this, this)
          store[id] = data
          this.$_id = id
          return data
        }
        else {
          throw new TypeError('[mixin IdState] Missing `idState` function on component definition.')
        }
      },

      /**
       * Ensure idState is created and up-to-date
       */
      $_updateIdState(this: any): void {
        const id = this.$_getId()
        if (id == null) {
          console.warn(`No id found for IdState with idProp: '${idProp}'.`)
        }
        if (id !== this.$_id) {
          if (!store[id]) {
            this.$_idStateInit(id)
          }
          this.idState = store[id]
        }
      },
    },
  }
}
