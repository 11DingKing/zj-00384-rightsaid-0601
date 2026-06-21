const {
  getDb,
  TICKET_TYPES,
  TICKET_STATUSES,
  TICKET_TYPE_LABELS,
  TICKET_STATUS_LABELS,
  TICKET_OPEN_STATUSES,
  TICKET_CLOSED_STATUSES,
  TICKET_STATUS_GROUPS,
  TICKET_STATUS_GROUP_LABELS,
  MEDIATION_RESULTS,
  MEDIATION_RESULT_LABELS,
  MEDIATION_SUCCESS_RESULTS,
  MEDIATION_FAILURE_RESULTS,
  CLAIM_BENEFIT_STATUSES,
  isMediationSuccess,
  isTicketOpen,
  isTicketClosed,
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

    let openCount = 0;
    let closedCount = 0;
    rows.forEach((r) => {
      if (TICKET_OPEN_STATUSES.includes(r.status)) openCount += r.count;
      if (TICKET_CLOSED_STATUSES.includes(r.status)) closedCount += r.count;
    });

    const result = {
      total,
      open_count: openCount,
      closed_count: closedCount,
      by_status: {},
      by_status_label: {},
      by_group: {
        [TICKET_STATUS_GROUPS.OPEN]: openCount,
        [TICKET_STATUS_GROUPS.CLOSED]: closedCount,
      },
      by_group_label: {
        [TICKET_STATUS_GROUP_LABELS[TICKET_STATUS_GROUPS.OPEN]]: openCount,
        [TICKET_STATUS_GROUP_LABELS[TICKET_STATUS_GROUPS.CLOSED]]: closedCount,
      },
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

    const by_type = {};
    const by_type_label = {};
    Object.values(TICKET_TYPES).forEach((type) => {
      const found = byTypeRows.find((r) => r.type === type);
      const total = found ? found.total_closed : 0;
      const withResult = found ? found.with_result_count || 0 : 0;
      const success = found ? found.success_count || 0 : 0;
      const failure = found ? found.failure_count || 0 : 0;
      const escalated = found ? found.escalated_count || 0 : 0;
      by_type[type] = {
        total_closed: total,
        with_mediation_result: withResult,
        success_count: success,
        failure_count: failure,
        escalated_count: escalated,
        success_rate:
          total > 0 ? parseFloat(((success / total) * 100).toFixed(2)) : 0,
        success_rate_display:
          total > 0 ? `${((success / total) * 100).toFixed(1)}%` : "0%",
        mediation_rate:
          total > 0 ? parseFloat(((withResult / total) * 100).toFixed(2)) : 0,
        mediation_rate_display:
          total > 0 ? `${((withResult / total) * 100).toFixed(1)}%` : "0%",
      };
      by_type_label[TICKET_TYPE_LABELS[type] || type] = by_type[type];
    });

    return {
      total_closed: totalClosed || 0,
      with_mediation_result: withMediationResultClosed || 0,
      success_count: successClosed || 0,
      failure_count: failureClosed || 0,
      escalated_total: escalatedTotal || 0,
      escalated_closed: escalatedClosed || 0,
      overall_success_rate:
        totalClosed > 0
          ? parseFloat(((successClosed / totalClosed) * 100).toFixed(2))
          : 0,
      overall_success_rate_display:
        totalClosed > 0
          ? `${((successClosed / totalClosed) * 100).toFixed(1)}%`
          : "0%",
      overall_mediation_rate:
        totalClosed > 0
          ? parseFloat(
              ((withMediationResultClosed / totalClosed) * 100).toFixed(2),
            )
          : 0,
      overall_mediation_rate_display:
        totalClosed > 0
          ? `${((withMediationResultClosed / totalClosed) * 100).toFixed(1)}%`
          : "0%",
      by_type,
      by_type_label,
    };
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

    const totalApproved = claimStats
      .filter((r) => CLAIM_BENEFIT_STATUSES.includes(r.status))
      .reduce((s, r) => s + r.total_amount, 0);

    const totalPaid =
      claimStats.find((r) => r.status === "paid")?.total_amount || 0;
    const approvedClaimsCount = claimStats
      .filter((r) => CLAIM_BENEFIT_STATUSES.includes(r.status))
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
      const foundBenefit = byCategoryBenefitRows.find(
        (r) => r.category === cat,
      );
      by_category[cat] = {
        category: cat,
        label: categoryLabels[cat] || cat,
        registered_workers: found ? found.registered_workers : 0,
        registrations: found ? found.registrations : 0,
        benefited_workers: foundBenefit ? foundBenefit.benefited_workers : 0,
        benefit_claims: foundBenefit ? foundBenefit.benefit_claims : 0,
        benefit_amount: foundBenefit ? foundBenefit.benefit_amount : 0,
      };
    });

    const by_policy = byPolicyRows.map((r) => {
      const benefitInfo = byPolicyBenefitRows.find((b) => b.id === r.id);
      return {
        ...r,
        benefited_workers: benefitInfo ? benefitInfo.benefited_workers : 0,
        benefit_claims: benefitInfo ? benefitInfo.benefit_claims : 0,
        benefit_amount: benefitInfo ? benefitInfo.benefit_amount : 0,
        registration_rate:
          totalWorkers > 0
            ? parseFloat(
                ((r.registered_workers / totalWorkers) * 100).toFixed(2),
              )
            : 0,
        registration_rate_display:
          totalWorkers > 0
            ? `${((r.registered_workers / totalWorkers) * 100).toFixed(1)}%`
            : "0%",
        benefit_rate:
          totalWorkers > 0
            ? parseFloat(
                (
                  ((benefitInfo ? benefitInfo.benefited_workers : 0) /
                    totalWorkers) *
                  100
                ).toFixed(2),
              )
            : 0,
        benefit_rate_display:
          totalWorkers > 0
            ? `${(
                ((benefitInfo ? benefitInfo.benefited_workers : 0) /
                  totalWorkers) *
                100
              ).toFixed(1)}%`
            : "0%",
      };
    });

    return {
      total_workers: totalWorkers,
      registered_workers: registeredWorkers,
      unregistered_workers: Math.max(0, totalWorkers - registeredWorkers),
      benefited_workers: benefitedWorkers,
      unbenefited_workers: Math.max(0, totalWorkers - benefitedWorkers),
      registration_rate:
        totalWorkers > 0
          ? parseFloat(((registeredWorkers / totalWorkers) * 100).toFixed(2))
          : 0,
      registration_rate_display:
        totalWorkers > 0
          ? `${((registeredWorkers / totalWorkers) * 100).toFixed(1)}%`
          : "0%",
      benefit_rate:
        totalWorkers > 0
          ? parseFloat(((benefitedWorkers / totalWorkers) * 100).toFixed(2))
          : 0,
      benefit_rate_display:
        totalWorkers > 0
          ? `${((benefitedWorkers / totalWorkers) * 100).toFixed(1)}%`
          : "0%",
      covered_workers: registeredWorkers,
      uncovered_workers: Math.max(0, totalWorkers - registeredWorkers),
      coverage_rate:
        totalWorkers > 0
          ? parseFloat(((registeredWorkers / totalWorkers) * 100).toFixed(2))
          : 0,
      coverage_rate_display:
        totalWorkers > 0
          ? `${((registeredWorkers / totalWorkers) * 100).toFixed(1)}%`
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
    const issues = [];

    const byType = this.getTicketCountsByType();
    const byStatus = this.getTicketCountsByStatus();

    if (byType.total !== byStatus.total) {
      issues.push({
        level: "error",
        message: `总工单数不一致：按类型统计${byType.total}，按状态统计${byStatus.total}`,
      });
    }

    const openSum = TICKET_OPEN_STATUSES.reduce(
      (sum, s) => sum + (byStatus.by_status[s] || 0),
      0,
    );
    if (openSum !== byStatus.open_count) {
      issues.push({
        level: "error",
        message: `待办数不一致：各状态相加${openSum}，汇总数${byStatus.open_count}`,
      });
    }

    const closedSum = TICKET_CLOSED_STATUSES.reduce(
      (sum, s) => sum + (byStatus.by_status[s] || 0),
      0,
    );
    if (closedSum !== byStatus.closed_count) {
      issues.push({
        level: "error",
        message: `办结数不一致：各状态相加${closedSum}，汇总数${byStatus.closed_count}`,
      });
    }

    if (byStatus.open_count + byStatus.closed_count !== byStatus.total) {
      issues.push({
        level: "error",
        message: `待办+办结≠总数：待办${byStatus.open_count} + 办结${byStatus.closed_count} = ${byStatus.open_count + byStatus.closed_count}，总数${byStatus.total}`,
      });
    }

    const mediationRate = this.getMediationSuccessRate();
    if (mediationRate.total_closed !== byStatus.closed_count) {
      issues.push({
        level: "error",
        message: `调解成功率分母不一致：调解统计${mediationRate.total_closed}，状态统计${byStatus.closed_count}`,
      });
    }

    if (mediationRate.success_count > mediationRate.with_mediation_result) {
      issues.push({
        level: "error",
        message: `调解成功数大于有调解结果数：成功${mediationRate.success_count}，有结果${mediationRate.with_mediation_result}`,
      });
    }

    if (mediationRate.with_mediation_result > mediationRate.total_closed) {
      issues.push({
        level: "error",
        message: `有调解结果数大于总结办数：有结果${mediationRate.with_mediation_result}，总结办${mediationRate.total_closed}`,
      });
    }

    const coverage = this.getPolicyCoverage();
    if (coverage.benefited_workers > coverage.registered_workers) {
      issues.push({
        level: "warning",
        message: `实际受益人数大于登记人数：受益${coverage.benefited_workers}，登记${coverage.registered_workers}（可能存在未登记直接申领的情况）`,
      });
    }

    if (coverage.registered_workers > coverage.total_workers) {
      issues.push({
        level: "error",
        message: `登记人数大于总人数：登记${coverage.registered_workers}，总人数${coverage.total_workers}`,
      });
    }

    if (coverage.benefited_workers > coverage.total_workers) {
      issues.push({
        level: "error",
        message: `受益人数大于总人数：受益${coverage.benefited_workers}，总人数${coverage.total_workers}`,
      });
    }

    const avgTime = this.getAverageResolutionTime();
    if (avgTime.total_closed !== byStatus.closed_count) {
      issues.push({
        level: "error",
        message: `平均办结时长分母不一致：时长统计${avgTime.total_closed}，状态统计${byStatus.closed_count}`,
      });
    }

    const completion = this.getCompletionStatistics();
    if (completion.total_closed !== byStatus.closed_count) {
      issues.push({
        level: "error",
        message: `办结完整度统计分母不一致：完整度统计${completion.total_closed}，状态统计${byStatus.closed_count}`,
      });
    }

    const errors = issues.filter((i) => i.level === "error");
    const warnings = issues.filter((i) => i.level === "warning");

    return {
      valid: errors.length === 0,
      total_checks: 11,
      error_count: errors.length,
      warning_count: warnings.length,
      issues,
      summary:
        errors.length > 0
          ? `发现${errors.length}个错误，${warnings.length}个警告，数据口径不一致`
          : warnings.length > 0
            ? `全部校验通过，${warnings.length}个警告提示`
            : "全部校验通过，数据口径一致",
    };
  }
}

module.exports = StatisticsDAO;
