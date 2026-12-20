import type { D1Database } from '@cloudflare/workers-types';
import { nowSeconds } from '../../shared/time.ts';
import type { DeskAnalytics, OperatorCsatRow } from '../../shared/types.ts';

export const SLA_OVERDUE_SECONDS = 30 * 60;

interface CountRow { count: number; }
interface StatusCountRow { status: string; count: number; }
interface HandlerCountRow { handled_by: string; count: number; }
interface RatingAggRow { avg_rating: number | null; rating_count: number; }
interface OperatorCsatDbRow { assigned_operator_id: string; avg_rating: number; rating_count: number; }
interface FrtAggRow { avg_frt: number | null; }

export async function queryDeskAnalytics(db: D1Database): Promise<DeskAnalytics> {
  const overdueCutoff = nowSeconds() - SLA_OVERDUE_SECONDS;
  const [totalsRes, statusRes, overdueRes, closedRes, ratingRes, opCsatRes, frtRes, kbCountRes] = await db.batch([
    db.prepare('SELECT COUNT(*) AS count FROM support_tickets'),
    db.prepare('SELECT status, COUNT(*) AS count FROM support_tickets GROUP BY status'),
    db.prepare("SELECT COUNT(*) AS count FROM support_tickets WHERE status = 'waiting_operator' AND last_message_at <= ?").bind(overdueCutoff),
    db.prepare("SELECT handled_by, COUNT(*) AS count FROM support_tickets WHERE status = 'closed' GROUP BY handled_by"),
    db.prepare('SELECT AVG(rating) AS avg_rating, COUNT(rating) AS rating_count FROM support_tickets WHERE rating IS NOT NULL'),
    db.prepare(`SELECT assigned_operator_id, AVG(rating) AS avg_rating, COUNT(rating) AS rating_count
      FROM support_tickets WHERE rating IS NOT NULL AND assigned_operator_id IS NOT NULL
      GROUP BY assigned_operator_id ORDER BY avg_rating DESC`),
    db.prepare('SELECT AVG(first_operator_reply_at - created_at) AS avg_frt FROM support_tickets WHERE first_operator_reply_at IS NOT NULL'),
    db.prepare('SELECT COUNT(*) AS count FROM support_kb_articles WHERE active = 1'),
  ]);

  const byStatus = Object.fromEntries((statusRes.results as unknown as StatusCountRow[]).map((r) => [r.status, r.count]));
  const closedByHandler = Object.fromEntries((closedRes.results as unknown as HandlerCountRow[]).map((r) => [r.handled_by, r.count]));
  const closedAi = closedByHandler.ai ?? 0;
  const closedTotal = closedAi + (closedByHandler.operator ?? 0);
  const ratingRow = ratingRes.results[0] as RatingAggRow | undefined;
  const frtRow = frtRes.results[0] as FrtAggRow | undefined;
  const operatorCsat: OperatorCsatRow[] = (opCsatRes.results as unknown as OperatorCsatDbRow[]).map((r) => ({
    operatorId: r.assigned_operator_id,
    avgRating: Number(r.avg_rating.toFixed(2)),
    ratingCount: r.rating_count,
  }));

  return {
    totalTickets: (totalsRes.results[0] as CountRow | undefined)?.count ?? 0,
    waitingOperator: byStatus.waiting_operator ?? 0,
    overdueWaiting: (overdueRes.results[0] as CountRow | undefined)?.count ?? 0,
    inProgress: byStatus.in_progress ?? 0,
    aiActive: byStatus.ai_active ?? 0,
    closedTotal,
    aiDeflectionRate: closedTotal ? Math.round((closedAi / closedTotal) * 100) : null,
    avgRating: ratingRow?.avg_rating ? Number(ratingRow.avg_rating.toFixed(2)) : null,
    ratingCount: ratingRow?.rating_count ?? 0,
    avgFrtMinutes: frtRow?.avg_frt ? Math.max(1, Math.round(frtRow.avg_frt / 60)) : null,
    activeKbArticles: (kbCountRes.results[0] as CountRow | undefined)?.count ?? 0,
    operatorCsat,
  };
}
