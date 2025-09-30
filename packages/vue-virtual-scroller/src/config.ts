export interface Config {
  itemsLimit: number
  installComponents?: boolean
  componentsPrefix?: string
}

const config: Config = {
  itemsLimit: 1000,
}

export default config
