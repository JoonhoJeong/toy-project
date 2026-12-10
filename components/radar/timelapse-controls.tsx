"use client";

import { PauseIcon, PlayIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";

import type { TimelapseRange } from "@/lib/timelapse";

import { TIMELAPSE_NOTICE } from "./disclaimer";

/** 재생 배속. 1배속은 재생 범위 전체를 RANGE_SECONDS초에 재생한다. */
export const SPEEDS = [1, 2, 4, 8];
/** 앱을 열었을 때의 배속(×2). */
export const DEFAULT_SPEED_INDEX = SPEEDS.indexOf(2);
export const RANGE_SECONDS = 60;

type Props = {
  /** 재생 범위의 시작과 길이(ms). */
  range: TimelapseRange;
  /** 재생 범위 시작부터 지난 시간(ms). */
  offsetMs: number;
  playing: boolean;
  speedIndex: number;
  onTogglePlay: () => void;
  onSeek: (offsetMs: number) => void;
  onSpeedChange: (index: number) => void;
};

/** UTC 시각(epoch ms)을 `MM-DD HH:MM UTC`로 쓴다. */
export function formatClock(atMs: number): string {
  const iso = new Date(Math.floor(atMs / 60_000) * 60_000).toISOString();
  return `${iso.slice(5, 10)} ${iso.slice(11, 16)} UTC`;
}

export function TimelapseControls({ range, offsetMs, playing, speedIndex, onTogglePlay, onSeek, onSpeedChange }: Props) {
  const lastMinute = range.lengthMs / 60_000 - 1;
  const minutes = Math.min(lastMinute, Math.floor(offsetMs / 60_000));
  return (
    <Card role="group" aria-label="타임랩스 컨트롤">
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="icon" aria-label={playing ? "일시정지" : "재생"} onClick={onTogglePlay}>
            {playing ? <PauseIcon /> : <PlayIcon />}
          </Button>
          <span data-testid="timelapse-clock" className="text-lg font-semibold tabular-nums">
            {formatClock(range.startMs + minutes * 60_000)}
          </span>
        </div>
        <Slider
          label="시각 이동"
          valueText={(m) => formatClock(range.startMs + m * 60_000)}
          min={0}
          max={lastMinute}
          step={1}
          largeStep={60}
          value={minutes}
          onValueChange={(value) => onSeek(value * 60_000)}
        />
        <div className="flex items-center gap-3 text-sm">
          <span className="shrink-0 text-muted-foreground">재생 속도</span>
          <Slider
            label="재생 속도"
            valueText={(i) => `×${SPEEDS[i]}`}
            min={0}
            max={SPEEDS.length - 1}
            step={1}
            value={speedIndex}
            onValueChange={onSpeedChange}
            className="max-w-48"
          />
          <span className="w-8 shrink-0 tabular-nums">×{SPEEDS[speedIndex]}</span>
        </div>
        <p className="text-xs text-muted-foreground">{TIMELAPSE_NOTICE}</p>
      </CardContent>
    </Card>
  );
}
