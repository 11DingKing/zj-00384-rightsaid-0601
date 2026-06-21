const {
  TICKET_STATUSES,
  TICKET_STATUS_LABELS,
  TICKET_STATUS_FLOW,
  TICKET_OPEN_STATUSES,
  TICKET_CLOSED_STATUSES,
  TICKET_STATUS_GROUPS,
  TICKET_STATUS_GROUP_LABELS,
  MEDIATION_RESULTS,
  canTransitionStatus,
} = require("../database/constants");

const TICKET_ACTION_TYPES = {
  CREATE: "create",
  ACCEPT: "accept",
  MEDIATE: "mediate",
  ESCALATE: "escalate",
  DEESCALATE: "deescalate",
  CLOSE: "close",
  REOPEN: "reopen",
  UPDATE: "update",
  STATUS_CHANGE: "status_change",
  MEDIATE_RECORD: "mediate_record",
};

const TICKET_ACTION_LABELS = {
  [TICKET_ACTION_TYPES.CREATE]: "工单创建",
  [TICKET_ACTION_TYPES.ACCEPT]: "受理分派",
  [TICKET_ACTION_TYPES.MEDIATE]: "调解结论",
  [TICKET_ACTION_TYPES.ESCALATE]: "升级处理",
  [TICKET_ACTION_TYPES.DEESCALATE]: "降级处理",
  [TICKET_ACTION_TYPES.CLOSE]: "工单办结",
  [TICKET_ACTION_TYPES.REOPEN]: "工单重启",
  [TICKET_ACTION_TYPES.UPDATE]: "信息更新",
  [TICKET_ACTION_TYPES.STATUS_CHANGE]: "状态变更",
  [TICKET_ACTION_TYPES.MEDIATE_RECORD]: "调解记录",
};

function validateStatusTransition(fromStatus, toStatus) {
  const result = {
    from: fromStatus,
    to: toStatus,
    allowed: false,
    from_label: TICKET_STATUS_LABELS[fromStatus] || fromStatus,
    to_label: TICKET_STATUS_LABELS[toStatus] || toStatus,
    reasons: [],
  };

  if (!fromStatus) {
    result.reasons.push("当前状态缺失");
    return result;
  }
  if (!toStatus) {
    result.reasons.push("目标状态缺失");
    return result;
  }
  if (!Object.values(TICKET_STATUSES).includes(toStatus)) {
    result.reasons.push(`无效的目标状态：${toStatus}`);
    return result;
  }
  if (!canTransitionStatus(fromStatus, toStatus)) {
    result.reasons.push(
      `不允许从「${result.from_label}」流转到「${result.to_label}」`,
    );
  } else {
    result.allowed = true;
  }
  return result;
}

function getNextAllowedStatuses(currentStatus) {
  const allowed = TICKET_STATUS_FLOW[currentStatus] || [];
  return allowed.map((s) => ({
    value: s,
    label: TICKET_STATUS_LABELS[s] || s,
  }));
}

function getStatusTimestampField(status) {
  switch (status) {
    case TICKET_STATUSES.MEDIATED:
      return "mediated_at";
    case TICKET_STATUSES.ESCALATED:
      return "escalated_at";
    case TICKET_STATUSES.CLOSED:
      return "closed_at";
    default:
      return null;
  }
}

function validateAction(action, ticket) {
  const result = {
    action,
    allowed: false,
    required_fields: [],
    reasons: [],
  };

  if (!ticket) {
    result.reasons.push("工单不存在");
    return result;
  }

  switch (action) {
    case TICKET_ACTION_TYPES.ACCEPT:
      if (ticket.status !== TICKET_STATUSES.PENDING) {
        result.reasons.push("仅待受理工单可分派");
      } else {
        result.allowed = true;
        result.required_fields = ["specialist_id"];
      }
      break;

    case TICKET_ACTION_TYPES.MEDIATE:
      if (ticket.status !== TICKET_STATUSES.MEDIATING) {
        result.reasons.push("仅调解中工单可沉淀调解结论，已升级工单请先降级退回");
      } else {
        result.allowed = true;
        result.required_fields = ["mediation_result", "mediation_summary"];
      }
      break;

    case TICKET_ACTION_TYPES.ESCALATE:
      if (ticket.status !== TICKET_STATUSES.MEDIATING) {
        result.reasons.push("当前状态不允许升级");
      } else {
        result.allowed = true;
        result.required_fields = ["escalated_reason"];
      }
      break;

    case TICKET_ACTION_TYPES.DEESCALATE:
      if (ticket.status !== TICKET_STATUSES.ESCALATED) {
        result.reasons.push("仅已升级工单可降级");
      } else {
        result.allowed = true;
      }
      break;

    case TICKET_ACTION_TYPES.CLOSE:
      if (ticket.status === TICKET_STATUSES.CLOSED) {
        result.reasons.push("工单已办结");
      } else if (ticket.status === TICKET_STATUSES.PENDING) {
        result.reasons.push("待受理工单请先分派权益专员，沉淀处理结论后方可办结");
      } else if (
        [TICKET_STATUSES.MEDIATING, TICKET_STATUSES.ESCALATED].includes(
          ticket.status,
        ) &&
        (!ticket.mediation_result || !ticket.mediation_summary)
      ) {
        result.reasons.push(
          "调解中或升级中的工单需先沉淀调解结论（调解结果与调解说明）后方可办结",
        );
      } else {
        result.allowed = true;
        result.required_fields = ["final_result"];
      }
      break;

    case TICKET_ACTION_TYPES.REOPEN:
      if (ticket.status !== TICKET_STATUSES.CLOSED) {
        result.reasons.push("仅已办结工单可重新启动");
      } else {
        result.allowed = true;
      }
      break;

    default:
      result.reasons.push(`未知的操作类型：${action}`);
  }

  return result;
}

function isTicketOpen(status) {
  return TICKET_OPEN_STATUSES.includes(status);
}

function isTicketClosed(status) {
  return TICKET_CLOSED_STATUSES.includes(status);
}

function getTicketStatusGroup(status) {
  if (isTicketClosed(status)) return TICKET_STATUS_GROUPS.CLOSED;
  return TICKET_STATUS_GROUPS.OPEN;
}

function validateMediationResult(mediation_result) {
  const result = {
    valid: false,
    value: mediation_result,
    reasons: [],
  };
  if (!mediation_result) {
    result.reasons.push("调解结论（mediation_result）不能为空");
    return result;
  }
  if (!Object.values(MEDIATION_RESULTS).includes(mediation_result)) {
    result.reasons.push("无效的调解结论类型");
    return result;
  }
  result.valid = true;
  return result;
}

function getTargetStatusForAction(action) {
  switch (action) {
    case TICKET_ACTION_TYPES.ACCEPT:
      return TICKET_STATUSES.MEDIATING;
    case TICKET_ACTION_TYPES.MEDIATE:
      return TICKET_STATUSES.MEDIATED;
    case TICKET_ACTION_TYPES.ESCALATE:
      return TICKET_STATUSES.ESCALATED;
    case TICKET_ACTION_TYPES.DEESCALATE:
      return TICKET_STATUSES.MEDIATING;
    case TICKET_ACTION_TYPES.CLOSE:
      return TICKET_STATUSES.CLOSED;
    case TICKET_ACTION_TYPES.REOPEN:
      return TICKET_STATUSES.MEDIATING;
    default:
      return null;
  }
}

module.exports = {
  TICKET_ACTION_TYPES,
  TICKET_ACTION_LABELS,
  validateStatusTransition,
  getNextAllowedStatuses,
  getStatusTimestampField,
  validateAction,
  isTicketOpen,
  isTicketClosed,
  getTicketStatusGroup,
  validateMediationResult,
  getTargetStatusForAction,
};
