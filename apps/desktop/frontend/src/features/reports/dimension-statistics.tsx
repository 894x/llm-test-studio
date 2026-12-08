import { useTranslation } from "react-i18next"

import { RadarChart } from "@/components/ui/radar-chart"
import { desktopLocale } from "@/i18n/runtime"
import type { ReportDimensionStatistic } from "./data"

export function DimensionStatistics({ statistics }: { statistics?: ReportDimensionStatistic[] }) {
  const { t } = useTranslation("reports")
  if (!statistics?.length) return null
  const names = t("dimensions.names", { returnObjects: true }) as Record<string, string>
  const axes = statistics.map(item => {
    const name = Object.hasOwn(names, item.dimension) ? names[item.dimension] : item.dimension
    const value = item.pass_rate_percent
    const valueLabel = value === null
      ? t("dimensions.noData") : `${value.toLocaleString(desktopLocale(), { maximumFractionDigits: 2 })}%`
    return {
      id: item.dimension, name, value, valueLabel,
      description: t("dimensions.detail", { ...item, dimension: name, rate: valueLabel }),
    }
  })
  return <RadarChart title={t("dimensions.title")} ariaLabel={t("dimensions.radar")} scope={t("dimensions.scope")}
    scaleLabel={t("dimensions.scale")} scaleSuffix="%" axes={axes} />
}
