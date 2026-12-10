"use client";

import { AlertTriangleIcon, ClockIcon, RefreshCwIcon, RotateCcwIcon, TelescopeIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import type { NeoFeed } from "@/lib/neo";
import { flybyAt, timelapseRange } from "@/lib/timelapse";

import { AsteroidList } from "./asteroid-list";
import { AsteroidPanel } from "./asteroid-panel";
import { DATA_NOTICE, DATA_NOTICE_3D } from "./disclaimer";
import { RadarCanvas, type Intercept } from "./radar-canvas";
import type { CameraState } from "./space-view-3d";
import { DEFAULT_SPEED_INDEX, RANGE_SECONDS, SPEEDS, TimelapseControls } from "./timelapse-controls";

type ViewMode = "radar" | "3d";

const MODES: { value: ViewMode; label: string }[] = [
  { value: "3d", label: "3D 뷰" },
  { value: "radar", label: "레이더 뷰" },
];

// 3D 뷰(three 포함)는 첫 화면 묶음과 따로, 3D 뷰를 그릴 때 받는다.
const SpaceView3d = dynamic(() => import("./space-view-3d"), {
  ssr: false,
  loading: () => (
    <div role="status" className="relative">
      <Skeleton className="aspect-square w-full sm:aspect-[16/11]" />
      <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
        3D 뷰를 불러오는 중…
      </p>
    </div>
  ),
});

const FULL_MS = 2800;
const REDUCED_MS = 400;
const MAX_FRAME_MS = 500;

type LoadError = "rate_limited" | "upstream_error";

function useMediaQuery(query: string) {
  const subscribe = useCallback(
    (callback: () => void) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", callback);
      return () => mq.removeEventListener("change", callback);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

function useReducedMotion() {
  return useMediaQuery("(prefers-reduced-motion: reduce)");
}

export function AsteroidRadar() {
  const compact = useMediaQuery("(max-width: 1023px)");
  const [feed, setFeed] = useState<NeoFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<LoadError | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [intercepted, setIntercepted] = useState<Set<string>>(new Set());
  const [intercept, setIntercept] = useState<Intercept | null>(null);
  const [mode, setMode] = useState<ViewMode>("3d");
  const camera = useRef<CameraState | null>(null);
  const [timelapse, setTimelapse] = useState(true);
  // null은 아직 사용자가 재생을 조작하지 않은 상태다. 이때는 동작 줄이기 설정이 없으면 자동 재생한다.
  const [playChoice, setPlayChoice] = useState<boolean | null>(null);
  const [speedIndex, setSpeedIndex] = useState(DEFAULT_SPEED_INDEX);
  const [offsetMs, setOffsetMs] = useState(0);
  const reducedMotion = useReducedMotion();
  const playing = playChoice ?? !reducedMotion;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async (initial: boolean) => {
    if (initial) setLoading(true);
    try {
      const response = await fetch("/api/neo");
      if (response.status === 429) throw new Error("rate_limited");
      if (!response.ok) throw new Error("upstream_error");
      setFeed((await response.json()) as NeoFeed);
      setError(null);
    } catch (e) {
      setError(e instanceof Error && e.message === "rate_limited" ? "rate_limited" : "upstream_error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 시 한 번 NASA 피드를 불러온다.
    void load(true);
  }, [load]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const all = feed?.asteroids ?? [];
  const timelapseOn = timelapse && feed !== null && all.length > 0;
  const range = useMemo(() => timelapseRange(feed?.date ?? ""), [feed?.date]);

  // 타임랩스 재생: 화면 시각이 아니라 실제 경과 시간에 맞춰 하루를 감는다.
  useEffect(() => {
    if (!timelapseOn || !playing) return;
    const msPerMs = (SPEEDS[speedIndex] * range.lengthMs) / (RANGE_SECONDS * 1000);
    let last = performance.now();
    let raf = 0;
    const step = (t: number) => {
      // 숨겨진 탭에서 돌아온 첫 프레임처럼 간격이 크게 벌어져도 시각이 건너뛰지 않게 한다.
      const dt = Math.min(MAX_FRAME_MS, Math.max(0, t - last));
      last = t;
      setOffsetMs((prev) => (prev + dt * msPerMs) % range.lengthMs);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [timelapseOn, playing, speedIndex, range]);

  const toggleTimelapse = () => {
    setTimelapse((on) => !on);
    setPlayChoice(false);
    setOffsetMs(0);
  };

  const fire = (id: string) => {
    if (intercept) return;
    const duration = reducedMotion ? REDUCED_MS : FULL_MS;
    setIntercept({ id, startedAt: performance.now(), duration });
    timer.current = setTimeout(() => {
      setIntercepted((prev) => new Set(prev).add(id));
      setIntercept(null);
    }, duration);
  };

  const reset = () => {
    if (timer.current) clearTimeout(timer.current);
    setIntercept(null);
    setIntercepted(new Set());
  };

  const remaining = all.filter((a) => !intercepted.has(a.id));
  const hazardCount = remaining.filter((a) => a.hazardous).length;
  const selected = all.find((a) => a.id === selectedId) ?? null;
  const showStale = feed !== null && (feed.stale || error !== null);
  const notice = mode === "3d" ? DATA_NOTICE_3D : DATA_NOTICE;
  const clockMs = timelapseOn ? range.startMs + offsetMs : null;
  const flyby = selected && clockMs !== null ? flybyAt(selected, clockMs) : null;

  return (
    <section className={`flex flex-col gap-4${compact ? " pb-24" : ""}`} aria-label="소행성 레이더">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <dl className="flex gap-6 text-sm">
            <div>
              <dt className="text-muted-foreground">추적 중</dt>
              <dd data-testid="tracked-count" className="text-2xl font-semibold tabular-nums">
                {feed ? remaining.length : "–"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">위험 천체</dt>
              <dd data-testid="hazard-count" className="text-2xl font-semibold tabular-nums">
                {feed ? hazardCount : "–"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">기준일 (UTC)</dt>
              <dd className="text-2xl font-semibold tabular-nums">{feed ? feed.date : "–"}</dd>
            </div>
          </dl>
          <p className="text-xs text-muted-foreground">{notice}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div role="group" aria-label="표시 모드" className="flex gap-1">
            {MODES.map((m) => (
              <Button
                key={m.value}
                variant={mode === m.value ? "default" : "outline"}
                aria-pressed={mode === m.value}
                onClick={() => setMode(m.value)}
              >
                {m.label}
              </Button>
            ))}
          </div>
          {feed && all.length > 0 && (
            <Button variant={timelapse ? "default" : "outline"} aria-pressed={timelapse} onClick={toggleTimelapse}>
              <ClockIcon data-icon="inline-start" />
              타임랩스
            </Button>
          )}
          <Button variant="outline" onClick={() => void load(false)} disabled={loading || !feed}>
            <RefreshCwIcon data-icon="inline-start" />
            새로고침
          </Button>
          <Button variant="outline" onClick={reset} disabled={intercepted.size === 0 && intercept === null}>
            <RotateCcwIcon data-icon="inline-start" />
            초기화
          </Button>
        </div>
      </div>

      {showStale && (
        <Alert role="alert">
          <AlertTriangleIcon />
          <AlertTitle>이전 데이터를 보여주고 있습니다</AlertTitle>
          <AlertDescription>
            NASA에서 최신 값을 가져오지 못해 직전에 받은 응답을 표시합니다.
            {error === "rate_limited" && " (호출 한도에 도달했습니다.)"}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-4">
          <Card className="h-fit p-2">
            <CardContent className="p-0">
              {loading && !feed ? (
                <div role="status" className="relative">
                  <Skeleton className="aspect-square w-full sm:aspect-[16/11]" />
                  <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
                    소행성 데이터를 불러오는 중…
                  </p>
                </div>
              ) : !feed ? (
                <div className="p-4">
                  <Alert variant="destructive" role="alert">
                    <AlertTriangleIcon />
                    <AlertTitle>소행성 데이터를 불러오지 못했습니다</AlertTitle>
                    <AlertDescription>
                      {error === "rate_limited"
                        ? "NASA 호출 한도에 도달했습니다. 잠시 뒤에 다시 시도해 주세요."
                        : "NASA 서버에서 데이터를 받지 못했습니다."}
                    </AlertDescription>
                    <AlertAction>
                      <Button variant="outline" size="sm" onClick={() => void load(true)}>
                        다시 시도
                      </Button>
                    </AlertAction>
                  </Alert>
                </div>
              ) : all.length === 0 ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <TelescopeIcon />
                    </EmptyMedia>
                    <EmptyTitle>오늘은 소행성이 없습니다</EmptyTitle>
                    <EmptyDescription>
                      NASA가 UTC {feed.date}에 집계한 지구 근접 천체가 없습니다. 내일 다시 확인해 보세요.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : mode === "3d" ? (
                <SpaceView3d
                  asteroids={remaining}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  intercept={intercept}
                  reducedMotion={reducedMotion}
                  clockMs={clockMs}
                  camera={camera}
                  onExit={() => setMode("radar")}
                />
              ) : (
                <RadarCanvas
                  asteroids={remaining}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  intercept={intercept}
                  reducedMotion={reducedMotion}
                  clockMs={clockMs}
                />
              )}
            </CardContent>
          </Card>
          {timelapseOn && (
            <TimelapseControls
              range={range}
              offsetMs={offsetMs}
              playing={playing}
              speedIndex={speedIndex}
              onTogglePlay={() => setPlayChoice(!playing)}
              onSeek={setOffsetMs}
              onSpeedChange={setSpeedIndex}
            />
          )}
        </div>

        <div className="flex flex-col gap-4">
          <AsteroidPanel
            asteroid={selected}
            flyby={flyby}
            intercepted={selected ? intercepted.has(selected.id) : false}
            intercepting={intercept !== null}
            onIntercept={fire}
            dockAction={compact}
            notice={notice}
          />
          {all.length > 0 && <AsteroidList asteroids={remaining} selectedId={selectedId} onSelect={setSelectedId} />}
        </div>
      </div>
    </section>
  );
}
