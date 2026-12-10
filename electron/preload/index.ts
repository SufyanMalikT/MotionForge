import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS, type MotionForgeApi } from '../../shared/types'

const api: MotionForgeApi = {
  async getAppVersion() {
    const version: unknown = await ipcRenderer.invoke(IPC_CHANNELS.getAppVersion)
    if (typeof version !== 'string') {
      throw new TypeError('The main process returned an invalid app version.')
    }
    return version
  },
}

contextBridge.exposeInMainWorld('motionForge', api)
