import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/layout/AppShell";
import { Spinner } from "@/components/ui";
import { OnboardingWizard } from "@/features/onboarding/OnboardingWizard";
import { inTauri } from "@/lib/ipc";
import { settingsApi } from "@/services/general";
import { Providers } from "./providers";

function Gate() {
  const { data, isLoading, refetch } = useQuery({
    queryKey: ["settings"],
    queryFn: settingsApi.all,
    enabled: inTauri,
  });
  if (inTauri && isLoading) {
    return (
      <div className="grid h-full place-items-center">
        <Spinner />
      </div>
    );
  }
  const done = !inTauri || data?.["onboarding.completed"] === true;
  if (!done) return <OnboardingWizard onDone={() => void refetch()} />;
  return <AppShell />;
}

export function App() {
  return (
    <Providers>
      <Gate />
    </Providers>
  );
}
