import { useState, useEffect, useRef, useCallback } from 'react'
import { getAnalysisStatus } from '../api'

export function useAnalysisProgress() {
  const [status, setStatus] = useState({ sa: { status: 'idle' }, nsa: { status: 'idle' } })
  const intervalRef = useRef(null)

  const poll = useCallback(async () => {
    try {
      const data = await getAnalysisStatus()
      setStatus(data)
      if (!data.sa?.running && !data.nsa?.running && !data.sa_v2?.running && !data.nsa_v2?.running
          && !data.sa_deepseek?.running && !data.nsa_deepseek?.running) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
    } catch (e) { /* ignore */ }
  }, [])

  const startPolling = useCallback(() => {
    if (intervalRef.current) return
    poll()
    intervalRef.current = setInterval(poll, 2000)
  }, [poll])

  useEffect(() => () => clearInterval(intervalRef.current), [])

  return { status, startPolling }
}
