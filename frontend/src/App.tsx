import { useEffect, useState } from 'react'

export default function App() {
  const [appVersion, setAppVersion] = useState('Loading...')

  useEffect(() => {
    window.motionForge.getAppVersion().then(setAppVersion).catch((error: unknown) => {
      console.error('Could not read the desktop app version:', error)
      setAppVersion('Unavailable')
    })
  }, [])

  return (
    <main className="app-shell">
      <section className="welcome-panel" aria-labelledby="app-title">
        <p className="eyebrow">Desktop foundation</p>
        <h1 id="app-title">MotionForge</h1>
        <p className="description">
          An offline-first home for motion graphics and educational animation.
        </p>
        <p className="version">Desktop version: {appVersion}</p>
      </section>
    </main>
  )
}
