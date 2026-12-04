import { ContractStatus, InvoiceStatus, TaskStatus, UnitReadiness, UnitStatus } from "@/generated/prisma/client";
import { AuthenticatedContext } from "@/lib/auth/context";
import { withDbContext } from "@/lib/db/context";
import { addMoney, subtractMoney } from "@/lib/db/money";

export interface DashboardKpis {
  activeContracts: number;
  expiringContracts30d: number;
  positionsTotal: number;
  positionsFilled: number;
  positionFillRatePct: number;
  unitsTotal: number;
  unitsOccupied: number;
  unitsReady: number;
  unitOccupancyRatePct: number;
  waitingListSize: number;
  tasksTotal: number;
  tasksCompletedWithinSlaPct: number;
  violationsApprovedCount: number;
  totalDeductions: string;
  totalInvoiced: string;
  totalCollected: string;
  totalOverdue: string;
  aging: {
    days0to30: string;
    days31to60: string;
    days61to90: string;
    days90Plus: string;
  };
}

export async function getDashboardKpis(
  actor: AuthenticatedContext,
  filters?: { contractId?: string; clientId?: string }
): Promise<DashboardKpis> {
  const now = new Date();
  const in30Days = new Date(now.getTime() + 30 * 86_400_000);

  return withDbContext(
    {
      userId: actor.userId,
      isAdmin: actor.isAdmin,
      clientId: actor.clientId,
      contractIds: actor.contractIds,
    },
    async (tx) => {
      const contractWhere = {
        archivedAt: null,
        ...(filters?.contractId ? { id: filters.contractId } : {}),
        ...(filters?.clientId ? { clientId: filters.clientId } : {}),
      };
      const scopedWhere = {
        ...(filters?.contractId ? { contractId: filters.contractId } : {}),
      };

      const activeContracts = await tx.contract.count({
        where: { ...contractWhere, status: ContractStatus.ACTIVE },
      });
      const expiringContracts30d = await tx.contract.count({
        where: {
          ...contractWhere,
          status: ContractStatus.ACTIVE,
          endDate: { gte: now, lte: in30Days },
        },
      });
      const positionsTotal = await tx.position.count({
        where: { ...scopedWhere, archivedAt: null },
      });
      const positionsFilled = await tx.positionAssignment.count({
        where: { ...scopedWhere, status: "ACTIVE" },
      });
      const unitsTotal = await tx.unit.count({
        where: { ...scopedWhere, archivedAt: null },
      });
      const unitsOccupied = await tx.unit.count({
        where: { ...scopedWhere, archivedAt: null, status: UnitStatus.OCCUPIED },
      });
      const unitsReady = await tx.unit.count({
        where: { ...scopedWhere, archivedAt: null, readiness: UnitReadiness.READY },
      });
      const waitingListSize = await tx.waitingListEntry.count({
        where: { ...scopedWhere, isActive: true },
      });
      const tasks = await tx.task.findMany({
        where: { ...scopedWhere, archivedAt: null },
        select: { status: true, dueAt: true, completedAt: true },
      });
      const violations = await tx.violation.findMany({
        where: { ...scopedWhere, archivedAt: null, status: "APPROVED" },
        select: { calculatedAmount: true },
      });
      const invoices = await tx.invoice.findMany({
        where: { ...scopedWhere, archivedAt: null, status: { not: InvoiceStatus.CANCELLED } },
        select: { status: true, dueDate: true, totalAmount: true, paidAmount: true, creditedAmount: true },
      });

      const completedTasks = tasks.filter(
        (t) => t.status === TaskStatus.COMPLETED || t.status === TaskStatus.VERIFIED
      );
      const onTimeTasks = completedTasks.filter((t) => t.completedAt && t.completedAt <= t.dueAt);

      const totalDeductions = violations.reduce(
        (acc, v) => addMoney(acc, v.calculatedAmount.toString()),
        "0.00"
      );

      let totalInvoiced = "0.00";
      let totalCollected = "0.00";
      let totalOverdue = "0.00";
      let d0 = "0.00";
      let d31 = "0.00";
      let d61 = "0.00";
      let d90 = "0.00";

      for (const inv of invoices) {
        if (inv.status === InvoiceStatus.DRAFT) continue;
        totalInvoiced = addMoney(totalInvoiced, inv.totalAmount.toString());
        totalCollected = addMoney(totalCollected, inv.paidAmount.toString());

        const outstanding = subtractMoney(
          subtractMoney(inv.totalAmount.toString(), inv.creditedAmount.toString()),
          inv.paidAmount.toString()
        );

        if (inv.dueDate && inv.dueDate < now && Number(outstanding) > 0) {
          totalOverdue = addMoney(totalOverdue, outstanding);
          const daysPast = Math.floor((now.getTime() - inv.dueDate.getTime()) / 86_400_000);
          if (daysPast <= 30) d0 = addMoney(d0, outstanding);
          else if (daysPast <= 60) d31 = addMoney(d31, outstanding);
          else if (daysPast <= 90) d61 = addMoney(d61, outstanding);
          else d90 = addMoney(d90, outstanding);
        }
      }

      return {
        activeContracts,
        expiringContracts30d,
        positionsTotal,
        positionsFilled,
        positionFillRatePct:
          positionsTotal > 0 ? Math.round((positionsFilled / positionsTotal) * 100) : 0,
        unitsTotal,
        unitsOccupied,
        unitsReady,
        unitOccupancyRatePct: unitsTotal > 0 ? Math.round((unitsOccupied / unitsTotal) * 100) : 0,
        waitingListSize,
        tasksTotal: tasks.length,
        tasksCompletedWithinSlaPct:
          completedTasks.length > 0
            ? Math.round((onTimeTasks.length / completedTasks.length) * 100)
            : 100,
        violationsApprovedCount: violations.length,
        totalDeductions,
        totalInvoiced,
        totalCollected,
        totalOverdue,
        aging: { days0to30: d0, days31to60: d31, days61to90: d61, days90Plus: d90 },
      };
    }
  );
}
