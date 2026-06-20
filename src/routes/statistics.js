const express = require("express");
const StatisticsDAO = require("../database/statisticsDAO");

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
        escalated_count: mediationStats.escalated_count,
        success_rate: mediationStats.overall_rate,
        success_rate_display: mediationStats.overall_rate_display,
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
        covered_workers: coverage.covered_workers,
        coverage_rate: coverage.coverage_rate,
        coverage_rate_display: coverage.coverage_rate_display,
        by_category: coverage.by_category,
        claims: coverage.claims,
      },
    });
  } catch (e) {
    fail(res, e.message);
  }
});

module.exports = router;
