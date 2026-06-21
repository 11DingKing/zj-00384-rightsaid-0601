const getDb = require("./connection");

const TICKET_TYPES = {
  UNPAID_WAGES: "unpaid_wages",
  WORK_INJURY: "work_injury",
  CONTRACT_DISPUTE: "contract_dispute",
  COMPLAINT_APPEAL: "complaint_appeal",
};

const TICKET_TYPE_LABELS = {
  [TICKET_TYPES.UNPAID_WAGES]: "欠薪",
  [TICKET_TYPES.WORK_INJURY]: "工伤",
  [TICKET_TYPES.CONTRACT_DISPUTE]: "合同纠纷",
  [TICKET_TYPES.COMPLAINT_APPEAL]: "客户投诉申诉",
};

const TICKET_STATUSES = {
  PENDING: "pending",
  MEDIATING: "mediating",
  MEDIATED: "mediated",
  ESCALATED: "escalated",
  CLOSED: "closed",
};

const TICKET_STATUS_LABELS = {
  [TICKET_STATUSES.PENDING]: "待受理",
  [TICKET_STATUSES.MEDIATING]: "调解中",
  [TICKET_STATUSES.MEDIATED]: "已调解",
  [TICKET_STATUSES.ESCALATED]: "已升级",
  [TICKET_STATUSES.CLOSED]: "已办结",
};

const TICKET_OPEN_STATUSES = [
  TICKET_STATUSES.PENDING,
  TICKET_STATUSES.MEDIATING,
  TICKET_STATUSES.MEDIATED,
  TICKET_STATUSES.ESCALATED,
];

const TICKET_CLOSED_STATUSES = [TICKET_STATUSES.CLOSED];

const TICKET_STATUS_GROUPS = {
  OPEN: "open",
  CLOSED: "closed",
};

const TICKET_STATUS_GROUP_LABELS = {
  [TICKET_STATUS_GROUPS.OPEN]: "进行中",
  [TICKET_STATUS_GROUPS.CLOSED]: "已办结",
};

const TICKET_STATUS_FLOW = {
  [TICKET_STATUSES.PENDING]: [
    TICKET_STATUSES.MEDIATING,
    TICKET_STATUSES.CLOSED,
  ],
  [TICKET_STATUSES.MEDIATING]: [
    TICKET_STATUSES.MEDIATED,
    TICKET_STATUSES.ESCALATED,
    TICKET_STATUSES.CLOSED,
  ],
  [TICKET_STATUSES.MEDIATED]: [
    TICKET_STATUSES.CLOSED,
    TICKET_STATUSES.MEDIATING,
  ],
  [TICKET_STATUSES.ESCALATED]: [
    TICKET_STATUSES.MEDIATING,
    TICKET_STATUSES.MEDIATED,
    TICKET_STATUSES.CLOSED,
  ],
  [TICKET_STATUSES.CLOSED]: [TICKET_STATUSES.MEDIATING],
};

const MEDIATION_RESULTS = {
  AGREED: "agreed",
  PARTIALLY_AGREED: "partially_agreed",
  INSURANCE_CLAIMED: "insurance_claimed",
  DISAGREED: "disagreed",
};

const MEDIATION_RESULT_LABELS = {
  [MEDIATION_RESULTS.AGREED]: "调解成功",
  [MEDIATION_RESULTS.PARTIALLY_AGREED]: "部分调解成功",
  [MEDIATION_RESULTS.INSURANCE_CLAIMED]: "保险理赔办结",
  [MEDIATION_RESULTS.DISAGREED]: "调解未成",
};

const MEDIATION_SUCCESS_RESULTS = [
  MEDIATION_RESULTS.AGREED,
  MEDIATION_RESULTS.PARTIALLY_AGREED,
  MEDIATION_RESULTS.INSURANCE_CLAIMED,
];

const MEDIATION_FAILURE_RESULTS = [MEDIATION_RESULTS.DISAGREED];

const CLAIM_STATUSES = {
  PENDING: "pending",
  REVIEWING: "reviewing",
  APPROVED: "approved",
  REJECTED: "rejected",
  PAID: "paid",
};

const CLAIM_OPEN_STATUSES = [CLAIM_STATUSES.PENDING, CLAIM_STATUSES.REVIEWING];

const CLAIM_FINAL_STATUSES = [
  CLAIM_STATUSES.APPROVED,
  CLAIM_STATUSES.REJECTED,
  CLAIM_STATUSES.PAID,
];

const CLAIM_BENEFIT_STATUSES = [CLAIM_STATUSES.APPROVED, CLAIM_STATUSES.PAID];

const CLAIM_STATUS_GROUPS = {
  OPEN: "open",
  FINAL: "final",
  BENEFIT: "benefit",
};

const ELIGIBILITY_STATUSES = {
  ELIGIBLE: "eligible",
  INELIGIBLE: "ineligible",
  PENDING_REVIEW: "pending_review",
};

const ELIGIBILITY_STATUS_LABELS = {
  [ELIGIBILITY_STATUSES.ELIGIBLE]: "符合条件",
  [ELIGIBILITY_STATUSES.INELIGIBLE]: "不符合条件",
  [ELIGIBILITY_STATUSES.PENDING_REVIEW]: "资格待核",
};

const SPECIALIST_LEVELS = {
  JUNIOR: "junior",
  SENIOR: "senior",
  DIRECTOR: "director",
};

const SPECIALTY_MAP = {
  [TICKET_TYPES.UNPAID_WAGES]: [TICKET_TYPES.UNPAID_WAGES],
  [TICKET_TYPES.WORK_INJURY]: [TICKET_TYPES.WORK_INJURY],
  [TICKET_TYPES.CONTRACT_DISPUTE]: [TICKET_TYPES.CONTRACT_DISPUTE],
  [TICKET_TYPES.COMPLAINT_APPEAL]: [TICKET_TYPES.COMPLAINT_APPEAL],
};

const PRIORITY_LEVELS = {
  URGENT: "urgent",
  HIGH: "high",
  NORMAL: "normal",
  LOW: "low",
};

const PRIORITY_LABELS = {
  [PRIORITY_LEVELS.URGENT]: "紧急",
  [PRIORITY_LEVELS.HIGH]: "高",
  [PRIORITY_LEVELS.NORMAL]: "普通",
  [PRIORITY_LEVELS.LOW]: "低",
};

const PRIORITY_WEIGHTS = {
  [PRIORITY_LEVELS.URGENT]: 40,
  [PRIORITY_LEVELS.HIGH]: 30,
  [PRIORITY_LEVELS.NORMAL]: 20,
  [PRIORITY_LEVELS.LOW]: 10,
};

const RISK_LEVELS = {
  EXTREME: "extreme",
  HIGH: "high",
  MEDIUM: "medium",
  LOW: "low",
};

const RISK_LABELS = {
  [RISK_LEVELS.EXTREME]: "极高风险",
  [RISK_LEVELS.HIGH]: "高风险",
  [RISK_LEVELS.MEDIUM]: "中风险",
  [RISK_LEVELS.LOW]: "低风险",
};

const SLA_HOURS = {
  [TICKET_TYPES.UNPAID_WAGES]: {
    [PRIORITY_LEVELS.URGENT]: 24,
    [PRIORITY_LEVELS.HIGH]: 72,
    [PRIORITY_LEVELS.NORMAL]: 120,
    [PRIORITY_LEVELS.LOW]: 240,
  },
  [TICKET_TYPES.WORK_INJURY]: {
    [PRIORITY_LEVELS.URGENT]: 12,
    [PRIORITY_LEVELS.HIGH]: 48,
    [PRIORITY_LEVELS.NORMAL]: 96,
    [PRIORITY_LEVELS.LOW]: 168,
  },
  [TICKET_TYPES.CONTRACT_DISPUTE]: {
    [PRIORITY_LEVELS.URGENT]: 48,
    [PRIORITY_LEVELS.HIGH]: 96,
    [PRIORITY_LEVELS.NORMAL]: 168,
    [PRIORITY_LEVELS.LOW]: 336,
  },
  [TICKET_TYPES.COMPLAINT_APPEAL]: {
    [PRIORITY_LEVELS.URGENT]: 24,
    [PRIORITY_LEVELS.HIGH]: 72,
    [PRIORITY_LEVELS.NORMAL]: 120,
    [PRIORITY_LEVELS.LOW]: 240,
  },
};

const PARTICIPANT_TYPES = {
  WORKER: "worker",
  CLIENT: "client",
  SPECIALIST: "specialist",
  DIRECTOR: "director",
  THIRD_PARTY: "third_party",
  LEGAL: "legal",
};

const PARTICIPANT_TYPE_LABELS = {
  [PARTICIPANT_TYPES.WORKER]: "家政人员",
  [PARTICIPANT_TYPES.CLIENT]: "客户方",
  [PARTICIPANT_TYPES.SPECIALIST]: "权益专员",
  [PARTICIPANT_TYPES.DIRECTOR]: "主任级",
  [PARTICIPANT_TYPES.THIRD_PARTY]: "第三方",
  [PARTICIPANT_TYPES.LEGAL]: "法律援助",
};

const ATTITUDE_TYPES = {
  COOPERATIVE: "cooperative",
  PARTIAL: "partial",
  RESISTANT: "resistant",
  UNCERTAIN: "uncertain",
  UNAVAILABLE: "unavailable",
};

const ATTITUDE_LABELS = {
  [ATTITUDE_TYPES.COOPERATIVE]: "积极配合",
  [ATTITUDE_TYPES.PARTIAL]: "部分配合",
  [ATTITUDE_TYPES.RESISTANT]: "抗拒调解",
  [ATTITUDE_TYPES.UNCERTAIN]: "态度不明",
  [ATTITUDE_TYPES.UNAVAILABLE]: "联系不上",
};

const FOLLOWUP_TYPES = {
  MATERIAL_COLLECTION: "material_collection",
  VISIT_RETURN: "visit_return",
  ESCALATION: "escalation",
  POLICY_APPLY: "policy_apply",
  PAYMENT_FOLLOW: "payment_follow",
  REHABILITATION: "rehabilitation",
  OTHER: "other",
};

const FOLLOWUP_TYPE_LABELS = {
  [FOLLOWUP_TYPES.MATERIAL_COLLECTION]: "材料补收",
  [FOLLOWUP_TYPES.VISIT_RETURN]: "回访跟进",
  [FOLLOWUP_TYPES.ESCALATION]: "升级处理",
  [FOLLOWUP_TYPES.POLICY_APPLY]: "政策申领",
  [FOLLOWUP_TYPES.PAYMENT_FOLLOW]: "款项追踪",
  [FOLLOWUP_TYPES.REHABILITATION]: "康复跟进",
  [FOLLOWUP_TYPES.OTHER]: "其他跟进",
};

const FOLLOWUP_STATUSES = {
  PENDING: "pending",
  IN_PROGRESS: "in_progress",
  COMPLETED: "completed",
  OVERDUE: "overdue",
  CANCELLED: "cancelled",
};

const FOLLOWUP_STATUS_LABELS = {
  [FOLLOWUP_STATUSES.PENDING]: "待执行",
  [FOLLOWUP_STATUSES.IN_PROGRESS]: "执行中",
  [FOLLOWUP_STATUSES.COMPLETED]: "已完成",
  [FOLLOWUP_STATUSES.OVERDUE]: "已逾期",
  [FOLLOWUP_STATUSES.CANCELLED]: "已取消",
};

const REMINDER_TYPES = {
  SLA_WARNING: "sla_warning",
  SLA_OVERDUE: "sla_overdue",
  FOLLOWUP_DUE: "followup_due",
  FOLLOWUP_OVERDUE: "followup_overdue",
  MATERIAL_MISSING: "material_missing",
  CLAIM_REVIEW: "claim_review",
  RECORD_REMIND: "record_remind",
};

const REMINDER_TYPE_LABELS = {
  [REMINDER_TYPES.SLA_WARNING]: "SLA预警",
  [REMINDER_TYPES.SLA_OVERDUE]: "SLA逾期",
  [REMINDER_TYPES.FOLLOWUP_DUE]: "跟进到期",
  [REMINDER_TYPES.FOLLOWUP_OVERDUE]: "跟进逾期",
  [REMINDER_TYPES.MATERIAL_MISSING]: "材料缺失",
  [REMINDER_TYPES.CLAIM_REVIEW]: "申领待审核",
  [REMINDER_TYPES.RECORD_REMIND]: "记录提醒",
};

const REMINDER_STATUSES = {
  UNREAD: "unread",
  READ: "read",
  PROCESSED: "processed",
};

const REMINDER_STATUS_LABELS = {
  [REMINDER_STATUSES.UNREAD]: "未读",
  [REMINDER_STATUSES.READ]: "已读",
  [REMINDER_STATUSES.PROCESSED]: "已处理",
};

function generateTicketNo() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const rand = String(Math.floor(Math.random() * 9000) + 1000);
  return `TK${y}${m}${rand}`;
}

function generateClaimNo() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const rand = String(Math.floor(Math.random() * 9000) + 1000);
  return `CLM${y}${m}${rand}`;
}

function nowDateTime() {
  return new Date().toISOString().replace("T", " ").substring(0, 19);
}

function canTransitionStatus(from, to) {
  const allowed = TICKET_STATUS_FLOW[from];
  return allowed ? allowed.includes(to) : false;
}

function parseDocumentList(text) {
  if (!text) return [];
  const str = String(text).trim();
  if (str.startsWith("[") || str.startsWith("{")) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => {
            if (typeof item === "string") return item.trim();
            if (item && item.name) return String(item.name).trim();
            return null;
          })
          .filter(Boolean);
      }
    } catch (e) {}
  }
  return str
    .split(/[、,，;；\n\r]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function extractRequiredDocumentNames(requiredText) {
  if (!requiredText) return [];
  const str = String(requiredText).trim();
  if (str.startsWith("[") || str.startsWith("{")) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item) => {
            if (typeof item === "string") return true;
            return item && item.required !== false;
          })
          .map((item) => {
            if (typeof item === "string") return item.trim();
            return String(item.name).trim();
          })
          .filter(Boolean);
      }
    } catch (e) {}
  }
  return parseDocumentList(requiredText);
}

function extractSubmittedDocumentNames(submittedText) {
  if (!submittedText) return [];
  const str = String(submittedText).trim();
  if (str.startsWith("[") || str.startsWith("{")) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item) => {
            if (typeof item === "string") return true;
            return item && item.provided !== false;
          })
          .map((item) => {
            if (typeof item === "string") return item.trim();
            return String(item.name).trim();
          })
          .filter(Boolean);
      }
    } catch (e) {}
  }
  return parseDocumentList(submittedText);
}

function checkDocumentsComplete(requiredText, submittedText) {
  const required = extractRequiredDocumentNames(requiredText);
  const submitted = extractSubmittedDocumentNames(submittedText);
  const missing = required.filter(
    (r) => !submitted.some((s) => s === r || s.includes(r) || r.includes(s)),
  );
  const complete = required.length === 0 ? true : missing.length === 0;
  return { required, submitted, missing, complete };
}

function calculateSLADeadline(created_at, type, priority) {
  const hours =
    SLA_HOURS[type]?.[priority] ||
    SLA_HOURS[type]?.[PRIORITY_LEVELS.NORMAL] ||
    120;
  const created = new Date(created_at.replace(" ", "T"));
  created.setHours(created.getHours() + hours);
  return created.toISOString().replace("T", " ").substring(0, 19);
}

function calculateSLAStatus(created_at, sla_deadline, status, closed_at) {
  if (status === TICKET_STATUSES.CLOSED) {
    const endTime = closed_at
      ? new Date(closed_at.replace(" ", "T"))
      : new Date();
    const deadline = new Date(sla_deadline.replace(" ", "T"));
    return endTime <= deadline ? "on_time" : "delayed";
  }
  const now = new Date();
  const deadline = new Date(sla_deadline.replace(" ", "T"));
  const diffMs = deadline - now;
  const diffHours = diffMs / (1000 * 60 * 60);
  if (diffMs <= 0) return "overdue";
  if (diffHours <= 24) return "warning";
  return "normal";
}

function calculateRemainingHours(sla_deadline) {
  const now = new Date();
  const deadline = new Date(sla_deadline.replace(" ", "T"));
  const diffMs = deadline - now;
  return parseFloat((diffMs / (1000 * 60 * 60)).toFixed(2));
}

function calculatePriorityScore(ticket) {
  const now = new Date();
  const created = new Date(ticket.created_at.replace(" ", "T"));
  const ageHours = (now - created) / (1000 * 60 * 60);
  const baseWeight =
    PRIORITY_WEIGHTS[ticket.priority] ||
    PRIORITY_WEIGHTS[PRIORITY_LEVELS.NORMAL];
  let ageBonus = 0;
  if (ageHours > 72) ageBonus = 20;
  else if (ageHours > 48) ageBonus = 15;
  else if (ageHours > 24) ageBonus = 10;
  let riskBonus = 0;
  if (ticket.risk_level === RISK_LEVELS.EXTREME) riskBonus = 30;
  else if (ticket.risk_level === RISK_LEVELS.HIGH) riskBonus = 20;
  else if (ticket.risk_level === RISK_LEVELS.MEDIUM) riskBonus = 10;
  let statusBonus = 0;
  if (ticket.status === TICKET_STATUSES.PENDING) statusBonus = 15;
  return baseWeight + ageBonus + riskBonus + statusBonus;
}

function autoCalculateRiskLevel(type, title, description) {
  const text = `${title} ${description}`.toLowerCase();
  let risk = RISK_LEVELS.LOW;
  const extremeKeywords = [
    "骨折",
    "瘫痪",
    "死亡",
    "病危",
    "自杀",
    "跳楼",
    "群体",
    "围堵",
    "罢工",
    "恶性",
    "重伤",
  ];
  const highKeywords = [
    "住院",
    "手术",
    "流血",
    "报警",
    "劳动局",
    "仲裁",
    "起诉",
    "法院",
    "记者",
    "媒体",
    "信访",
    "残疾",
  ];
  const mediumKeywords = [
    "拖欠",
    "拒绝",
    "威胁",
    "恐吓",
    "争执",
    "冲突",
    "受伤",
    "赔偿",
    "押金",
    "违约金",
    "工伤",
  ];
  if (extremeKeywords.some((k) => text.includes(k))) risk = RISK_LEVELS.EXTREME;
  else if (highKeywords.some((k) => text.includes(k))) risk = RISK_LEVELS.HIGH;
  else if (mediumKeywords.some((k) => text.includes(k)))
    risk = RISK_LEVELS.MEDIUM;
  if (type === TICKET_TYPES.WORK_INJURY && risk === RISK_LEVELS.LOW)
    risk = RISK_LEVELS.MEDIUM;
  return risk;
}

function autoCalculatePriority(type, risk_level, created_at) {
  if (risk_level === RISK_LEVELS.EXTREME) return PRIORITY_LEVELS.URGENT;
  if (risk_level === RISK_LEVELS.HIGH) return PRIORITY_LEVELS.HIGH;
  if (type === TICKET_TYPES.WORK_INJURY) return PRIORITY_LEVELS.HIGH;
  if (risk_level === RISK_LEVELS.MEDIUM) return PRIORITY_LEVELS.NORMAL;
  return PRIORITY_LEVELS.LOW;
}

function formatHoursHuman(hours) {
  if (!hours || isNaN(hours)) return "0小时";
  const absHours = Math.abs(hours);
  const sign = hours < 0 ? "已逾期" : "剩余";
  if (absHours < 24) return `${sign}${absHours.toFixed(1)}小时`;
  const days = absHours / 24;
  if (days < 30) return `${sign}${days.toFixed(1)}天`;
  return `${sign}${(days / 30).toFixed(1)}个月`;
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

function isMediationSuccess(result) {
  return MEDIATION_SUCCESS_RESULTS.includes(result);
}

function isMediationFailure(result) {
  return MEDIATION_FAILURE_RESULTS.includes(result);
}

function isClaimOpen(status) {
  return CLAIM_OPEN_STATUSES.includes(status);
}

function isClaimFinal(status) {
  return CLAIM_FINAL_STATUSES.includes(status);
}

function isClaimBenefit(status) {
  return CLAIM_BENEFIT_STATUSES.includes(status);
}

function getClaimStatusGroup(status) {
  if (CLAIM_BENEFIT_STATUSES.includes(status))
    return CLAIM_STATUS_GROUPS.BENEFIT;
  if (CLAIM_FINAL_STATUSES.includes(status)) return CLAIM_STATUS_GROUPS.FINAL;
  return CLAIM_STATUS_GROUPS.OPEN;
}

module.exports = {
  TICKET_TYPES,
  TICKET_TYPE_LABELS,
  TICKET_STATUSES,
  TICKET_STATUS_LABELS,
  TICKET_STATUS_FLOW,
  TICKET_OPEN_STATUSES,
  TICKET_CLOSED_STATUSES,
  TICKET_STATUS_GROUPS,
  TICKET_STATUS_GROUP_LABELS,
  MEDIATION_RESULTS,
  MEDIATION_RESULT_LABELS,
  MEDIATION_SUCCESS_RESULTS,
  MEDIATION_FAILURE_RESULTS,
  CLAIM_STATUSES,
  CLAIM_OPEN_STATUSES,
  CLAIM_FINAL_STATUSES,
  CLAIM_BENEFIT_STATUSES,
  CLAIM_STATUS_GROUPS,
  ELIGIBILITY_STATUSES,
  ELIGIBILITY_STATUS_LABELS,
  SPECIALIST_LEVELS,
  SPECIALTY_MAP,
  PRIORITY_LEVELS,
  PRIORITY_LABELS,
  PRIORITY_WEIGHTS,
  RISK_LEVELS,
  RISK_LABELS,
  SLA_HOURS,
  PARTICIPANT_TYPES,
  PARTICIPANT_TYPE_LABELS,
  ATTITUDE_TYPES,
  ATTITUDE_LABELS,
  FOLLOWUP_TYPES,
  FOLLOWUP_TYPE_LABELS,
  FOLLOWUP_STATUSES,
  FOLLOWUP_STATUS_LABELS,
  REMINDER_TYPES,
  REMINDER_TYPE_LABELS,
  REMINDER_STATUSES,
  REMINDER_STATUS_LABELS,
  generateTicketNo,
  generateClaimNo,
  nowDateTime,
  canTransitionStatus,
  isTicketOpen,
  isTicketClosed,
  getTicketStatusGroup,
  isMediationSuccess,
  isMediationFailure,
  isClaimOpen,
  isClaimFinal,
  isClaimBenefit,
  getClaimStatusGroup,
  parseDocumentList,
  checkDocumentsComplete,
  calculateSLADeadline,
  calculateSLAStatus,
  calculateRemainingHours,
  calculatePriorityScore,
  autoCalculateRiskLevel,
  autoCalculatePriority,
  formatHoursHuman,
  getDb,
};

Object.defineProperties(module.exports, {
  ticketStatusService: {
    configurable: true,
    enumerable: true,
    get() {
      return require("../services/ticketStatusService");
    },
  },
  eligibilityService: {
    configurable: true,
    enumerable: true,
    get() {
      return require("../services/eligibilityService");
    },
  },
  mediationService: {
    configurable: true,
    enumerable: true,
    get() {
      return require("../services/mediationService");
    },
  },
  policyStatsService: {
    configurable: true,
    enumerable: true,
    get() {
      return require("../services/policyStatsService");
    },
  },
});
