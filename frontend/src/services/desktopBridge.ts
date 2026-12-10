export interface RuntimeEnvironmentInfo {
  version: string
  isElectronRuntime: boolean
}

export function isElectronRuntime(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  return typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('electron')
}

export async function getDesktopRuntimeInfo(): Promise<RuntimeEnvironmentInfo> {
  const electron = isElectronRuntime()

  if (typeof window === 'undefined' || !window.motionForge) {
    return {
      version: 'Unavailable',
      isElectronRuntime: electron,
    }
  }

  try {
    const version = await window.motionForge.getAppVersion()
    return {
      version,
      isElectronRuntime: electron,
    }
  } catch (error: unknown) {
    console.error('Could not read application version:', error)
    return {
      version: 'Unavailable',
      isElectronRuntime: electron,
    }
  }
}
