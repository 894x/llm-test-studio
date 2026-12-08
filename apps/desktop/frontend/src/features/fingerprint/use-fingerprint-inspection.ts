import { useEffect, useState } from "react"
import type { FingerprintInspection } from "./data"

export function useFingerprintInspection(
  reportID: string,
  inspect?: (reportID: string, record: boolean) => Promise<FingerprintInspection>,
) {
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState<{
    reportID: string
    attempt: number
    result: FingerprintInspection | "error"
  }>()
  const current = settled?.reportID === reportID ? settled : undefined
  const pending = current?.attempt !== attempt

  useEffect(() => {
    if (!reportID || !inspect) return
    let active = true
    void inspect(reportID, false).then(result => {
      if (active) setSettled({ reportID, attempt, result })
    }, () => {
      if (active) setSettled({ reportID, attempt, result: "error" })
    })
    return () => { active = false }
  }, [inspect, reportID, attempt])

  const retry = () => {
    if (!pending) setAttempt(value => value + 1)
  }

  return { result: current?.result, pending, retry }
}
