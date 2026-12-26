"use client";

import {
  AreaSeries, BaselineSeries, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useRef } from "react";
import type { Point } from "@/lib/useMarket";

/** The chart labels times as UTC, so shift them to show the user's local time. */
const local = (p: Point) => ({
  time: (p.time - new Date(p.time * 1000).getTimezoneOffset() * 60) as UTCTimestamp,
  value: p.value,
});

/** Canvas line chart. With `baseline`, the line is green above it and red below. */
export function LineChart({ points, resetKey, baseline, label }: {
  points: Point[]; resetKey: string; baseline?: number; label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi>(null);
  const series = useRef<ISeriesApi<"Area"> | ISeriesApi<"Baseline">>(null);

  useEffect(() => {
    const c = createChart(box.current!, {
      autoSize: true,
      layout: {
        background: { color: "transparent" },
        textColor: "#93a0b0",
        fontFamily: "IBM Plex Mono, monospace",
        fontSize: 11,
      },
      grid: { vertLines: { color: "#1c2430" }, horzLines: { color: "#1c2430" } },
      rightPriceScale: { borderColor: "#2a3441" },
      timeScale: { borderColor: "#2a3441", timeVisible: true, secondsVisible: true },
    });
    chart.current = c;
    series.current =
      baseline == null
        ? c.addSeries(AreaSeries, {
            lineColor: "#209dd7", lineWidth: 2,
            topColor: "rgba(32,157,215,0.25)", bottomColor: "rgba(32,157,215,0)",
          })
        : c.addSeries(BaselineSeries, {
            baseValue: { type: "price", price: baseline }, lineWidth: 2,
            topLineColor: "#35b56a", bottomLineColor: "#f0616d",
            topFillColor1: "rgba(53,181,106,0.25)", topFillColor2: "rgba(53,181,106,0.02)",
            bottomFillColor1: "rgba(240,97,109,0.02)", bottomFillColor2: "rgba(240,97,109,0.25)",
          });
    return () => c.remove();
  }, [baseline]);

  useEffect(() => {
    series.current?.setData(points.map(local));
  }, [points, baseline]);

  // Fit when another series is shown and while the first points arrive; after that
  // leave the user's zoom alone.
  const filling = points.length < 60 ? points.length : 60;
  useEffect(() => {
    chart.current?.timeScale().fitContent();
  }, [resetKey, filling]);

  return <div ref={box} role="img" aria-label={label} className="min-h-0 flex-1" />;
}
