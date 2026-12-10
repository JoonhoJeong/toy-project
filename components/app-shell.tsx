export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b bg-background/40 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-4 sm:px-6">
          <h1 className="font-heading text-xl font-semibold tracking-tight text-aurora w-fit">소행성 레이더</h1>
          <p className="text-sm text-muted-foreground">
            오늘(UTC) NASA가 집계한 지구 근접 소행성을 한눈에 보고, 레이저로 요격해 보세요.
          </p>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
