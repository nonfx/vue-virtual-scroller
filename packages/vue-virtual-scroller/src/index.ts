import type { App, Plugin } from 'vue'
import type { Config } from './config'
import DynamicScroller from './components/DynamicScroller.vue'
import DynamicScrollerItem from './components/DynamicScrollerItem.vue'
import RecycleScroller from './components/RecycleScroller.vue'
import config from './config'

export { default as IdState } from './mixins/IdState'

export {
  DynamicScroller,
  DynamicScrollerItem,
  RecycleScroller,
}

interface PluginOptions extends Partial<Config> {
  installComponents?: boolean
  componentsPrefix?: string
}

function registerComponents(app: App, prefix: string): void {
  app.component(`${prefix}recycle-scroller`, RecycleScroller)
  app.component(`${prefix}RecycleScroller`, RecycleScroller)
  app.component(`${prefix}dynamic-scroller`, DynamicScroller)
  app.component(`${prefix}DynamicScroller`, DynamicScroller)
  app.component(`${prefix}dynamic-scroller-item`, DynamicScrollerItem)
  app.component(`${prefix}DynamicScrollerItem`, DynamicScrollerItem)
}

declare const VERSION: string

const plugin: Plugin = {
  install(app: App, options?: PluginOptions) {
    const finalOptions: PluginOptions = Object.assign({}, {
      installComponents: true,
      componentsPrefix: '',
    }, options)

    for (const key in finalOptions) {
      if (typeof finalOptions[key as keyof PluginOptions] !== 'undefined') {
        (config as any)[key] = finalOptions[key as keyof PluginOptions]
      }
    }

    if (finalOptions.installComponents) {
      registerComponents(app, finalOptions.componentsPrefix!)
    }
  },
}

export default plugin
