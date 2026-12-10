import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { Asteroid } from "@/lib/neo";

type Props = {
  asteroids: Asteroid[];
  selectedId: string | null;
  onSelect: (id: string) => void;
};

export function AsteroidList({ asteroids, selectedId, onSelect }: Props) {
  const sorted = [...asteroids].sort((a, b) => a.missLd - b.missLd);
  return (
    <Card>
      <CardHeader>
        <CardTitle>소행성 목록</CardTitle>
      </CardHeader>
      <CardContent>
        {sorted.length === 0 ? (
          <p className="text-sm text-muted-foreground">남은 소행성이 없습니다. 초기화하면 다시 나타납니다.</p>
        ) : (
          <ul aria-label="소행성 목록" className="flex flex-col gap-1">
            {sorted.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  aria-pressed={a.id === selectedId}
                  onClick={() => onSelect(a.id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
                    a.id === selectedId && "bg-muted",
                  )}
                >
                  <span className="flex flex-col">
                    <span className="font-medium">{a.name}</span>
                    <span className="text-xs text-muted-foreground">{a.missLd.toFixed(1)} LD</span>
                  </span>
                  {a.hazardous && <Badge variant="destructive">위험 천체</Badge>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
