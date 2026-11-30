// Per-user pages: never prerendered at build time.
export const dynamic = "force-dynamic";

export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
