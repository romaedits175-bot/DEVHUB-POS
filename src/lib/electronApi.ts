export function getElectronApi(): Window['api'] | undefined {
  if (typeof window === 'undefined') return undefined
  const w = window as Window & { api?: Window['api'] }
  return w.api
}

export function isElectronRenderer(): boolean {
  return getElectronApi() != null
}
