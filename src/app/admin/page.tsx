import { AdminShell } from "@/components/admin/shell";
import { en } from "@/lib/en";
import { readDashboard } from "@/modules/analytics/dashboard";

export const dynamic = "force-dynamic";
export const metadata = { title: en.admin };
export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  const dashboard = await readDashboard();
  const { error } = await searchParams;
  const message =
    error === "limited"
      ? en.limited
      : error === "logout"
        ? en.logoutFailed
        : error === "rejected"
          ? en.staffDenied
          : undefined;
  return <AdminShell {...dashboard} error={message} />;
}
