"use client";

import { useEffect, useRef } from "react";
import {
  CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineStyle, createChart,
  type IChartApi, type IPriceLine, type ISeriesApi, type Time, type UTCTimestamp,
} from "lightweight-charts";
import { pricePrecision, type Bar } from "../lib/market";

export type ChartLevel = { price: number; color: string; title: string };

type Props = {
  bars: Bar[];
  seriesKey: string;
  timeZone: string;
  volume: boolean;
  levels: ChartLevel[];
  onCrosshair: (bar?: Bar) => void;
};

export default function MarketChart({ bars, seriesKey, timeZone, volume, levels, onCrosshair }: Props) {
  const element = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candle = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeries = useRef<ISeriesApi<"Histogram"> | null>(null);
  const barsByTime = useRef(new Map<Time, Bar>());
  const callback = useRef(onCrosshair);
  const annotations = useRef<IPriceLine[]>([]);
  const shownKey = useRef("");

  useEffect(() => { callback.current = onCrosshair; }, [onCrosshair]);
  useEffect(() => {
    if (!element.current) return;
    const api = createChart(element.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "#0a101b" }, textColor: "#8192a6",
        fontFamily: "'JetBrains Mono Variable', monospace", fontSize: 11, attributionLogo: true },
      grid: { vertLines: { color: "#151f2d" }, horzLines: { color: "#151f2d" } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "#49617a" }, horzLine: { color: "#49617a" } },
      rightPriceScale: { borderColor: "#263346" },
      timeScale: { borderColor: "#263346", timeVisible: true, secondsVisible: false, rightOffset: 6 },
    });
    chart.current = api;
    candle.current = api.addSeries(CandlestickSeries, {
      upColor: "#2fdbad", downColor: "#f06a79", borderVisible: false,
      wickUpColor: "#2fdbad", wickDownColor: "#f06a79",
    });
    volumeSeries.current = api.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" }, priceScaleId: "", lastValueVisible: false, priceLineVisible: false,
    });
    volumeSeries.current.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    api.subscribeCrosshairMove((event) => callback.current(event.time ? barsByTime.current.get(event.time) : undefined));
    return () => {
      api.remove();
      chart.current = null;
      candle.current = null;
      volumeSeries.current = null;
      annotations.current = [];
      shownKey.current = "";
    };
  }, []);

  useEffect(() => {
    const format = new Intl.DateTimeFormat("ro-RO", { timeZone, dateStyle: "short", timeStyle: "short" });
    const axis = new Intl.DateTimeFormat("ro-RO", { timeZone, hour: "2-digit", minute: "2-digit", month: "short", day: "2-digit" });
    const date = (time: Time) => typeof time === "number" ? new Date(time * 1000) : null;
    chart.current?.applyOptions({
      localization: { timeFormatter: (time: Time) => { const point = date(time); return point ? format.format(point) : String(time); } },
      timeScale: { tickMarkFormatter: (time: Time) => { const point = date(time); return point ? axis.format(point) : null; } },
    });
  }, [timeZone]);

  useEffect(() => {
    const times = new Map<Time, Bar>();
    const precision = Math.max(2, ...bars.flatMap((bar) => [bar.open, bar.high, bar.low, bar.close].map(pricePrecision)));
    candle.current?.applyOptions({ priceFormat: { type: "price", precision, minMove: 10 ** -precision } });
    candle.current?.setData(bars.map((bar) => {
      const time = bar.time as UTCTimestamp;
      times.set(time, bar);
      return { time, open: Number(bar.open), high: Number(bar.high), low: Number(bar.low), close: Number(bar.close) };
    }));
    barsByTime.current = times;
    volumeSeries.current?.setData(bars.map((bar) => ({
      time: bar.time as UTCTimestamp, value: Number(bar.volume),
      color: Number(bar.close) >= Number(bar.open) ? "#2fdbad52" : "#f06a7952",
    })));
    if (shownKey.current !== seriesKey && bars.length) {
      chart.current?.timeScale().fitContent();
      shownKey.current = seriesKey;
    }
  }, [bars, seriesKey]);

  useEffect(() => { volumeSeries.current?.applyOptions({ visible: volume }); }, [volume]);
  useEffect(() => {
    const series = candle.current;
    if (!series) return;
    for (const line of annotations.current) series.removePriceLine(line);
    annotations.current = levels.map(({ price, color, title }) => series.createPriceLine({
      price, color, title, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true,
    }));
  }, [levels]);

  return <div className="chart-canvas" ref={element} aria-label="Grafic OHLCV și volum Bybit" />;
}
