const {
  getDb,
  TICKET_TYPES,
  TICKET_TYPE_LABELS,
  TICKET_STATUSES,
  TICKET_STATUS_LABELS,
  TICKET_OPEN_STATUSES,
  TICKET_CLOSED_STATUSES,
  MEDIATION_RESULTS,
  MEDIATION_SUCCESS_RESULTS,
  MEDIATION_FAILURE_RESULTS,
  CLAIM_BENEFIT_STATUSES,
} = require("./constants");

const {
  calcTicketCountsByType,
  calcTicketCountsByStatus,
  calcAverageResolutionTime,
  calcMediationSuccessRate,
  calcCompletionStatistics,
  calcPolicyCoverage,
  validateConsistency,
} = require("../services/policyStatsService");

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
    return calcTicketCountsByType(rows);
  }

  getTicketCountsByStatus() {
    const rows = this.db
      .prepare(
        `
      SELECT status, COUNT(*) as count FROM tickets GROUP BY status ORDER BY count DESC
    `,
      )
      .all();
    return calcTicketCountsByStatus(rows);
  }

  getAverageResolutionTime() {
    const placeholders = TICKET_CLOSED_STATUSES.map(() => "?").join(",");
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
      WHERE status IN (${placeholders})
    `,
      )
      .get(...TICKET_CLOSED_STATUSES);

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
      WHERE status IN (${placeholders})
      GROUP BY type
    `,
      )
      .all(...TICKET_CLOSED_STATUSES);

    return calcAverageResolutionTime(row, byTypeRows);
  }

  getMediationSuccessRate() {
    const closedPlaceholders = TICKET_CLOSED_STATUSES.map(() => "?").join(",");
    const totalClosed = this.db
      .prepare(
        `
      SELECT COUNT(*) as c FROM tickets WHERE status IN (${closedPlaceholders})
    `,
      )
      .get(...TICKET_CLOSED_STATUSES).c;

    const withMediationResultClosed = this.db
      .prepare(
        `
      SELECT COUNT(*) as c FROM tickets
      WHERE status IN (${closedPlaceholders}) AND mediation_result IS NOT NULL
    `,
      )
      .get(...TICKET_CLOSED_STATUSES).c;

    const successPlaceholders = MEDIATION_SUCCESS_RESULTS.map(() => "?").join(
      ",",
    );
    const successClosed = this.db
      .prepare(
        `
      SELECT COUNT(*) as c FROM tickets
      WHERE status IN (${closedPlaceholders}) AND mediation_result IN (${successPlaceholders})
    `,
      )
      .get(...TICKET_CLOSED_STATUSES, ...MEDIATION_SUCCESS_RESULTS).c;

    const failurePlaceholders = MEDIATION_FAILURE_RESULTS.map(() => "?").join(
      ",",
    );
    const failureClosed = this.db
      .prepare(
        `
      SELECT COUNT(*) as c FROM tickets
      WHERE status IN (${closedPlaceholders}) AND mediation_result IN (${failurePlaceholders})
    `,
      )
      .get(...TICKET_CLOSED_STATUSES, ...MEDIATION_FAILURE_RESULTS).c;

    const escalatedClosed = this.db
      .prepare(
        `
      SELECT COUNT(*) as c FROM tickets
      WHERE status IN (${closedPlaceholders}) AND escalated_at IS NOT NULL
    `,
      )
      .get(...TICKET_CLOSED_STATUSES).c;

    const escalatedTotal = this.db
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
        SUM(CASE WHEN t.mediation_result IS NOT NULL THEN 1 ELSE 0 END) as with_result_count,
        SUM(
          CASE WHEN t.mediation_result IN (${successPlaceholders}) THEN 1 ELSE 0 END
        ) as success_count,
        SUM(
          CASE WHEN t.mediation_result IN (${failurePlaceholders}) THEN 1 ELSE 0 END
        ) as failure_count,
        SUM(CASE WHEN t.escalated_at IS NOT NULL THEN 1 ELSE 0 END) as escalated_count
      FROM tickets t
      WHERE t.status IN (${closedPlaceholders})
      GROUP BY t.type
    `,
      )
      .all(
        ...MEDIATION_SUCCESS_RESULTS,
        ...MEDIATION_FAILURE_RESULTS,
        ...TICKET_CLOSED_STATUSES,
      );

    return calcMediationSuccessRate(
      {
        totalClosed,
        withMediationResultClosed,
        successClosed,
        failureClosed,
        escalatedClosed,
        escalatedTotal,
      },
      byTypeRows,
    );
  }

  getCompletionStatistics() {
    const placeholders = TICKET_CLOSED_STATUSES.map(() => "?").join(",");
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
      WHERE status IN (${placeholders})
    `,
      )
      .get(...TICKET_CLOSED_STATUSES);

    const byResultRows = this.db
      .prepare(
        `
      SELECT
        COALESCE(mediation_result, 'unset') as mediation_result,
        COUNT(*) as count
      FROM tickets
      WHERE status IN (${placeholders})
      GROUP BY mediation_result
    `,
      )
      .all(...TICKET_CLOSED_STATUSES);

    return calcCompletionStatistics(row, byResultRows);
  }

  getPolicyCoverage() {
    const totalWorkers =
      this.db
        .prepare(
          `SELECT COUNT(*) as c FROM domestic_workers WHERE status = 'active'`,
        )
        .get().c || 0;

    const registeredWorkers =
      this.db
        .prepare(
          `
      SELECT COUNT(DISTINCT worker_id) as c FROM worker_policies
      WHERE worker_id IN (SELECT id FROM domestic_workers WHERE status = 'active')
    `,
        )
        .get().c || 0;

    const benefitPlaceholders = CLAIM_BENEFIT_STATUSES.map(() => "?").join(",");
    const benefitedWorkers =
      this.db
        .prepare(
          `
      SELECT COUNT(DISTINCT pc.worker_id) as c FROM policy_claims pc
      WHERE pc.status IN (${benefitPlaceholders})
        AND pc.worker_id IN (SELECT id FROM domestic_workers WHERE status = 'active')
    `,
        )
        .get(...CLAIM_BENEFIT_STATUSES).c || 0;

    const byCategoryRows = this.db
      .prepare(
        `
      SELECT
        p.category,
        COUNT(DISTINCT wp.worker_id) as registered_workers,
        COUNT(wp.id) as registrations
      FROM worker_policies wp
      LEFT JOIN welfare_policies p ON wp.policy_id = p.id
      WHERE wp.worker_id IN (SELECT id FROM domestic_workers WHERE status = 'active')
      GROUP BY p.category
    `,
      )
      .all();

    const byCategoryBenefitRows = this.db
      .prepare(
        `
      SELECT
        p.category,
        COUNT(DISTINCT pc.worker_id) as benefited_workers,
        COUNT(DISTINCT pc.id) as benefit_claims,
        COALESCE(SUM(pc.approved_amount), 0) as benefit_amount
      FROM policy_claims pc
      LEFT JOIN welfare_policies p ON pc.policy_id = p.id
      WHERE pc.status IN (${benefitPlaceholders})
        AND pc.worker_id IN (SELECT id FROM domestic_workers WHERE status = 'active')
      GROUP BY p.category
    `,
      )
      .all(...CLAIM_BENEFIT_STATUSES);

    const byPolicyRows = this.db
      .prepare(
        `
      SELECT
        p.id, p.policy_code, p.policy_name, p.category,
        COUNT(DISTINCT wp.worker_id) as registered_workers,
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

    const byPolicyBenefitRows = this.db
      .prepare(
        `
      SELECT
        p.id, p.policy_code,
        COUNT(DISTINCT pc.worker_id) as benefited_workers,
        COUNT(pc.id) as benefit_claims,
        COALESCE(SUM(pc.approved_amount), 0) as benefit_amount
      FROM welfare_policies p
      LEFT JOIN policy_claims pc ON pc.policy_id = p.id
        AND pc.status IN (${benefitPlaceholders})
        AND pc.worker_id IN (SELECT id FROM domestic_workers WHERE status = 'active')
      WHERE p.status = 'active'
      GROUP BY p.id
    `,
      )
      .all(...CLAIM_BENEFIT_STATUSES);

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

    return calcPolicyCoverage({
      totalWorkers,
      registeredWorkers,
      benefitedWorkers,
      byCategoryRows,
      byCategoryBenefitRows,
      byPolicyRows,
      byPolicyBenefitRows,
      claimStats,
    });
  }

  getSpecialistWorkloads() {
    const openPlaceholders = TICKET_OPEN_STATUSES.map(() => "?").join(",");
    const rows = this.db
      .prepare(
        `
      SELECT
        s.id, s.name, s.employee_id, s.specialty, s.level, s.phone,
        COUNT(t.id) as total_assigned,
        SUM(CASE WHEN t.status = 'pending' THEN 1 ELSE 0 END) as pending_count,
        SUM(CASE WHEN t.status = 'mediating' THEN 1 ELSE 0 END) as mediating_count,
        SUM(CASE WHEN t.status = 'mediated' THEN 1 ELSE 0 END) as mediated_count,
        SUM(CASE WHEN t.status = 'escalated' THEN 1 ELSE 0 END) as escalated_count,
        SUM(CASE WHEN t.status = 'closed' THEN 1 ELSE 0 END) as closed_count
      FROM specialists s
      LEFT JOIN tickets t ON t.specialist_id = s.id OR t.escalated_to = s.id
      GROUP BY s.id
      ORDER BY s.level, s.name
    `,
      )
      .all();

    return rows.map((r) => {
      const openCount = TICKET_OPEN_STATUSES.reduce((sum, status) => {
        const key = `${status}_count`;
        return sum + (r[key] || 0);
      }, 0);
      return {
        ...r,
        open_count: openCount,
        specialty_label: TICKET_TYPE_LABELS[r.specialty] || r.specialty,
      };
    });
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
    const statusCounts = this.getTicketCountsByStatus();
    const coverage = this.getPolicyCoverage();
    return {
      overview: {
        total_tickets: this.getTicketCountsByType().total,
        open_tickets: statusCounts.open_count,
        pending_tickets: statusCounts.by_status[TICKET_STATUSES.PENDING] || 0,
        mediating_tickets:
          statusCounts.by_status[TICKET_STATUSES.MEDIATING] || 0,
        mediated_tickets: statusCounts.by_status[TICKET_STATUSES.MEDIATED] || 0,
        escalated_tickets:
          statusCounts.by_status[TICKET_STATUSES.ESCALATED] || 0,
        closed_tickets: statusCounts.closed_count,
        total_workers: coverage.total_workers,
        registered_workers: coverage.registered_workers,
        benefited_workers: coverage.benefited_workers,
        covered_workers: coverage.covered_workers,
      },
      ticket_counts_by_type: this.getTicketCountsByType(),
      ticket_counts_by_status: statusCounts,
      average_resolution_time: this.getAverageResolutionTime(),
      mediation_success_rate: this.getMediationSuccessRate(),
      completion_statistics: this.getCompletionStatistics(),
      policy_coverage: coverage,
      specialist_workloads: this.getSpecialistWorkloads(),
    };
  }

  validateConsistency() {
    const byType = this.getTicketCountsByType();
    const byStatus = this.getTicketCountsByStatus();
    const mediationRate = this.getMediationSuccessRate();
    const coverage = this.getPolicyCoverage();
    const avgTime = this.getAverageResolutionTime();
    const completion = this.getCompletionStatistics();

    return validateConsistency({
      byType,
      byStatus,
      mediationRate,
      coverage,
      avgTime,
      completion,
    });
  }
}

module.exports = StatisticsDAO;
