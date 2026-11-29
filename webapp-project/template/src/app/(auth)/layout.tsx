import { SiteFooter } from "@/components/layout/site-footer";

/** Auth pages keep their own `<main>`; this layout only adds the public footer. */
export default function AuthLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex-1">{children}</div>
      <SiteFooter />
    </div>
  );
}
