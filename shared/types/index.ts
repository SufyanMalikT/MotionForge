export const IPC_CHANNELS = {
  getAppVersion: 'app:get-version',
} as const

export interface MotionForgeApi {
  getAppVersion(): Promise<string>
}
