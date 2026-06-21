const express = require("express");
const StatisticsDAO = require("../database/statisticsDAO");
const {
  getDb,
  TICKET_TYPES,
  TICKET_TYPE_LABELS,
  TICKET_STATUSES,
  TICKET_OPEN_STATUSES,
  TICKET_CLOSED_STATUSES,
  PRIORITY_LEVELS,
  PRIORITY_LABELS,
  RISK_LEVELS,
  RISK_LABELS,
  isTicketOpen,
  isTicketClosed,
} = require("../database/constants");

const router = express.Router();
const statsDAO = new StatisticsDAO();

function success(res, data = null, message = "ok") {
  res.json({ code: 0, message, data });
}
function fail(res, message = "error", code = 1, httpStatus = 400) {
  res.status(httpStatus).json({ code, message, data: null });
}

router.get("/dashboard", (req, res) => {
  try {
    success(res, statsDAO.getFullDashboard());
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/overview", (req, res) => {
  try {
    const typeCounts = statsDAO.getTicketCountsByType();
    const statusCounts = statsDAO.getTicketCountsByStatus();
    const coverage = statsDAO.getPolicyCoverage();
    success(res, {
      total_tickets: typeCounts.total,
      by_type: typeCounts.by_type,
      by_type_label: typeCounts.by_type_label,
      by_status: statusCounts.by_status,
      by_status_label: statusCounts.by_status_label,
      total_workers: coverage.total_workers,
      covered_workers: coverage.covered_workers,
      coverage_rate: coverage.coverage_rate,
      coverage_rate_display: coverage.coverage_rate_display,
    });
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/tickets/by-type", (req, res) => {
  try {
    success(res, statsDAO.getTicketCountsByType());
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/tickets/by-status", (req, res) => {
  try {
    success(res, statsDAO.getTicketCountsByStatus());
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/tickets/avg-resolution", (req, res) => {
  try {
    success(res, statsDAO.getAverageResolutionTime());
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/tickets/mediation-success", (req, res) => {
  try {
    success(res, statsDAO.getMediationSuccessRate());
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/tickets/completion", (req, res) => {
  try {
    success(res, statsDAO.getCompletionStatistics());
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/tickets/timeline", (req, res) => {
  try {
    const days = parseInt(req.query.days) || 30;
    success(res, statsDAO.getTicketTimeline(Math.min(Math.max(days, 7), 180)));
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/policy/coverage", (req, res) => {
  try {
    success(res, statsDAO.getPolicyCoverage());
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/specialists/workload", (req, res) => {
  try {
    success(res, statsDAO.getSpecialistWorkloads());
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/tickets/closed-depth", (req, res) => {
  try {
    const db = getDb();
    const allClosed = db
      .prepare(
        `SELECT t.*, s.name as specialist_name FROM tickets t
       LEFT JOIN specialists s ON t.specialist_id = s.id
       WHERE t.status = ? ORDER BY t.closed_at DESC`,
      )
      .all(TICKET_STATUSES.CLOSED);
    const withDuration = allClosed.map((t) => {
      const start = new Date(t.created_at).getTime();
      const end = new Date(t.closed_at).getTime();
      const hours = Math.round(((end - start) / 3600000) * 10) / 10;
      const days = Math.round((hours / 24) * 10) / 10;
      const hitSla = t.sla_deadline
        ? new Date(t.closed_at) <= new Date(t.sla_deadline)
        : true;
      return {
        ...t,
        type_label: TICKET_TYPE_LABELS[t.type] || t.type,
        priority_label: PRIORITY_LABELS[t.priority] || t.priority,
        risk_label: RISK_LABELS[t.risk_level] || t.risk_level,
        resolution_hours: hours,
        resolution_days: days,
        resolution_human: hours >= 48 ? `${days}天` : `${hours}小时`,
        hit_sla: hitSla,
        hit_sla_label: hitSla ? "达标" : "超时",
      };
    });
    const byType = {};
    Object.values(TICKET_TYPES).forEach((type) => {
      const items = withDuration.filter((t) => t.type === type);
      const hit = items.filter((t) => t.hit_sla).length;
      const avgHours = items.length
        ? Math.round(
            (items.reduce((s, t) => s + t.resolution_hours, 0) / items.length) *
              10,
          ) / 10
        : 0;
      byType[type] = {
        type,
        label: TICKET_TYPE_LABELS[type],
        closed_count: items.length,
        sla_hit_count: hit,
        sla_miss_count: items.length - hit,
        sla_hit_rate: items.length
          ? Math.round((hit / items.length) * 1000) / 10
          : 0,
        avg_resolution_hours: avgHours,
        avg_resolution_days: Math.round((avgHours / 24) * 10) / 10,
        avg_resolution_human:
          avgHours >= 48
            ? `${Math.round((avgHours / 24) * 10) / 10}天`
            : `${avgHours}小时`,
        total_involved_amount: items.reduce(
          (s, t) => s + (t.involved_amount || 0),
          0,
        ),
      };
    });
    const totalClosed = withDuration.length;
    const totalHitSla = withDuration.filter((t) => t.hit_sla).length;
    const overallAvg = totalClosed
      ? Math.round(
          (withDuration.reduce((s, t) => s + t.resolution_hours, 0) /
            totalClosed) *
            10,
        ) / 10
      : 0;
    success(res, {
      total_closed: totalClosed,
      total_sla_hit: totalHitSla,
      total_sla_miss: totalClosed - totalHitSla,
      overall_sla_hit_rate: totalClosed
        ? Math.round((totalHitSla / totalClosed) * 1000) / 10
        : 0,
      overall_avg_resolution_hours: overallAvg,
      overall_avg_resolution_days: Math.round((overallAvg / 24) * 10) / 10,
      total_involved_amount: withDuration.reduce(
        (s, t) => s + (t.involved_amount || 0),
        0,
      ),
      by_type: byType,
      latest_closed: withDuration.slice(0, 20),
    });
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/specialists/performance", (req, res) => {
  try {
    const db = getDb();
    const specialists = db
      .prepare(
        "SELECT id, name, employee_id, specialty, level FROM specialists ORDER BY id",
      )
      .all();
    const tickets = db
      .prepare("SELECT * FROM tickets WHERE specialist_id IS NOT NULL")
      .all();
    const mediations = db
      .prepare(
        "SELECT mediator_id as specialist_id, COUNT(*) as c FROM mediation_records WHERE mediator_id IS NOT NULL GROUP BY mediator_id",
      )
      .all();
    const mediationCountMap = {};
    mediations.forEach((m) => {
      mediationCountMap[m.specialist_id] = m.c;
    });
    const performance = specialists
      .map((sp) => {
        const spTickets = tickets.filter((t) => t.specialist_id === sp.id);
        const open = spTickets.filter((t) => isTicketOpen(t.status));
        const closed = spTickets.filter((t) => isTicketClosed(t.status));
        const overdue = open.filter(
          (t) => t.sla_deadline && new Date() > new Date(t.sla_deadline),
        );
        const slaHit = closed.filter(
          (t) =>
            t.sla_deadline && new Date(t.closed_at) <= new Date(t.sla_deadline),
        );
        const avgHours = closed.length
          ? Math.round(
              (closed.reduce(
                (s, t) =>
                  s +
                  (new Date(t.closed_at) - new Date(t.created_at)) / 3600000,
                0,
              ) /
                closed.length) *
                10,
            ) / 10
          : 0;
        const byType = {};
        Object.values(TICKET_TYPES).forEach((type) => {
          byType[type] = {
            total: spTickets.filter((t) => t.type === type).length,
            closed: closed.filter((t) => t.type === type).length,
          };
        });
        return {
          id: sp.id,
          name: sp.name,
          employee_id: sp.employee_id,
          specialty: sp.specialty,
          specialty_label: TICKET_TYPE_LABELS[sp.specialty] || sp.specialty,
          level: sp.level,
          total_tickets: spTickets.length,
          open_tickets: open.length,
          closed_tickets: closed.length,
          closed_rate: spTickets.length
            ? Math.round((closed.length / spTickets.length) * 1000) / 10
            : 0,
          overdue_tickets: overdue.length,
          mediation_count: mediationCountMap[sp.id] || 0,
          sla_hit_count: slaHit.length,
          sla_hit_rate: closed.length
            ? Math.round((slaHit.length / closed.length) * 1000) / 10
            : 0,
          avg_resolution_hours: avgHours,
          total_involved_amount: spTickets.reduce(
            (s, t) => s + (t.involved_amount || 0),
            0,
          ),
          by_type: byType,
          performance_score: Math.round(
            closed.length * 10 +
              slaHit.length * 5 -
              overdue.length * 15 +
              (mediationCountMap[sp.id] || 0) * 2,
          ),
        };
      })
      .sort((a, b) => b.performance_score - a.performance_score);
    success(res, { total: performance.length, list: performance });
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/tickets/sla-overview", (req, res) => {
  try {
    const db = getDb();
    const openPlaceholders = TICKET_OPEN_STATUSES.map(() => "?").join(",");
    const openTickets = db
      .prepare(`SELECT * FROM tickets WHERE status IN (${openPlaceholders})`)
      .all(...TICKET_OPEN_STATUSES);
    const now = new Date();
    const annotated = openTickets.map((t) => {
      let slaStatus = "none";
      if (t.sla_deadline) {
        const deadline = new Date(t.sla_deadline);
        const remaining = deadline - now;
        const remainingHours = remaining / 3600000;
        if (remaining < 0) slaStatus = "overdue";
        else if (remainingHours <= 24) slaStatus = "urgent";
        else if (remainingHours <= 72) slaStatus = "warning";
        else slaStatus = "normal";
      }
      return { ...t, sla_status: slaStatus };
    });
    const totalOpen = annotated.length;
    const bySla = {
      normal: annotated.filter((t) => t.sla_status === "normal").length,
      warning: annotated.filter((t) => t.sla_status === "warning").length,
      urgent: annotated.filter((t) => t.sla_status === "urgent").length,
      overdue: annotated.filter((t) => t.sla_status === "overdue").length,
      none: annotated.filter((t) => t.sla_status === "none").length,
    };
    const byTypeSla = {};
    Object.values(TICKET_TYPES).forEach((type) => {
      const items = annotated.filter((t) => t.type === type);
      byTypeSla[type] = {
        type,
        label: TICKET_TYPE_LABELS[type],
        open_total: items.length,
        sla_normal: items.filter((t) => t.sla_status === "normal").length,
        sla_warning: items.filter((t) => t.sla_status === "warning").length,
        sla_urgent: items.filter((t) => t.sla_status === "urgent").length,
        sla_overdue: items.filter((t) => t.sla_status === "overdue").length,
        sla_risk_total: items.filter((t) =>
          ["warning", "urgent", "overdue"].includes(t.sla_status),
        ).length,
      };
    });
    const criticalList = annotated
      .filter((t) => ["urgent", "overdue"].includes(t.sla_status))
      .sort((a, b) => new Date(a.sla_deadline) - new Date(b.sla_deadline))
      .slice(0, 20)
      .map((t) => ({
        id: t.id,
        ticket_no: t.ticket_no,
        title: t.title,
        type: t.type,
        type_label: TICKET_TYPE_LABELS[t.type],
        priority: t.priority,
        priority_label: PRIORITY_LABELS[t.priority],
        sla_deadline: t.sla_deadline,
        sla_status: t.sla_status,
        created_at: t.created_at,
      }));
    success(res, {
      total_open: totalOpen,
      sla_breakdown: bySla,
      sla_overdue_count: bySla.overdue,
      sla_urgent_count: bySla.urgent,
      sla_risk_total: bySla.urgent + bySla.overdue + bySla.warning,
      by_type: byTypeSla,
      critical_tickets: criticalList,
    });
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/summary", (req, res) => {
  try {
    const byType = statsDAO.getTicketCountsByType();
    const avgTime = statsDAO.getAverageResolutionTime();
    const mediationStats = statsDAO.getMediationSuccessRate();
    const completion = statsDAO.getCompletionStatistics();
    const coverage = statsDAO.getPolicyCoverage();

    success(res, {
      tickets: {
        total: byType.total,
        by_type: byType.by_type_label,
        by_type_detail: byType.by_type,
      },
      resolution: {
        total_closed: avgTime.total_closed,
        avg_hours: avgTime.overall_avg_hours,
        avg_days: avgTime.overall_avg_days,
        avg_human: avgTime.overall_avg_human,
        by_type: avgTime.by_type_label,
      },
      mediation: {
        total_closed: mediationStats.total_closed,
        success_count: mediationStats.success_count,
        escalated_count: mediationStats.escalated_total,
        success_rate: mediationStats.overall_success_rate,
        success_rate_display: mediationStats.overall_success_rate_display,
        by_type: mediationStats.by_type_label,
      },
      completion: {
        total_closed: completion.total_closed,
        closed_with_mediation_result: completion.closed_with_mediation_result,
        closed_with_mediation_summary: completion.closed_with_mediation_summary,
        closed_with_final_result: completion.closed_with_final_result,
        closed_with_full_conclusion: completion.closed_with_full_conclusion,
        closed_without_full_conclusion:
          completion.closed_without_full_conclusion,
        conclusion_rate: completion.conclusion_rate,
        conclusion_rate_display: completion.conclusion_rate_display,
        by_mediation_result: completion.by_mediation_result_label,
      },
      policy: {
        total_workers: coverage.total_workers,
        registered_workers: coverage.registered_workers,
        benefited_workers: coverage.benefited_workers,
        covered_workers: coverage.covered_workers,
        coverage_rate: coverage.coverage_rate,
        coverage_rate_display: coverage.coverage_rate_display,
        registration_rate: coverage.registration_rate,
        registration_rate_display: coverage.registration_rate_display,
        benefit_rate: coverage.benefit_rate,
        benefit_rate_display: coverage.benefit_rate_display,
        by_category: coverage.by_category,
        claims: coverage.claims,
      },
    });
  } catch (e) {
    fail(res, e.message);
  }
});

router.get("/consistency-check", (req, res) => {
  try {
    const result = statsDAO.validateConsistency();
    success(res, result);
  } catch (e) {
    fail(res, e.message);
  }
});

module.exports = router;
