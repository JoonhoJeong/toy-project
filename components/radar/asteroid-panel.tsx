import { CrosshairIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { busComparison, formatDiameter, formatDistance, formatUtc, formatVelocity } from "@/lib/format";
import type { Asteroid } from "@/lib/neo";

import { DATA_NOTICE } from "./disclaimer";

type Props = {
  asteroid: Asteroid | null;
  intercepted: boolean;
  intercepting: boolean;
  onIntercept: (id: string) => void;
};

export function AsteroidPanel({ asteroid, intercepted, intercepting, onIntercept }: Props) {
  return (
    <Card role="region" aria-label="소행성 정보">
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          <span>{asteroid ? asteroid.name : "소행성 정보"}</span>
          {asteroid &&
            (intercepted ? (
              <Badge variant="secondary">요격 완료</Badge>
            ) : asteroid.hazardous ? (
              <Badge variant="destructive">위험 천체</Badge>
            ) : (
              <Badge variant="secondary">일반 소행성</Badge>
            ))}
        </CardTitle>
        <CardDescription>
          {asteroid ? "NASA NeoWs가 집계한 오늘의 근접 접근 정보입니다." : "레이더나 목록에서 소행성을 선택하세요."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {asteroid && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">추정 지름</dt>
            <dd>{formatDiameter(asteroid.diameterMinM, asteroid.diameterMaxM)}</dd>
            <dt className="text-muted-foreground">상대 속도</dt>
            <dd>{formatVelocity(asteroid.velocityKps)}</dd>
            <dt className="text-muted-foreground">접근 거리</dt>
            <dd>{formatDistance(asteroid.missLd, asteroid.missKm)}</dd>
            <dt className="text-muted-foreground">접근 시각</dt>
            <dd>{formatUtc(asteroid.approachAt)}</dd>
            <dt className="text-muted-foreground">위험 천체</dt>
            <dd>{asteroid.hazardous ? "예 (NASA 분류)" : "아니오"}</dd>
            <dt className="text-muted-foreground">크기 비교</dt>
            <dd>{busComparison(asteroid.diameterMinM, asteroid.diameterMaxM)}</dd>
          </dl>
        )}
        {asteroid && !intercepted && (
          <div className="flex flex-col gap-2">
            <Button size="lg" disabled={intercepting} onClick={() => onIntercept(asteroid.id)}>
              <CrosshairIcon data-icon="inline-start" />
              레이저 요격
            </Button>
            <p className="text-xs text-muted-foreground">
              요격은 화면 안의 시뮬레이션입니다. NASA 데이터는 바뀌지 않고, 실제 방어 수단이 아닙니다.
            </p>
          </div>
        )}
        <p className="text-xs text-muted-foreground">{DATA_NOTICE}</p>
      </CardContent>
    </Card>
  );
}
