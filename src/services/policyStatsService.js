const {
  TICKET_TYPES,
  TICKET_TYPE_LABELS,
  TICKET_STATUSES,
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
} = require("../database/constants");

const CATEGORY_LABELS = {
  insurance: "保险类",
  subsidy: "补贴类",
  welfare: "帮扶救助类",
};

function formatHours(hours) {
  if (!hours) return "0小时";
  const h = parseFloat(hours);
  if (h < 24) return `${h.toFixed(1)}小时`;
  const days = h / 24;
  if (days < 30) return `${days.toFixed(1)}天`;
  return `${(days / 30).toFixed(1)}个月`;
}

function calcTicketCountsByType(rows) {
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

function calcTicketCountsByStatus(rows) {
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

function calcAverageResolutionTime(row, byTypeRows) {
  const by_type = {};
  const by_type_label = {};
  Object.values(TICKET_TYPES).forEach((type) => {
    const found = byTypeRows.find((r) => r.type === type);
    by_type[type] = {
      count: found ? found.count : 0,
      avg_hours: found ? parseFloat(found.avg_hours?.toFixed(2)) : 0,
      avg_days: found ? parseFloat(found.avg_days?.toFixed(2)) : 0,
      avg_human: formatHours(found ? found.avg_hours : 0),
    };
    by_type_label[TICKET_TYPE_LABELS[type] || type] = by_type[type];
  });
  return {
    total_closed: row.total || 0,
    overall_avg_hours: row.avg_hours ? parseFloat(row.avg_hours.toFixed(2)) : 0,
    overall_avg_days: row.avg_days ? parseFloat(row.avg_days.toFixed(2)) : 0,
    overall_avg_human: formatHours(row.avg_hours || 0),
    by_type,
    by_type_label,
  };
}

function calcMediationSuccessRate(
  { totalClosed, withMediationResultClosed, successClosed, failureClosed, escalatedClosed, escalatedTotal },
  byTypeRows,
) {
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
      totalClosed > 0 ? `${((successClosed / totalClosed) * 100).toFixed(1)}%` : "0%",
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

function calcCompletionStatistics(row, byResultRows) {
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
      totalClosed > 0 ? `${((withFull / totalClosed) * 100).toFixed(1)}%` : "0%",
    by_mediation_result,
    by_mediation_result_label,
  };
}

function calcPolicyCoverage({
  totalWorkers,
  registeredWorkers,
  benefitedWorkers,
  byCategoryRows,
  byCategoryBenefitRows,
  byPolicyRows,
  byPolicyBenefitRows,
  claimStats,
}) {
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
  categories.forEach((cat) => {
    const found = byCategoryRows.find((r) => r.category === cat);
    const foundBenefit = byCategoryBenefitRows.find((r) => r.category === cat);
    by_category[cat] = {
      category: cat,
      label: CATEGORY_LABELS[cat] || cat,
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

function validateConsistency({ byType, byStatus, mediationRate, coverage, avgTime, completion }) {
  const issues = [];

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

  if (avgTime.total_closed !== byStatus.closed_count) {
    issues.push({
      level: "error",
      message: `平均办结时长分母不一致：时长统计${avgTime.total_closed}，状态统计${byStatus.closed_count}`,
    });
  }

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

module.exports = {
  CATEGORY_LABELS,
  formatHours,
  calcTicketCountsByType,
  calcTicketCountsByStatus,
  calcAverageResolutionTime,
  calcMediationSuccessRate,
  calcCompletionStatistics,
  calcPolicyCoverage,
  validateConsistency,
};
