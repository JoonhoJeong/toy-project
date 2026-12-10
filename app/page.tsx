import { AppShell } from "@/components/app-shell";
import { AsteroidRadar } from "@/components/radar/asteroid-radar";

export default function Home() {
  return (
    <AppShell>
      <AsteroidRadar />
    </AppShell>
  );
}
