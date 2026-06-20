const {
  getDb,
  TICKET_TYPES,
  TICKET_STATUSES,
  TICKET_TYPE_LABELS,
  TICKET_STATUS_LABELS,
  MEDIATION_RESULTS,
  MEDIATION_RESULT_LABELS,
} = require("./constants");

class StatisticsDAO {
  constructor() {
    this.db = getDb();
  }

  getTicketCountsByType() {
    const rows = this.db
      .prepare(
        `
      SELECT type, COUNT(*) as count FROM tickets GROUP BY type ORDER BY count DESC
    `,
      )
      .all();
    const total = rows.reduce((s, r) => s + r.count, 0);
    const result = {
      total,
      by_type: {},
      by_type_label: {},
    };
    Object.values(TICKET_TYPES).forEach((type) => {
      const found = rows.find((r) => r.type === type);
      result.by_type[type] = found ? found.count : 0;
      result.by_type_label[TICKET_TYPE_LABELS[type] || type] = found
        ? found.count
        : 0;
    });
    return result;
  }

  getTicketCountsByStatus() {
    const rows = this.db
      .prepare(
        `
      SELECT status, COUNT(*) as count FROM tickets GROUP BY status ORDER BY count DESC
    `,
      )
      .all();
    const total = rows.reduce((s, r) => s + r.count, 0);
    const result = {
      total,
      by_status: {},
      by_status_label: {},
    };
    Object.values(TICKET_STATUSES).forEach((status) => {
      const found = rows.find((r) => r.status === status);
      result.by_status[status] = found ? found.count : 0;
      result.by_status_label[TICKET_STATUS_LABELS[status] || status] = found
        ? found.count
        : 0;
    });
    return result;
  }

  getAverageResolutionTime() {
    const row = this.db
      .prepare(
        `
      SELECT
        COUNT(*) as total,
        AVG(
          CASE
            WHEN closed_at IS NOT NULL AND created_at IS NOT NULL
            THEN (julianday(closed_at) - julianday(created_at)) * 24
            ELSE NULL
          END
        ) as avg_hours,
        AVG(
          CASE
            WHEN closed_at IS NOT NULL AND created_at IS NOT NULL
            THEN (julianday(closed_at) - julianday(created_at))
            ELSE NULL
          END
        ) as avg_days
      FROM tickets
      WHERE closed_at IS NOT NULL
    `,
      )
      .get();

    const byTypeRows = this.db
      .prepare(
        `
      SELECT
        type,
        COUNT(*) as count,
        AVG(
          CASE
            WHEN closed_at IS NOT NULL AND created_at IS NOT NULL
            THEN (julianday(closed_at) - julianday(created_at)) * 24
            ELSE NULL
          END
        ) as avg_hours,
        AVG(
          CASE
            WHEN closed_at IS NOT NULL AND created_at IS NOT NULL
            THEN (julianday(closed_at) - julianday(created_at))
            ELSE NULL
          END
        ) as avg_days
      FROM tickets
      WHERE closed_at IS NOT NULL
      GROUP BY type
    `,
      )
      .all();

    const by_type = {};
    const by_type_label = {};
    Object.values(TICKET_TYPES).forEach((type) => {
      const found = byTypeRows.find((r) => r.type === type);
      by_type[type] = {
        count: found ? found.count : 0,
        avg_hours: found ? parseFloat(found.avg_hours?.toFixed(2)) : 0,
        avg_days: found ? parseFloat(found.avg_days?.toFixed(2)) : 0,
        avg_human: this._formatHours(found ? found.avg_hours : 0),
      };
      by_type_label[TICKET_TYPE_LABELS[type] || type] = by_type[type];
    });

    return {
      total_closed: row.total || 0,
      overall_avg_hours: row.avg_hours
        ? parseFloat(row.avg_hours.toFixed(2))
        : 0,
      overall_avg_days: row.avg_days ? parseFloat(row.avg_days.toFixed(2)) : 0,
      overall_avg_human: this._formatHours(row.avg_hours || 0),
      by_type,
      by_type_label,
    };
  }

  _formatHours(hours) {
    if (!hours) return "0小时";
    const h = parseFloat(hours);
    if (h < 24) return `${h.toFixed(1)}小时`;
    const days = h / 24;
    if (days < 30) return `${days.toFixed(1)}天`;
    return `${(days / 30).toFixed(1)}个月`;
  }

  getMediationSuccessRate() {
    const totalClosed = this.db
      .prepare(
        `
      SELECT COUNT(*) as c FROM tickets WHERE status = 'closed'
    `,
      )
      .get().c;

    const mediatedClosed = this.db
      .prepare(
        `
      SELECT COUNT(*) as c FROM tickets
      WHERE status = 'closed' AND mediation_result IS NOT NULL
        AND mediation_result IN ('agreed', 'partially_agreed', 'insurance_claimed')
    `,
      )
      .get().c;

    const escalated = this.db
      .prepare(
        `
      SELECT COUNT(*) as c FROM tickets WHERE escalated_at IS NOT NULL
    `,
      )
      .get().c;

    const byTypeRows = this.db
      .prepare(
        `
      SELECT
        t.type,
        COUNT(*) as total_closed,
        SUM(
          CASE WHEN t.mediation_result IN ('agreed', 'partially_agreed', 'insurance_claimed') THEN 1 ELSE 0 END
        ) as success_count
      FROM tickets t
      WHERE t.status = 'closed'
      GROUP BY t.type
    `,
      )
      .all();

    const by_type = {};
    const by_type_label = {};
    Object.values(TICKET_TYPES).forEach((type) => {
      const found = byTypeRows.find((r) => r.type === type);
      const total = found ? found.total_closed : 0;
      const success = found ? found.success_count || 0 : 0;
      by_type[type] = {
        total_closed: total,
        success_count: success,
        rate: total > 0 ? parseFloat(((success / total) * 100).toFixed(2)) : 0,
        rate_display:
          total > 0 ? `${((success / total) * 100).toFixed(1)}%` : "0%",
      };
      by_type_label[TICKET_TYPE_LABELS[type] || type] = by_type[type];
    });

    return {
      total_closed: totalClosed || 0,
      success_count: mediatedClosed || 0,
      escalated_count: escalated || 0,
      overall_rate:
        totalClosed > 0
          ? parseFloat(((mediatedClosed / totalClosed) * 100).toFixed(2))
          : 0,
      overall_rate_display:
        totalClosed > 0
          ? `${((mediatedClosed / totalClosed) * 100).toFixed(1)}%`
          : "0%",
      by_type,
      by_type_label,
    };
  }

  getCompletionStatistics() {
    const row = this.db
      .prepare(
        `
      SELECT
        COUNT(*) as total_closed,
        SUM(CASE WHEN mediation_result IS NOT NULL THEN 1 ELSE 0 END) as with_mediation_result,
        SUM(CASE WHEN mediation_summary IS NOT NULL AND mediation_summary != '' THEN 1 ELSE 0 END) as with_mediation_summary,
        SUM(CASE WHEN final_result IS NOT NULL AND final_result != '' THEN 1 ELSE 0 END) as with_final_result,
        SUM(
          CASE WHEN mediation_result IS NOT NULL
                AND mediation_summary IS NOT NULL AND mediation_summary != ''
                AND final_result IS NOT NULL AND final_result != ''
            THEN 1 ELSE 0 END
        ) as with_full_conclusion
      FROM tickets
      WHERE status = 'closed'
    `,
      )
      .get();

    const byResultRows = this.db
      .prepare(
        `
      SELECT
        COALESCE(mediation_result, 'unset') as mediation_result,
        COUNT(*) as count
      FROM tickets
      WHERE status = 'closed'
      GROUP BY mediation_result
    `,
      )
      .all();

    const by_mediation_result = {};
    const by_mediation_result_label = {};
    Object.values(MEDIATION_RESULTS).forEach((r) => {
      const found = byResultRows.find((x) => x.mediation_result === r);
      by_mediation_result[r] = found ? found.count : 0;
      by_mediation_result_label[MEDIATION_RESULT_LABELS[r] || r] = found
        ? found.count
        : 0;
    });
    const unset = byResultRows.find((x) => x.mediation_result === "unset");
    by_mediation_result.unset = unset ? unset.count : 0;
    by_mediation_result_label["未沉淀调解结论"] = unset ? unset.count : 0;

    const totalClosed = row.total_closed || 0;
    const withFull = row.with_full_conclusion || 0;
    return {
      total_closed: totalClosed,
      closed_with_mediation_result: row.with_mediation_result || 0,
      closed_with_mediation_summary: row.with_mediation_summary || 0,
      closed_with_final_result: row.with_final_result || 0,
      closed_with_full_conclusion: withFull,
      closed_without_full_conclusion: Math.max(0, totalClosed - withFull),
      conclusion_rate:
        totalClosed > 0
          ? parseFloat(((withFull / totalClosed) * 100).toFixed(2))
          : 0,
      conclusion_rate_display:
        totalClosed > 0
          ? `${((withFull / totalClosed) * 100).toFixed(1)}%`
          : "0%",
      by_mediation_result,
      by_mediation_result_label,
    };
  }

  getPolicyCoverage() {
    const totalWorkers =
      this.db
        .prepare(
          `SELECT COUNT(*) as c FROM domestic_workers WHERE status = 'active'`,
        )
        .get().c || 0;
    const coveredWorkers =
      this.db
        .prepare(
          `
      SELECT COUNT(DISTINCT worker_id) as c FROM worker_policies
      WHERE worker_id IN (SELECT id FROM domestic_workers WHERE status = 'active')
    `,
        )
        .get().c || 0;

    const byCategoryRows = this.db
      .prepare(
        `
      SELECT
        p.category,
        COUNT(DISTINCT wp.worker_id) as covered_workers,
        COUNT(wp.id) as registrations
      FROM worker_policies wp
      LEFT JOIN welfare_policies p ON wp.policy_id = p.id
      WHERE wp.worker_id IN (SELECT id FROM domestic_workers WHERE status = 'active')
      GROUP BY p.category
    `,
      )
      .all();

    const byPolicyRows = this.db
      .prepare(
        `
      SELECT
        p.id, p.policy_code, p.policy_name, p.category,
        COUNT(DISTINCT wp.worker_id) as covered_workers,
        COUNT(wp.id) as registrations
      FROM welfare_policies p
      LEFT JOIN worker_policies wp ON wp.policy_id = p.id
        AND wp.worker_id IN (SELECT id FROM domestic_workers WHERE status = 'active')
      WHERE p.status = 'active'
      GROUP BY p.id
      ORDER BY p.category, registrations DESC
    `,
      )
      .all();

    const claimStats = this.db
      .prepare(
        `
      SELECT
        pc.status,
        COUNT(*) as count,
        COALESCE(SUM(pc.approved_amount), 0) as total_amount
      FROM policy_claims pc
      GROUP BY pc.status
    `,
      )
      .all();

    const totalApproved = claimStats
      .filter((r) => ["approved", "paid"].includes(r.status))
      .reduce((s, r) => s + r.total_amount, 0);

    const totalPaid =
      claimStats.find((r) => r.status === "paid")?.total_amount || 0;
    const approvedClaimsCount = claimStats
      .filter((r) => ["approved", "paid"].includes(r.status))
      .reduce((s, r) => s + r.count, 0);

    const by_category = {};
    const categories = ["insurance", "subsidy", "welfare"];
    const categoryLabels = {
      insurance: "保险类",
      subsidy: "补贴类",
      welfare: "帮扶救助类",
    };
    categories.forEach((cat) => {
      const found = byCategoryRows.find((r) => r.category === cat);
      by_category[cat] = {
        category: cat,
        label: categoryLabels[cat] || cat,
        covered_workers: found ? found.covered_workers : 0,
        registrations: found ? found.registrations : 0,
      };
    });

    const by_policy = byPolicyRows.map((r) => ({
      ...r,
      coverage_rate:
        totalWorkers > 0
          ? parseFloat(((r.covered_workers / totalWorkers) * 100).toFixed(2))
          : 0,
      coverage_rate_display:
        totalWorkers > 0
          ? `${((r.covered_workers / totalWorkers) * 100).toFixed(1)}%`
          : "0%",
    }));

    return {
      total_workers: totalWorkers,
      covered_workers: coveredWorkers,
      uncovered_workers: Math.max(0, totalWorkers - coveredWorkers),
      coverage_rate:
        totalWorkers > 0
          ? parseFloat(((coveredWorkers / totalWorkers) * 100).toFixed(2))
          : 0,
      coverage_rate_display:
        totalWorkers > 0
          ? `${((coveredWorkers / totalWorkers) * 100).toFixed(1)}%`
          : "0%",
      by_category,
      by_policy,
      claims: {
        total: claimStats.reduce((s, r) => s + r.count, 0),
        pending: claimStats.find((r) => r.status === "pending")?.count || 0,
        reviewing: claimStats.find((r) => r.status === "reviewing")?.count || 0,
        approved: approvedClaimsCount,
        rejected: claimStats.find((r) => r.status === "rejected")?.count || 0,
        paid: claimStats.find((r) => r.status === "paid")?.count || 0,
        total_approved_amount: totalApproved,
        total_paid_amount: totalPaid,
      },
    };
  }

  getSpecialistWorkloads() {
    return this.db
      .prepare(
        `
      SELECT
        s.id, s.name, s.employee_id, s.specialty, s.level, s.phone,
        COUNT(t.id) as total_assigned,
        SUM(CASE WHEN t.status = 'pending' THEN 1 ELSE 0 END) as pending_count,
        SUM(CASE WHEN t.status = 'mediating' THEN 1 ELSE 0 END) as mediating_count,
        SUM(CASE WHEN t.status = 'mediated' THEN 1 ELSE 0 END) as mediated_count,
        SUM(CASE WHEN t.status = 'closed' THEN 1 ELSE 0 END) as closed_count,
        SUM(CASE WHEN t.escalated_to = s.id THEN 1 ELSE 0 END) as escalated_count
      FROM specialists s
      LEFT JOIN tickets t ON t.specialist_id = s.id OR t.escalated_to = s.id
      GROUP BY s.id
      ORDER BY s.level, s.name
    `,
      )
      .all()
      .map((r) => ({
        ...r,
        open_count: (r.pending_count || 0) + (r.mediating_count || 0),
        specialty_label: TICKET_TYPE_LABELS[r.specialty] || r.specialty,
      }));
  }

  getTicketTimeline(days = 30) {
    const rows = this.db
      .prepare(
        `
      SELECT
        DATE(created_at) as date,
        type,
        COUNT(*) as count
      FROM tickets
      WHERE created_at >= DATE('now', 'localtime', ?)
      GROUP BY DATE(created_at), type
      ORDER BY date
    `,
      )
      .all(`-${days} day`);

    const dateMap = {};
    rows.forEach((r) => {
      if (!dateMap[r.date]) {
        dateMap[r.date] = { date: r.date, total: 0 };
        Object.values(TICKET_TYPES).forEach((t) => (dateMap[r.date][t] = 0));
      }
      dateMap[r.date][r.type] = r.count;
      dateMap[r.date].total += r.count;
    });

    const result = [];
    const today = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().substring(0, 10);
      result.push(
        dateMap[dateStr] || {
          date: dateStr,
          total: 0,
          ...Object.fromEntries(Object.values(TICKET_TYPES).map((t) => [t, 0])),
        },
      );
    }
    return result;
  }

  getFullDashboard() {
    return {
      overview: {
        total_tickets: this.getTicketCountsByType().total,
        pending_tickets:
          this.getTicketCountsByStatus().by_status[TICKET_STATUSES.PENDING] ||
          0,
        mediating_tickets:
          this.getTicketCountsByStatus().by_status[TICKET_STATUSES.MEDIATING] ||
          0,
        closed_tickets:
          this.getTicketCountsByStatus().by_status[TICKET_STATUSES.CLOSED] || 0,
        total_workers: this.getPolicyCoverage().total_workers,
        covered_workers: this.getPolicyCoverage().covered_workers,
      },
      ticket_counts_by_type: this.getTicketCountsByType(),
      ticket_counts_by_status: this.getTicketCountsByStatus(),
      average_resolution_time: this.getAverageResolutionTime(),
      mediation_success_rate: this.getMediationSuccessRate(),
      completion_statistics: this.getCompletionStatistics(),
      policy_coverage: this.getPolicyCoverage(),
      specialist_workloads: this.getSpecialistWorkloads(),
    };
  }
}

module.exports = StatisticsDAO;
