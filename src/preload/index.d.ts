import type { ConTeamApi } from '../shared/api'

declare global {
  interface Window {
    conteam: ConTeamApi
  }
}

export {}
