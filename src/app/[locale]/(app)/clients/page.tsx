import { getTranslations } from "next-intl/server";
import { requireAuthContext } from "@/lib/auth/context";
import { canAccessArea } from "@/lib/auth/policy";
import { listClients } from "@/modules/clients/clients.service";
import { PageHeader } from "@/components/ui/page-header";
import { ClientsTableClient } from "./clients-table";

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<{ search?: string; page?: string }>;
}) {
  const ctx = await requireAuthContext();
  const sp = await searchParams;
  const tNav = await getTranslations("nav");
  const tApp = await getTranslations("app");
  const tPages = await getTranslations("pages.clients");
  const page = Math.max(1, Number(sp.page ?? 1));
  const data = await listClients(ctx, { search: sp.search, page, pageSize: 20 });

  return (
    <div className="space-y-6">
      <PageHeader
        title={tNav("clients")}
        subtitle={tPages("subtitle")}
        count={data.total}
        countLabel={tApp("records")}
      />
      <ClientsTableClient
        initialItems={JSON.parse(JSON.stringify(data.items))}
        total={data.total}
        page={data.page}
        pageSize={data.pageSize}
        canWrite={canAccessArea(ctx, "clients_contracts", "write")}
      />
    </div>
  );
}
