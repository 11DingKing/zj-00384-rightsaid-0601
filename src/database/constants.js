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

const CLAIM_STATUSES = {
  PENDING: "pending",
  REVIEWING: "reviewing",
  APPROVED: "approved",
  REJECTED: "rejected",
  PAID: "paid",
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
  return String(text)
    .split(/[、,，;；\n\r]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function checkDocumentsComplete(requiredText, submittedText) {
  const required = parseDocumentList(requiredText);
  const submitted = parseDocumentList(submittedText);
  const missing = required.filter(
    (r) => !submitted.some((s) => s === r || s.includes(r) || r.includes(s)),
  );
  const complete = required.length === 0 ? true : missing.length === 0;
  return { required, submitted, missing, complete };
}

module.exports = {
  TICKET_TYPES,
  TICKET_TYPE_LABELS,
  TICKET_STATUSES,
  TICKET_STATUS_LABELS,
  TICKET_STATUS_FLOW,
  MEDIATION_RESULTS,
  MEDIATION_RESULT_LABELS,
  CLAIM_STATUSES,
  ELIGIBILITY_STATUSES,
  ELIGIBILITY_STATUS_LABELS,
  SPECIALIST_LEVELS,
  SPECIALTY_MAP,
  generateTicketNo,
  generateClaimNo,
  nowDateTime,
  canTransitionStatus,
  parseDocumentList,
  checkDocumentsComplete,
  getDb,
};
